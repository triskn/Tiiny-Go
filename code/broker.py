"""Server-side model transport using only the Web Agent's configured grant."""

from __future__ import annotations

import http.client
import ipaddress
import json
import os
import re
import stat
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent
MODEL = os.getenv("TIINY_CHAT_MODEL") or "default"
ASR = os.getenv("TIINY_ASR_MODEL") or "auto-asr"
MAX_CHARS = 6000
_KEY_ERROR = "Set TIINY_API_KEY or mount a readable TIINY_API_KEY_FILE."
_SEGMENT = re.compile(r"[a-zA-Z0-9_~.-]+")
_NON_CHAT = re.compile(r"(?:^|[-/_. ])(?:asr|stt|tts|whisper|embedding[s]?|embed|rerank(?:er)?|diffusion|ocr|image|video|music|3d)(?:$|[-/_. ])", re.I)
_SPEECH = re.compile(r"(?:^|[-/_. ])(?:asr|stt|whisper|speech[-_ ]to[-_ ]text|speech[-_ ]recognition)(?:$|[-/_. ])", re.I)
_FIELDS = ("id", "type", "model_type", "task")
_READY = {"", "running", "ready", "loaded", "active", "online"}


def _model_id(value):
    # Inference IDs are JSON fields or URL-encoded query values, never URL paths.
    return (isinstance(value, str) and 0 < len(value) <= 256 and value.isprintable()
            and value.strip() == value and all(part not in ("", ".", "..") for part in value.split("/")))


def stamp():
    return time.time_ns() // 1000000


