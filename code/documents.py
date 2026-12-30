"""Read an uploaded document into a draft. No file paths, uploads on disk, or OCR."""

import hashlib
import io
import os
import re
import signal
import stat
import subprocess
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

MAX_BYTES = 10 * 1024 * 1024
MAX_CHARS = 100_000
KINDS = frozenset({"txt", "md", "csv", "docx", "pdf"})
MAX_PAGES = 200
MAX_XML = 8 * 1024 * 1024
TIMEOUT = 9

# Unmodified PyPI wheel, imported only by the isolated interpreter.
# https://pypi.org/project/pypdf/7.4.2/#files
# BSD-3-Clause. Original notice in pypdf-7.4.2.dist-info/licenses/LICENSE.
WHEEL = Path(__file__).resolve().with_name("pypdf-7.4.2-py3-none-any.whl")
WHEEL_SHA256 = "50c057d2928b337757944aff50d9da4f72666381f9f94f3684f490f1380bd3f7"

ERRORS = {
    "document_invalid": (422, "Check the file type and encoding. The file may be damaged."),
    "document_empty": (422, "No text was found. Use a document with selectable text."),
    "document_encrypted": (422, "Remove the document password or encryption and try again."),
    "document_too_long": (413, "The document exceeds 100,000 characters. Split it into smaller files."),
    "document_too_large": (413, "This file is too large or complex. Split it into smaller parts."),
    "document_unavailable": (503, "Document extraction is temporarily unavailable. Try again later."),
}


class _Rejected(Exception):
    pass


def _plain(data):
    if len(data) > 4 * MAX_CHARS + 4:
        raise _Rejected("document_too_long")
    if data.startswith((b"%PDF-", b"\xff\xfe\0\0", b"\0\0\xfe\xff")):
        raise _Rejected("document_invalid")
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return data.decode("utf-16")
    if data.startswith(b"\xef\xbb\xbf"):
        return data.decode("utf-8-sig")
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        return data.decode("gb18030")  # Includes GBK exports from Chinese spreadsheets.


class _WordTree(ET.TreeBuilder):
    def __init__(self):
        super().__init__()
        self.count = 0
        self.depth = 0

    def start(self, tag, attrs):
        self.count += 1
        self.depth += 1
        if self.count > 250_000 or self.depth > 96:
            raise _Rejected("document_too_large")
        return super().start(tag, attrs)

    def end(self, tag):
        self.depth -= 1
        return super().end(tag)

    def doctype(self, *args):
        # Reject before entity processing, including UTF-16 XML.
        raise _Rejected("document_invalid")


def _docx(data):
    if data.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1") and "EncryptedPackage".encode("utf-16le") in data:
        raise _Rejected("document_encrypted")
    if not data.startswith(b"PK\x03\x04"):
        raise _Rejected("document_invalid")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        if len(entries) > 2048 or sum(i.file_size for i in entries) > 64 * 1024 * 1024:
            raise _Rejected("document_too_large")
        names = set()
        for entry in entries:
            name = entry.filename
            if entry.flag_bits & 1:
                raise _Rejected("document_encrypted")
            if (name in names or name != entry.orig_filename or "\\" in name
                    or any(part in ("", ".", "..") for part in name.removesuffix("/").split("/"))
                    or stat.S_ISLNK(entry.external_attr >> 16)
                    or entry.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)):
                raise _Rejected("document_invalid")
            names.add(name)
        # Never unpack the archive or resolve relationships, fields or embedded objects.
        body = archive.getinfo("word/document.xml")
        if body.file_size > MAX_XML:
            raise _Rejected("document_too_large")
        with archive.open(body) as source:
            xml = source.read(MAX_XML + 1)
        if len(xml) != body.file_size:
            raise _Rejected("document_invalid")
        root = ET.fromstring(xml, parser=ET.XMLParser(target=_WordTree()))

    w = root.tag.removesuffix("document")
    if root.tag != w + "document" or w not in (
        "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}",
        "{http://purl.oclc.org/ooxml/wordprocessingml/main}",
    ):
        raise _Rejected("document_invalid")
    main, = root.findall(w + "body")
    parts = []
    breaks = {w + "br": "\n", w + "cr": "\n", w + "tab": "\t", w + "noBreakHyphen": "\u2011"}
    skip = {w + tag for tag in ("pPr", "rPr", "del", "moveFrom", "object", "pict", "drawing")}
    skip.add("{http://schemas.openxmlformats.org/markup-compatibility/2006}Fallback")

    def visit(node):
        if node.tag in skip:
            return
        if node.tag == w + "r":
            hidden = node.find(w + "rPr/" + w + "vanish")
            if hidden is not None and hidden.get(w + "val") not in ("0", "false", "off"):
                return
        if node.tag == w + "t":
            parts.append(node.text or "")
        elif node.tag in breaks:
            parts.append(breaks[node.tag])
        else:
            start = len(parts)
            for child in node:
                visit(child)
            if node.tag == w + "p":
                parts.append("\n")
            elif node.tag == w + "tc":
                if len(parts) > start and parts[-1] == "\n":
                    parts.pop()
                parts.append("\t")
            elif node.tag == w + "tr":
                if len(parts) > start and parts[-1] == "\t":
                    parts.pop()
                parts.append("\n")

    visit(main)
    return "".join(parts).removesuffix("\n")


