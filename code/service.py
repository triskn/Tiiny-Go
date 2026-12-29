"""Tiiny Go Web Agent. HTTPS clients share a queue and data volume on Pocket."""

import socket
import socketserver
import ssl
from contextlib import ExitStack
from contextlib import nullcontext
import http.server
import json
import os
import signal
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "vendor"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from broker import ROOT, LocalModel, encode, stamp
from chats import Chats
from jobs import Fault, Jobs
from model_care import ModelCare
from pocket_skills import PocketSkills
from alerts import Alerts
from owner import ROUTE, Owners
from pairing import PhoneAccess, cookie_digest, cookie_header
from storage import folder, exclusive, _commit
from qr import qr_svg
from settings import Settings
from tailscale_route import PhoneRoute, tail_address
from transport import identity
from voice import MAX_PCM, MIN_PCM, transcribe
import documents
import websearch

VERSION = "0.1.6-store.1"
ASSETS = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/instant.js": ("instant.js", "application/javascript; charset=utf-8"),
    "/instant.css": ("instant.css", "text/css; charset=utf-8"),
    "/models.js": ("models.js", "application/javascript; charset=utf-8"),
    "/models.css": ("models.css", "text/css; charset=utf-8"),
    "/imports.js": ("imports.js", "application/javascript; charset=utf-8"),
    "/imports.css": ("imports.css", "text/css; charset=utf-8"),
    "/notifications.js": ("notifications.js", "text/javascript; charset=utf-8"),
    "/notifications.css": ("notifications.css", "text/css; charset=utf-8"),
    "/search.js": ("search.js", "application/javascript; charset=utf-8"),
    "/search.css": ("search.css", "text/css; charset=utf-8"),
    "/voice.js": ("voice.js", "application/javascript; charset=utf-8"),
    "/capture.js": ("capture.js", "application/javascript; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
    "/strings.js": ("strings.js", "application/javascript; charset=utf-8"),
    "/format.js": ("format.js", "application/javascript; charset=utf-8"),
    "/format.css": ("format.css", "text/css; charset=utf-8"),
    "/dictation.js": ("dictation.js", "application/javascript; charset=utf-8"),
    "/pocket-black.png": ("pocket-black.png", "image/png"),
    "/pocket-white.png": ("pocket-white.png", "image/png"),
    "/mark.svg": ("mark.svg", "image/svg+xml"),
    "/app.webmanifest": ("app.webmanifest", "application/manifest+json"),
    "/icon-192.png": ("icon-192.png", "image/png"),
    "/icon-512.png": ("icon-512.png", "image/png"),
    "/home.js": ("home.js", "application/javascript; charset=utf-8"),
}
OWNER_ONLY = ("/api/pair/start", "/api/pair/stop", "/api/revoke", "/api/tasks/delete", "/api/qr.svg")
CSP = (
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src blob:; connect-src 'self'; "
    "manifest-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'; "
)
MAX_BODY = 65536
DOCUMENTS = {"/api/import/" + kind: kind for kind in documents.KINDS}
UPLOADS = frozenset(DOCUMENTS) | {"/api/transcribe"}


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"
    server_version = "TiinyGo"
    sys_version = ""

    def log_message(self, *args):
        pass

    def send(self, status, body, media="application/json; charset=utf-8", cookie=None):
        data = body if isinstance(body, bytes) else encode(body)
        self.send_response(status)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        phone = getattr(self, "mode", "") == "phone"
        self.send_header("Content-Security-Policy", CSP + ("worker-src 'self'" if phone else "worker-src 'none'"))
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-DNS-Prefetch-Control", "off")
        self.send_header("Cache-Control", "no-store, private")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Permissions-Policy", "microphone=(self), camera=(), geolocation=()")
        self.send_header("Content-Type", media)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Connection", "close")
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        self.wfile.write(data)

    def origin(self):
        hosts = self.headers.get_all("Host") or []
        if len(hosts) != 1 or len(self.headers.get_all("Cookie") or []) > 1:
            raise Fault(403, "host", "Invalid address.")
        host = hosts[0]
        if self.server.remote:
            with self.server.app.pair.lock:
                if not self.server.remote.accepts(self.server, host):
                    raise Fault(403, "host", "Invalid remote address.")
            self.route_name = "tailscale"
        else:
            self.route_name = self.server.app.settings.routes.get(host)
        if not self.route_name:
            raise Fault(403, "host", "Invalid address.")
        manager = self.path in ("/manage", "/api/authorize") or self.path.startswith("/owner/")
        if manager and (self.route_name != "lan" or tail_address(self.client_address[0])):
            raise Fault(403, "owner", "Open the manager at its local address.")
        self.mode = "owner" if manager else "phone"
        expected = "https://" + host
        origin = self.headers.get_all("Origin") or []
        if origin and origin != [expected]:
            raise Fault(403, "origin", "Only requests from this page are accepted.")
        if self.path.startswith(("/api/", "/owner/")) and self.headers.get(
            "Sec-Fetch-Site", "same-origin"
        ) not in ("same-origin", "none"):
            raise Fault(403, "site", "Cross-site task requests are blocked.")
        if self.command == "POST":
            if origin != [expected] or self.headers.get_all("X-Tiiny-Go") != ["1"]:
                raise Fault(403, "origin", "Use the current Tiiny Go page to send this request.")
            scope = ROUTE.fullmatch(self.path) if self.mode == "owner" else None
            route = scope[2] if scope else self.path if self.mode == "phone" else None
            if route in UPLOADS:
                if self.headers.get_all("Content-Type") != ["application/octet-stream"]:
                    raise Fault(415, "audio" if route == "/api/transcribe" else "document_invalid",
                                "Use the file or voice button in Tiiny Go.")
            elif self.headers.get_content_type() != "application/json":
                raise Fault(415, "json", "JSON is required.")
        if self.headers.get_all("Transfer-Encoding") or self.headers.get("Expect"):
            raise Fault(400, "transfer", "This transfer method is not supported.")

    def body(self):
        try:
            lengths = self.headers.get_all("Content-Length")
            if not lengths or len(lengths) != 1:
                raise ValueError()
            n = int(lengths[0])
            if not 0 < n <= MAX_BODY:
                raise ValueError()
            data = self.rfile.read(n)
            if len(data) != n:
                raise ValueError()
            obj = json.loads(data.decode("utf-8"))
            if not isinstance(obj, dict):
                raise ValueError()
            return obj
        except (ValueError, RecursionError):
            raise Fault(400, "body", "This request is too large or has an invalid format.") from None

    def upload(self, app, key, owner, path):
        # A filename, target path, prompt or model is never part of this protocol.
        def authorize():
            if owner:
                return app.owners.require(self.path, self.headers.get("Cookie", ""))
            return app.pair.require(key)
        authorize()
        kind = DOCUMENTS.get(path)
        invalid = "document_invalid" if kind else "audio"
        lengths = self.headers.get_all("Content-Length") or []
        if len(lengths) != 1 or not lengths[0].isascii() or not lengths[0].isdigit() or len(lengths[0]) > 8:
            raise Fault(400, invalid, "Unknown file size.")
        n = int(lengths[0])
        if kind:
            if n > documents.MAX_BYTES:
                raise Fault(413, "document_too_large", "Document too large.")
            if not n:
                raise Fault(422, "document_empty", "This document is empty.")
        elif not MIN_PCM <= n <= MAX_PCM or n % 2:
            raise Fault(400, "audio", "Record between 0.3 and 18 seconds of audio.")
        if not app.upload.acquire(blocking=False):
            raise Fault(429, "busy", "Pocket is processing another file. Try again shortly.")
        try:
            deadline = time.monotonic() + (60 if kind else 12)
            data = bytearray()
            while len(data) < n:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise Fault(408, "timeout", "Upload timed out. Check your connection.")
                self.connection.settimeout(min(12, remaining))
                try:
                    part = self.rfile.read1(min(65536, n - len(data)))
                except TimeoutError:
                    raise Fault(408, "timeout", "Upload timed out. Check your connection.") from None
                if not part:
                    raise Fault(400, invalid, "File upload incomplete.")
                data.extend(part)
                if kind and len(data) // 262144 != (len(data) - len(part)) // 262144:
                    authorize()
            self.connection.settimeout(10)
            authorize()
            if kind:
                result = documents.extract(kind, bytes(data))
            else:
                with app.jobs.voice_slot():
                    result = transcribe(app.model, data, authorize)
        finally:
            app.upload.release()
        authorize()
        return self.send(200, {"text": result})

    def stream(self, app, payload, authorize):
        # This connection only observes a turn. Closing it never stops inference.
        if not app.readers.acquire(blocking=False):
            raise Fault(429, "busy", "Too many viewers. Close an unused tab and retry.")
        try:
            chat_id, turn_id = payload["chatId"], payload["id"]
            turn = app.chats.turn(chat_id, turn_id)
            authorize()
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream; charset=UTF-8")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
            self.send_header("Cache-Control", "private, no-store, no-transform")
            self.send_header("Connection", "close")
            self.end_headers()
            sent = phase = searched = None
            deadline = time.monotonic() + 45
            heartbeat = 0
            while not app.stop.is_set() and time.monotonic() < deadline:
                try:
                    authorize()
                    text = turn.get("result") or ""
                    status = turn["status"]
                    new_sources = turn.get("searchedAt") != searched
                    if text != sent or status != phase or new_sources:
                        reset = sent is None or not text.startswith(sent)
                        frame = dict(status=status, error=turn.get("error"), reset=reset,
                                     delta=text if reset else text[len(sent):])
                        if turn.get("webQuery") and (reset or new_sources or status not in ("queued", "running")):
                            frame.update({k: turn.get(k) for k in ("webQuery", "webProvider", "sources", "searchedAt")})
                            searched = turn.get("searchedAt")
                        self.wfile.write(b"data: " + encode(frame) + b"\n\n")
                        sent, phase = text, status
                        heartbeat = time.monotonic() + 4
                    elif time.monotonic() >= heartbeat:
                        self.wfile.write(b": alive\n\n")
                        heartbeat = time.monotonic() + 4
                    if status not in ("queued", "running"):
                        break
                    app.stop.wait(.08 if status == "running" else .35)
                    turn = app.chats.turn(chat_id, turn_id)
                except (Fault, OSError):
                    return
        finally:
            app.readers.release()

    def chat(self, app, path, payload, key, owner):
        action = path.removeprefix("/api/chats/")
        fields = {
            "send": {"chatId", "id", "parent", "text", "model", "lang"},
            "read": {"chatId"}, "rename": {"chatId", "title"}, "delete": {"chatId"},
            "cancel": {"chatId", "id"}, "stream": {"chatId", "id"},
        }
        if action == "send" and "webQuery" in payload:
            fields["send"].add("webQuery")
        if action not in fields or set(payload) != fields[action]:
            raise Fault(400, "fields", "Invalid chat request.")
        def authorize():
            if owner:
                return app.owners.require(self.path, self.headers.get("Cookie", ""))
            return app.pair.require(key)
        cid = payload["chatId"]
        if action == "stream":
            return self.stream(app, payload, authorize)
        status = 200
        # Protect mutations against revocation between body parsing and dispatch.
        with (app.owners.lock if owner else app.pair.lock):
            authorize()
            if action == "read":
                result = {"chat": app.chats.get(cid)}
            elif action == "send":
                status, turn = app.chats.submit(payload)
                result = {"turn": turn}
            elif action == "rename":
                result = {"chat": app.chats.rename(cid, payload["title"])}
            elif action == "delete":
                app.chats.delete(cid)
                result = {"ok": True}
            else:
                result = {"turn": app.chats.cancel(cid, payload["id"])}
        authorize()
        return self.send(status, result)

    def route(self):
        self.origin()
        app = self.server.app
        method = self.command
        path = self.path
        owner = self.mode == "owner"
        if method == "GET" and path == "/manage" and self.mode == "owner":
            path = "/"
        if method == "GET" and path in ASSETS:
            name, media = ASSETS[path]
            content = (ROOT / "web" / name).read_bytes()
            if path == "/" and self.route_name != "lan":
                content = content.replace(b'<html lang="en">', b'<html lang="en" data-route="remote">', 1)
            return self.send(200, content, media)
        if method == "GET" and path == "/favicon.ico":
            return self.send(204, b"", "image/x-icon")
        if app.jobs.closing:
            raise Fault(503, "draining", "The service is shutting down.")
        if owner and method == "POST" and path == "/api/authorize":
            payload = self.body()
            if set(payload) != {"code"}:
                raise Fault(400, "fields", "A single launch code is required.")
            scope, cookie = app.owners.exchange(payload["code"])
            return self.send(200, {"scope": scope}, cookie=cookie)
        if owner:
            path = app.owners.require(path, self.headers.get("Cookie", ""))
        if not path.startswith("/api/"):
            raise Fault(404, "route", "Page not found.")
        key = cookie_digest(self.headers.get("Cookie", ""), self.route_name)
        if method == "POST" and path in UPLOADS:
            return self.upload(app, key, owner, path)
        if not owner and method == "POST" and path == "/api/pair":
            payload = self.body()
            cookie = app.pair.login(
                payload.get("code"), self.headers.get("User-Agent", ""), self.route_name, key
            )
            return self.send(200, {"ok": True}, cookie=cookie)
        # Parse the whole request before checking revocation, including for slow clients.
        payload = self.body() if method == "POST" else {}
        phone = None if owner else app.pair.require(key)
        if owner and path.startswith("/api/instant/"):
            raise Fault(404, "unavailable", "Guest access is not configured.")
        if not owner and (path in OWNER_ONLY or path.startswith(("/api/instant/", "/api/models/"))):
            raise Fault(403, "owner", "Use the manager for this action.")
        role = self.mode
        if method == "POST" and path.startswith("/api/chats/"):
            return self.chat(app, path, payload, key, owner)
        if not owner and path == "/api/alerts" and method == "GET":
            with app.pair.lock:
                current = app.pair.require(key)
                info = app.alerts.info(current["id"], provision=True)
            return self.send(200, info)
        if not owner and path == "/api/alerts/test" and method == "POST" and not payload:
            result = app.alerts.test(phone["id"])
            app.pair.require(key)
            return self.send(200, result)
        if method == "GET" and path in ("/api/state", "/api/overview"):
            device = app.model.status()
            device["username"] = app.model.display_username()
            state = {
                "device": device,
                "tasks": app.jobs.all() if path == "/api/state" else app.jobs.summaries(),
                "chats": app.chats.all(),
                "client": {"role": role, **({"name": "Manager"} if owner else phone)},
                "pairing": None,
                "now": stamp(),
                "webSearch": {"provider": websearch.PROVIDER},
            }
            if path == "/api/state":
                state["skills"] = app.jobs.skills.cards() if app.jobs.skills else []
            if hasattr(app, "care"):
                app.care.observe(device)
                state["modelCare"] = app.care.state(owner)
            if phone and hasattr(app, "alerts"):
                state["alerts"] = app.alerts.info(phone["id"])
            if owner:
                state.update(app.pair.state())
                app.owners.require(self.path, self.headers.get("Cookie", ""))
            else:
                app.pair.require(key)
            return self.send(200, state)
        if method == "GET" and path == "/api/qr.svg":
            row = app.pair.state()["pairing"]
            if not row:
                raise Fault(404, "expired", "Pairing ended.")
            data = qr_svg(row["url"])
            app.owners.require(self.path, self.headers.get("Cookie", ""))
            if app.pair.state()["pairing"] != row:
                raise Fault(404, "expired", "Pairing ended.")
            return self.send(200, data, "image/svg+xml")
        if method == "POST":
            status, result, cookie = 200, {"ok": True}, None
            # Never hold a session lock during network I/O. Revalidate after reading
            # the body, in the same critical section as the requested mutation.
            with (app.owners.lock if owner else app.pair.lock):
                if owner:
                    app.owners.require(self.path, self.headers.get("Cookie", ""))
                else:
                    phone = app.pair.require(key)
                if path == "/api/tasks":
                    status, task = app.jobs.submit(payload)
                    result = {"task": task}
                elif path == "/api/tasks/cancel" and set(payload) == {"id"}:
                    result = {"task": app.jobs.cancel_schedule(payload["id"])}
                elif not owner and path == "/api/alerts/subscribe" and set(payload) == {"endpoint"}:
                    result = app.alerts.subscribe(phone["id"], payload["endpoint"])
                elif not owner and path == "/api/alerts/disable" and not payload:
                    app.alerts.remove(phone["id"])
                elif owner and path in ("/api/models/preferences", "/api/models/cleanup", "/api/models/prepare"):
                    app.care.action(path.rsplit("/", 1)[1], payload)
                    status = 202
                elif path == "/api/pair/start":
                    remember = payload.get("remember", False)
                    if set(payload) - {"remember", "route"} or type(remember) is not bool:
                        raise Fault(400, "fields", "Choose a valid session length.")
                    app.pair.start(remember=remember, route=payload.get("route", "lan"))
                elif path == "/api/pair/stop":
                    app.pair.stop()
                elif path == "/api/revoke":
                    app.pair.revoke(payload.get("id"))
                    app.alerts.remove(payload["id"])
                elif path == "/api/tasks/delete":
                    app.jobs.delete(payload.get("id"))
                elif path == "/api/logout" and owner and not payload:
                    cookie = app.owners.logout(self.path, self.headers.get("Cookie", ""))
                elif path == "/api/logout" and not owner:
                    app.pair.revoke(phone["id"])
                    app.alerts.remove(phone["id"])
                    cookie = cookie_header("", 0)
                else:
                    raise Fault(404, "route", "This action is unavailable.")
            return self.send(status, result, cookie=cookie)
        raise Fault(404, "route", "This action is unavailable.")

    def do_GET(self):
        try:
            return self.route()
        except Fault as exc:
            return self.send(exc.status, {"error": str(exc), "code": exc.code})
        except (BrokenPipeError, ConnectionError, TimeoutError):
            return
        except Exception as exc:
            print(
                json.dumps(dict(at=stamp(), event="request_error", kind=type(exc).__name__)), flush=True
            )
            return self.send(500, {"error": "Could not complete the request. Refresh to check its status.", "code": "service"})

    do_POST = do_GET