def encode(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def _valid_segment(value):
    return bool(_SEGMENT.fullmatch(value)) and value not in (".", "..")


def _target(url):
    # One administrator-configured endpoint. No browser-controlled origins,
    # redirects, environment HTTP proxies, URL credentials or query tokens.
    error = "Set TIINY_BASE_URL to the model service root or its /v1 URL."
    if (not url or len(url) > 2048 or not url.isascii() or not url.isprintable()
            or any(c in url for c in " ?#@\\%")):
        raise ValueError(error)
    try:
        parts = urlsplit(url)
        port = parts.port
        host = parts.hostname
    except ValueError:
        raise ValueError(error) from None
    if parts.scheme not in ("http", "https") or port == 0 or not host or parts.netloc.endswith(":"):
        raise ValueError(error)
    if ":" in host or re.fullmatch(r"[\d.]+", host):
        try:
            address = ipaddress.ip_address(host)
        except ValueError:
            raise ValueError(error) from None
        if address.is_unspecified or address.is_multicast:
            raise ValueError(error)
        if address.version == 6 and parts.netloc.lower() != f"[{host}]" + (f":{port}" if port else ""):
            raise ValueError(error)
    elif (len(host) > 254 or "[" in parts.netloc or
          not all(re.fullmatch(r"[a-z0-9_][a-z0-9_-]{0,62}", part)
                  for part in host.removesuffix(".").split("."))):
        raise ValueError(error)
    path = parts.path.removesuffix("/")
    if path and not all(_valid_segment(part) for part in path[1:].split("/")):
        raise ValueError(error)
    return parts.scheme, host, port, path.removesuffix("/v1")


class GrantError(ValueError):
    def __init__(self):
        super().__init__(_KEY_ERROR)


def _read_secret(path):
    # Read the current mounted file on every call. Do not keep using an old
    # grant after revocation, a failed read or a partial write.
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as f:
            info = os.fstat(fd)
            if not stat.S_ISREG(info.st_mode) or not 1 <= info.st_size <= 4098:
                raise ValueError()
            raw = f.read(4099)
            if len(raw) != info.st_size or os.fstat(fd).st_mtime_ns != info.st_mtime_ns:
                raise ValueError()
            return raw.decode("ascii").removesuffix("\n").removesuffix("\r")
    except (OSError, ValueError):
        raise GrantError() from None


class ModelResponseError(RuntimeError):
    def __init__(self, status):
        super().__init__("Model service request failed.")
        self.status = status


def _listed(row):
    key = row.get("id") if isinstance(row, dict) else None
    return (_model_id(key) and row.get("ready", True) is True and row.get("loaded", True) is True
            and str(row.get("status", "")).casefold() in _READY)


def _speech_status(row, *, runtime=False):
    if row.get("supports_asr") is False:
        return "unsupported"
    if any(not isinstance(row.get(key, True), bool) for key in ("supports_asr", "loaded", "ready")):
        return "unknown"
    if runtime and row.get("status") == "running":
        return "unknown" if row.get("ready") is False or row.get("loaded") is False else "ready"
    status = str(row.get("status", "")).lower()
    if status in ("loading", "starting", "launching", "preparing"):
        return "loading"
    if status in ("downloading", "installing", "verifying", "updating"):
        return "downloading"
    if status in ("downloaded", "stopped", "unloaded", "idle") or (not status and row.get("loaded") is False):
        return "idle"
    if not runtime and _listed(row):
        return "ready"
    return "unknown"


def chat_capable(row):
    if not _listed(row) or row["id"] == ASR:
        return False
    # Explicit platform metadata takes precedence over the OpenAI list format.
    if "supports_chat" in row:
        return row["supports_chat"] is True
    if row.get("supports_asr") is True:
        return False
    return not any(pattern.search(str(row.get(field, ""))) for field in _FIELDS
                   for pattern in (_NON_CHAT, _SPEECH))


class LocalModel:
    def __init__(self):
        self._scheme, self._host, self._port, self._prefix = _target(os.getenv("TIINY_BASE_URL"))
        flag = os.getenv("TIINY_ALLOW_MANAGEMENT") or "0"
        if flag not in ("0", "1"):
            raise ValueError("TIINY_ALLOW_MANAGEMENT must be 0 or 1.")
        self.management = flag == "1"
        self.chat_id = os.getenv("TIINY_CHAT_MODEL") or MODEL
        self.asr_id = os.getenv("TIINY_ASR_MODEL") or ASR
        self.discover_chat = not self.management and os.getenv("TIINY_CHAT_MODEL", "") in ("", "default")
        self.discover_asr = not self.management and not os.getenv("TIINY_ASR_MODEL")
        for model in (self.chat_id, self.asr_id):
            if not _model_id(model):
                raise ValueError("Check the configured model identifiers.")
            if self.management and (len(model) > 200 or not all(_valid_segment(part) for part in model.split("/"))):
                raise ValueError("Check the configured management model identifiers.")
        if not (self.discover_chat or self.discover_asr) and self.asr_id == self.chat_id:
            raise ValueError("Use different chat and speech model identifiers.")
        self._file = os.getenv("TIINY_API_KEY_FILE")
        self._key = os.getenv("TIINY_API_KEY")
        if bool(self._file) == bool(self._key) or self._file and not os.path.isabs(self._file):
            raise GrantError()
        self._secret_lock = threading.Lock()
        self._version = 0
        self._secret()
        self._name_lock = threading.Lock()
        self._name_cache = None
        self.active = None
        self.guard = threading.RLock()
        self.request_gate = threading.Lock()
        self.last = None

    def _secret(self):
        with self._secret_lock:
            key = _read_secret(self._file) if self._file else self._key
            if not key or not re.fullmatch(r"[!-~]{1,4096}", key):
                raise GrantError()
            if key != self._key:
                self._key = key
                self._version += 1
            return key, self._version

    @contextmanager
    def call(self, path, body=None, timeout=5, content_type="application/json", on_connect=None):
        if not path.startswith("/v1/") and not (self.management and path.startswith(("/api/v1/", "/kb/"))):
            raise ModelResponseError(403)
        key, _ = self._secret()
        cls = http.client.HTTPSConnection if self._scheme == "https" else http.client.HTTPConnection
        conn = cls(self._host, self._port, timeout=timeout)
        try:
            headers = {
                "Authorization": "Bearer " + key,
                "Content-Type": content_type,
                "Accept-Encoding": "identity",
                "Connection": "close",
            }
            if on_connect:
                conn.connect()
                on_connect(conn.sock)
            conn.request("POST" if body is not None else "GET", self._prefix + path, body=body, headers=headers)
            response = conn.getresponse()
            if response.status in (401, 403):
                # Never retry a generation or change the configured provider.
                self.last = None
            yield response
        finally:
            conn.close()

    def get(self, path):
        with self.call(path) as r:
            if r.status != 200:
                raise ModelResponseError(r.status)
            data = r.read(512 * 1024 + 1)
            if len(data) > 512 * 1024:
                raise ValueError("Model inventory exceeds size limit.")
            return json.loads(data)

    def _optional_status(self, path):
        # Only inference can proceed on a scoped endpoint. Management uses
        # Device.guard, whose separate checks require a positive idle response.
        try:
            status = self.get(path)
            if not isinstance(status, dict):
                raise ValueError("Invalid device status.")
            return status
        except ModelResponseError as exc:
            if exc.status not in (403, 404, 405, 501):
                raise
            return None

    def display_username(self):
        """Read only a display name and only when explicitly granted management access."""
        if not self.management:
            return "Tiiny"
        with self._name_lock:
            try:
                _, version = self._secret()
                if self._name_cache:
                    until, name, generation = self._name_cache
                    if generation == version and time.monotonic() < until:
                        return name
                data = self._profile()
                name = "Tiiny"
                profile = data.get("profile", data)
                if isinstance(profile, dict):
                    value = profile.get("user_name") or profile.get("username")
                    if isinstance(value, str) and 0 < len(value.strip()) <= 64 and value.isprintable():
                        name = value.strip()
                        if name.casefold() == "tiiny":
                            name = "Tiiny"
                self._name_cache = (time.monotonic() + 60, name, version)
                return name
            except (OSError, http.client.HTTPException, ValueError, RecursionError):
                return "Tiiny"

    def _profile(self):
        with self.call("/kb/user-context", timeout=1) as r:
            if r.status != 200:
                return {}
            raw = r.read(65537)
        if len(raw) > 65536:
            return {}
        data = json.loads(raw)
        if not isinstance(data, dict) or data.get("status", "ok") != "ok" or data.get("error"):
            return {}
        return data

    def speech_model(self, rows):
        if not self.discover_asr or not isinstance(rows, list):
            return self.asr_id
        # Prefer a ready recognizer, retaining a pending one for the status UI.
        # Two contradictory rows for one ID must never authorize an audio upload.
        states = {}
        candidates = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            key = row.get("id")
            if not _model_id(key):
                continue
            states.setdefault(key, set()).add(_speech_status(row))
            if (row.get("supports_asr") is True or
                    ("supports_asr" not in row and any(_SPEECH.search(str(row.get(k, ""))) for k in _FIELDS))):
                candidates.append(key)
        for key in candidates:
            if states[key] == {"ready"}:
                return key
        return candidates[0] if candidates else None

    def asr_ready(self, rows):
        return self._asr_state(rows) == "ready"

    def _asr_state(self, rows):
        # The inference list describes this grant, not everything installed on Pocket.
        if not isinstance(rows, list):
            return "unknown"
        selected = self.speech_model(rows)
        states = {_speech_status(row) for row in rows if selected is not None and isinstance(row, dict) and row.get("id") == selected}
        if not states:
            if any(not isinstance(r, dict) or not isinstance(r.get("id"), str) or not r["id"].strip()
                   for r in rows):
                return "unknown"
            return "idle"
        # Conflicting entries are not evidence that it is safe to send audio.
        if states != {"ready"}:
            return states.pop() if len(states) == 1 else "unknown"
        if not self.management:
            return "ready"
        try:
            status = self._optional_status("/api/v1/models/npu/status")
            if status is None:
                return "ready"
            states = {_speech_status(m, runtime=True) for m in status["models"] if m.get("model_id") == self.asr_id}
            return states.pop() if len(states) == 1 else "unknown"
        except Exception:
            return "unknown"

    def chat_models(self, rows=None):
        if rows is None:
            rows = self.get("/v1/models")["data"]
        if not isinstance(rows, list):
            return []
        unavailable = {row["id"] for row in rows if isinstance(row, dict)
                       and isinstance(row.get("id"), str) and not chat_capable(row)}
        available = list(dict.fromkeys(row["id"] for row in rows if chat_capable(row)
                                       and row["id"] not in unavailable
                                       and (self.discover_asr or row["id"] != self.asr_id)))
        # The first unselected chat in the browser uses the configured default.
        if not self.discover_chat and self.chat_id in available:
            available.remove(self.chat_id)
            available.insert(0, self.chat_id)
        return available

    def status(self, fresh=False):
        with self.guard:
            info = dict(
                name="Tiiny Pocket", suffix="", model="a chat model" if self.discover_chat else self.chat_id, ready=False, online=False,
                asrModel="a speech recognition model" if self.discover_asr else self.asr_id,
                asrReady=False, asrState="unknown", models=[], loaded=[], reason="", accessDenied=False
            )
            try:
                _, generation = self._secret()
                if (self.last and not fresh and self.last[2] == generation
                        and time.monotonic() - self.last[0] < 4.8):
                    return dict(self.last[1])
                rows = self.get("/v1/models")["data"]
                if not isinstance(rows, list):
                    raise ValueError()
                info["online"] = True
                info["loaded"] = list(dict.fromkeys(row["id"] for row in rows if _listed(row)))
                info["models"] = self.chat_models(rows)
                if self.discover_chat:
                    info["model"] = info["models"][0] if info["models"] else "a chat model"
                info["asrModel"] = self.speech_model(rows) or "a speech recognition model"
                info["asrState"] = self._asr_state(rows)
                info["asrReady"] = info["asrState"] == "ready"
                if info["model"] not in info["models"]:
                    info["reason"] = "Load the task model in TiinyOS."
                else:
                    info["ready"] = True
                self.last = (time.monotonic(), info, generation)
            except (ValueError, ModelResponseError, OSError, http.client.HTTPException, KeyError, TypeError, RecursionError) as error:
                self.last = None
                if getattr(error, "status", None) in (401, 403) or isinstance(error, GrantError):
                    info["accessDenied"] = True
                    info["reason"] = "Check Tiiny Go model access in TiinyOS."
                else:
                    info["reason"] = "The model service is temporarily unavailable."
            return dict(info)

    def idle(self):
        # Inference-only grants rely on the bounded local dispatch gate and
        # provider busy responses. Only an authorized manager can inspect NPU use.
        if not self.management:
            return True
        for path, field in (("/api/v1/npu/status", "occupants"), ("/api/v1/models/running", "pending")):
            status = self._optional_status(path)
            if status is not None and status.get(field) != []:
                return False
        return True