def _pdf(data):
    if not data.startswith(b"%PDF-") or b"%%EOF" not in data[-2048:]:
        raise _Rejected("document_invalid")
    try:
        if hashlib.sha256(WHEEL.read_bytes()).hexdigest() != WHEEL_SHA256:
            raise _Rejected("document_unavailable")
        if sys.version_info < (3, 11):
            # The isolated reader has no access to global site packages.
            dep = WHEEL.parent.parent / "vendor" / "typing_extensions.py"
            if hashlib.sha256(dep.read_bytes()).hexdigest() != "4040ca1a1ecbee00d1385c12a93084d1c5bd46f0b774f07e5ae7e91c4f55e696":
                raise _Rejected("document_unavailable")
            sys.path.append(str(dep.parent))
        sys.path.insert(0, str(WHEEL))
        import pypdf
    except (OSError, ImportError):
        raise _Rejected("document_unavailable") from None

    class Reader(pypdf.PdfReader):
        def _handle_encryption(self, password):
            # Reject at the trailer, before the library tries even an empty password.
            raise _Rejected("document_encrypted")

    pypdf.overwrite_configuration(
        jbig2dec_binary=None, disable_legacy_handling=True, page_tree_maximum_entries=4096,
        stream_decoding_work_maximum_length=32 * 1024 * 1024,
        zlib_maximum_output_length=16 * 1024 * 1024,
    )
    try:
        pages = Reader(io.BytesIO(data)).pages
        if len(pages) > MAX_PAGES:
            raise _Rejected("document_too_large")
        result = io.StringIO()
        for page in pages:
            text = page.extract_text().strip("\n")
            if text:
                if result.tell():
                    result.write("\n\n")
                result.write(text)
                if result.tell() > MAX_CHARS:
                    raise _Rejected("document_too_long")
        return result.getvalue()
    except pypdf.errors.LimitReachedError:
        raise _Rejected("document_too_large") from None


def _guard(event, args):
    # Additional guard against optional decoders starting helpers or writing files.
    if (event.startswith(("socket.", "subprocess."))
            or event in ("os.system", "os.posix_spawn", "os.fork", "os.exec", "os.mkdir")
            or (event == "open" and args[2] & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC))):
        raise _Rejected("document_invalid")


def _worker():
    import resource

    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
    resource.setrlimit(resource.RLIMIT_CPU, (6, 7))
    if sys.platform.startswith("linux"):
        resource.setrlimit(resource.RLIMIT_AS, (192 * 1024 * 1024,) * 2)
        resource.setrlimit(resource.RLIMIT_NPROC, (0, 0))
    sys.addaudithook(_guard)
    try:
        data = sys.stdin.buffer.read(MAX_BYTES + 1)
        kind = sys.argv[1]
        if kind not in KINDS or len(data) > MAX_BYTES:
            raise _Rejected("document_invalid")
        text = {"pdf": _pdf, "docx": _docx}.get(kind, _plain)(data)
        text = text.replace("\r\n", "\n").replace("\r", "\n")
        if len(text) > MAX_CHARS:
            raise _Rejected("document_too_long")
        if re.search(r"[\x00-\x08\x0b-\x1f\x7f-\x9f]", text):
            raise _Rejected("document_invalid")
        if not re.search(r"[^\s\u200b\ufeff]", text):
            raise _Rejected("document_empty")
        sys.stdout.buffer.write(text.encode("utf-8"))
        return 0
    except _Rejected as error:
        code = str(error)
    except (MemoryError, RecursionError):
        code = "document_too_large"
    except Exception:
        # Never send library diagnostics or fragments of a broken file to callers.
        code = "document_invalid"
    sys.stdout.buffer.write(code.encode("ascii"))
    return 1


def extract(kind, data: bytes) -> str:
    """Return the full extracted text or a public jobs.Fault, never a partial draft."""
    from jobs import Fault

    if not isinstance(kind, str) or kind not in KINDS or not isinstance(data, bytes):
        code = "document_invalid"
    elif len(data) > MAX_BYTES:
        code = "document_too_large"
    elif not data:
        code = "document_empty"
    else:
        code = "document_unavailable"
        try:
            result = subprocess.run(
                [sys.executable, "-I", "-B", "-S", str(Path(__file__).resolve()), kind],
                input=data, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=TIMEOUT,
                cwd="/", env={"PATH": ""},
            )
            if result.returncode == 0 and result.stdout:
                return result.stdout.decode("utf-8")
            if result.returncode in (-signal.SIGXCPU, -signal.SIGKILL):
                code = "document_too_large"
            elif result.returncode == 1 and result.stdout.decode("ascii") in ERRORS:
                code = result.stdout.decode("ascii")
        except subprocess.TimeoutExpired:
            code = "document_too_large"
        except (OSError, UnicodeError):
            pass
    status, message = ERRORS[code]
    raise Fault(status, code, message)


if __name__ == "__main__":
    sys.exit(_worker())
