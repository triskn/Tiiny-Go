"""Store entry point. Trust only an operator-provisioned HTTPS origin."""
import os
from pathlib import Path
import signal
import sys
import threading
import time
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent))
from service import App, Entrance, Listener, ROOT
from owner import issue
from settings import canonical_origin, Settings
from storage import _commit, _read, exclusive, folder


def origin(data):
    configured = os.getenv("TIINY_PUBLIC_ORIGIN")
    if configured:
        return canonical_origin(configured)
    try:
        return canonical_origin(_read(data / "store-origin").decode("ascii"))
    except FileNotFoundError:
        return None


class Setup(Entrance):
    """No API, link issuance, host reflection or model requests before setup."""
    def do_GET(self):
        if self.path not in ("/", "/manage"):
            return super().do_GET()
        page = (ROOT / "web" / "setup.html").read_bytes()
        if not os.getenv("TIINY_API_KEY"):
            page = page.replace(b"Waiting for owner approval", b"Model access required").replace(
                b"Ask the device operator for a private manager link.",
                b"Ask the device operator to grant model access in TiinyOS and recreate this agent.")
        self.send_response(200)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Security-Policy",
                         "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
        self.send_header("Content-Length", str(len(page)))
        self.end_headers()
        self.wfile.write(page)


def serve(data):
    # The installer assigns a host port after building the image. A LAN
    # visitor must never be able to select that origin with an HTTP header.
    stop = threading.Event()
    for sig in (signal.SIGINT, signal.SIGTERM):
        signal.signal(sig, lambda *_: stop.set())
    _commit(data / "store-ready", None)
    address = origin(data)
    if not address or not os.getenv("TIINY_API_KEY"):
        settings = SimpleNamespace(bind=os.getenv("TIINY_BIND", "0.0.0.0"), tail_enabled=False)
        if settings.bind not in ("0.0.0.0", "127.0.0.1"):
            raise ValueError("Invalid bind address.")
        with Listener(SimpleNamespace(settings=settings, stop=stop),
                      int(os.getenv("TIINY_HTTP_PORT", "8080"))) as pending:
            pending.RequestHandlerClass = Setup
            pending.timeout = 0.25
            print('{"event":"setup_required"}', flush=True)
            while not stop.is_set() and (not address or not os.getenv("TIINY_API_KEY")):
                pending.handle_request()
                address = origin(data)
    if stop.is_set():
        return
    os.environ.update(TIINY_PUBLIC_ORIGIN=address, TIINY_ALLOW_MANAGEMENT="0",
                      TIINY_TAILSCALE="off", TIINY_REMOTE_ORIGIN="",
                      TIINY_TAILSCALE_IP="", TIINY_ALLOW_GUESTS="0")
    app = App(Settings(), data)
    for sig in (signal.SIGINT, signal.SIGTERM):
        signal.signal(sig, lambda *_: app.stop.set())
    try:
        app.serve(shared_port=True,
                  on_ready=lambda: _commit(data / "store-ready", address.encode("ascii")))
    finally:
        _commit(data / "store-ready", None)


def link(data, supplied):
    if not os.getenv("TIINY_API_KEY"):
        raise SystemExit("Grant model access and recreate the agent first.")
    with exclusive(data / "store-setup.lock"):
        address = origin(data)
        requested = canonical_origin(supplied) if supplied else None
        if address and requested and address != requested:
            raise SystemExit("Origin changed. Set TIINY_PUBLIC_ORIGIN and recreate the agent.")
        if not address:
            if not requested:
                raise SystemExit("Provide the HTTPS origin with the assigned host port on first use.")
            address = requested
            _commit(data / "store-origin", address.encode("ascii"))
        for _ in range(100):
            try:
                if _read(data / "store-ready").decode("ascii") == address:
                    fingerprint = _read(data / "fingerprint").decode("ascii")
                    print("Check the HTTPS certificate SHA-256 fingerprint on a trusted screen.",
                          fingerprint, file=sys.stderr, sep="\n")
                    print(issue(data, address))
                    return
            except FileNotFoundError:
                pass
            time.sleep(0.1)
        raise SystemExit("Agent not ready. Check the running service and model configuration.")


def main():
    os.umask(0o077)
    if os.getuid() == 0:
        raise SystemExit("Run the agent as the unprivileged application user.")
    data = folder()
    if sys.argv[1:2] == ["link"] and len(sys.argv) in (2, 3):
        link(data, sys.argv[2] if len(sys.argv) == 3 else None)
    elif len(sys.argv) == 1:
        with exclusive(data / "service.lock", wait=False):
            serve(data)
    else:
        raise SystemExit("Usage: store.py [link [HTTPS_ORIGIN]]")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        raise SystemExit(f"Agent error ({type(error).__name__}). Check the volume, HTTPS origin and gateway settings.") from None