class Entrance(http.server.BaseHTTPRequestHandler):
    """Plain HTTP is for the app-store launch and liveness probe only."""
    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path == "/healthz":
            self.send_response(503 if self.server.app.stop.is_set() else 200)
        elif self.path in ("/", "/manage"):
            self.send_response(303)
            self.send_header("Location", self.server.app.settings.origins["lan"] + "/manage")
        else:
            self.send_response(404)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Length", "0")
        self.end_headers()


class Listener(http.server.ThreadingHTTPServer):
    request_queue_size = 32
    daemon_threads = True

    def __init__(self, app, port, ctx=None, *, remote=None, bind=None, shared=False):
        self.shared = shared
        self.ctx, self.app = ctx, app
        self.remote = remote
        self.slots = threading.BoundedSemaphore(32)
        super().__init__((bind or app.settings.bind, port), Handler if ctx else Entrance)

    def server_bind(self):
        if self.remote:
            self.remote.bind(self.socket)
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address

    def verify_request(self, request, address):
        if self.remote:
            return tail_address(address[0])
        if self.app.settings.tail_enabled:
            # A wildcard LAN listener must not double as a remote manager.
            return not (tail_address(address[0]) or tail_address(request.getsockname()[0]))
        return True

    def process_request(self, request, address):
        if not self.slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, address)
        except Exception:
            self.slots.release()
            raise

    def process_request_thread(self, request, address):
        try:
            request.settimeout(8)
            # The Store publishes one TCP port. Only TLS records can reach Handler.
            if self.shared and request.recv(1, socket.MSG_PEEK) != b"\x16":
                Entrance(request, address, self)
            elif self.ctx:
                with self.ctx.wrap_socket(request, server_side=True) as tls:
                    tls.settimeout(15)
                    self.finish_request(tls, address)
                    # Send close_notify even when an invalid POST was rejected
                    # before its body was read. Do not wait on a slow peer.
                    tls.settimeout(0.25)
                    tls.unwrap().close()
            else:
                self.finish_request(request, address)
        except (OSError, ssl.SSLError):
            pass
        finally:
            self.shutdown_request(request)
            self.slots.release()

    def handle_error(self, *args):
        pass


class App:
    def __init__(self, settings, data):
        self.settings = settings
        self.model = LocalModel()
        self.ctx, fingerprint = identity(data, settings)
        _commit(data / "fingerprint", fingerprint.encode("ascii"))
        remote = PhoneRoute(self, data, Listener) if settings.tail_enabled else None
        self.pair = PhoneAccess(settings.origins, data, fingerprint, remote)
        self.readers = threading.BoundedSemaphore(6)
        self.owners = Owners(data, settings.origins["lan"])
        self.jobs = Jobs(data / "tasks.sqlite3", self.model)
        self.jobs.skills = PocketSkills(self.model)
        self.chats = Chats(data / "chats.sqlite3", self.jobs, self.model)
        self.upload = threading.Lock()
        self.stop = threading.Event()
        self.care = ModelCare(self.model, data, self.jobs, self.stop)
        self.jobs.care = self.care
        self.alerts = Alerts(data, self.pair, self.jobs, self.stop)

    def serve(self, *, shared_port=False, on_ready=None):
        with ExitStack() as sockets:
            if shared_port:
                servers = [sockets.enter_context(Listener(self, self.settings.http, self.ctx, shared=True))]
            else:
                servers = [sockets.enter_context(Listener(self, self.settings.https, self.ctx)),
                           sockets.enter_context(Listener(self, self.settings.http))]
            self.chats.start()
            self.jobs.start()
            self.care.start()
            self.alerts.worker.start()
            self.pair.maintain()
            for server in servers:
                threading.Thread(target=server.serve_forever, args=(0.1,), daemon=True).start()
            if on_ready:
                on_ready()
            print(json.dumps({"event": "ready", "version": VERSION}), flush=True)
            try:
                while not self.stop.wait(1):
                    self.pair.maintain()
                    if self.jobs.stop.is_set():
                        raise RuntimeError("Task storage stopped.")
            finally:
                self.stop.set()
                if self.pair.remote:
                    with self.pair.lock:
                        self.pair.remote.close()
                for server in servers:
                    server.shutdown()
                self.alerts.worker.join(2)
                self.jobs.shutdown()
                self.chats.shutdown()


def main():
    os.umask(0o077)
    if os.getuid() == 0:
        raise SystemExit("Run Tiiny Go as the unprivileged app user.")
    try:
        settings = Settings()
        data = folder()
    except (ValueError, OSError):
        raise SystemExit("Check TIINY_PUBLIC_ORIGIN, optional remote origin, ports and data directory.") from None
    try:
        with exclusive(data / "service.lock", wait=False):
            app = App(settings, data)
            for sig in (signal.SIGTERM, signal.SIGINT):
                signal.signal(sig, lambda *_: app.stop.set())
            app.serve()
    except BlockingIOError:
        raise SystemExit("Another instance is using this volume.") from None
    except Exception as exc:
        # Never echo the URL, model grant, user input or a raw upstream error.
        raise SystemExit(f"Startup or runtime error ({type(exc).__name__}). Check model configuration, private volume, TLS files and ports.") from None


if __name__ == "__main__":
    main()
