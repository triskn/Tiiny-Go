"""Exercise the actual Store command, one dynamic port and a synthetic model gateway."""
import argparse
import http.client
import json
from pathlib import Path
import secrets
import ssl
import subprocess
import sys
import tempfile
import threading
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
import integration as fixture
from integration import HOST, Fake, Lab, Provider, check, uid


class StoreLab(Lab):
    def __init__(self, app, work, api):
        super().__init__(app, work, api)
        self.https = self.http
        self.root = f"https://{HOST}:{self.http}"
        self.env = dict(HOME=str(work), TMPDIR=str(work), PATH="/usr/bin:/bin:/usr/local/bin",
                        TIINY_DATA_DIR=str(work), TIINY_BIND=HOST, TIINY_HTTP_PORT=str(self.http),
                        TIINY_BASE_URL=f"http://{HOST}:{api.server_port}/pocket/v1/",
                        TIINY_API_KEY=api.key)
        self.entry = [sys.executable, "-IB", str(app / "code/store.py")]

    def start(self):
        with self.out.open("ab") as log:
            self.proc = subprocess.Popen(self.entry, env=self.env, cwd=self.work,
                                         stdout=log, stderr=log, stdin=subprocess.DEVNULL)
        for _ in range(200):
            if self.proc.poll() is not None:
                raise RuntimeError("Store process exited")
            try:
                if self.plain("/healthz")[0] == 200:
                    return
            except OSError:
                pass
            time.sleep(.05)
        raise TimeoutError("No HTTP health probe")

    def launch(self, address, ok=True):
        result = subprocess.run([*self.entry, "link", address], env=self.env, cwd=self.work,
                                capture_output=True, timeout=15)
        if not ok:
            assert result.returncode and not result.stdout
            return
        assert result.returncode == 0 and result.stdout.startswith((self.root + "/manage#owner=").encode())
        assert self.api.key.encode() not in result.stdout + result.stderr
        self.ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        self.ctx.load_verify_locations(cafile=str(self.dir / "https.pem"))
        self.ctx.verify_flags |= getattr(ssl, "VERIFY_X509_PARTIAL_CHAIN", 0)
        return result.stdout.decode().strip().split("#owner=")[1]

    def setup_page(self, expected):
        conn = http.client.HTTPConnection(HOST, self.http, timeout=3)
        conn.request("GET", "/", headers={"Host": "untrusted.invalid"})
        result = conn.getresponse()
        page = result.read()
        conn.close()
        assert result.status == 200 and expected in page and b"untrusted.invalid" not in page
        assert self.api.key.encode() not in page and not self.api.hits
        assert self.plain("/api/state")[0] == 404


def run(lab):
    grant = lab.env.pop("TIINY_API_KEY")
    lab.start()
    lab.setup_page(b"Model access required")
    lab.launch(lab.root, ok=False)
    lab.stop()
    check("no credential fallback or workspace access with a missing grant", True)
    lab.env.update(TIINY_ALLOW_MANAGEMENT="1", TIINY_ALLOW_GUESTS="1",
                   TIINY_TAILSCALE="auto", TIINY_REMOTE_ORIGIN="https://ignored.example.ts.net")
    lab.env["TIINY_API_KEY"] = grant
    lab.start()
    lab.setup_page(b"Waiting for owner approval")
    lab.launch("http://untrusted.invalid", ok=False)
    code = lab.launch(lab.root)
    lab.launch("https://other.invalid", ok=False)
    check("only operator approval selects the HTTPS origin", not lab.api.hits)
    assert lab.plain("/")== (303, lab.root + "/manage")
    assert lab.plain("/api/state")[0] == 404
    lab.req("/api/state", want=401)
    lab.req("/manage", Host="other.invalid", want=403)
    lab.req("/api/authorize", {"code": grant}, want=401)
    prefix, cookie = lab.authorize(code)
    lab.req("/api/authorize", {"code": code}, want=401)
    check("one TCP port, TLS-only workspace, single-use owner login", True)

    def admin(path, payload=None, want=200):
        return lab.req(prefix+path, payload, cookie, want=want)[0]

    state = admin("state")
    assert not state["modelCare"]["management"] and "instant" not in state
    admin("instant/start", {}, want=404)
    admin("pair/start", {"route": "tailscale"}, want=503)
    admin("models/prepare", {}, want=403)
    device = state["device"]
    check("injected URL, bearer, discovered chat and speech models",
          device["ready"] and device["asrReady"] and device["models"] == [fixture.CHAT]
          and device["model"] == fixture.CHAT and device["asrModel"] == fixture.ASR)
    admin("pair/start", {"route":"lan", "remember":True})
    pair = admin("state")["pairing"]
    assert pair["url"].startswith(lab.root + "/#pair=") and b"<svg" in admin("qr.svg")
    _, headers, _ = lab.req("/api/pair", {"code":pair["url"].split("#pair=")[1]})
    phone = headers.split(";")[0]
    admin("logout", {})
    audio = b"\x05\x01" * 16000
    reply = lab.req("/api/transcribe", audio, phone)[0]
    check("dictation reaches the discovered speech model", reply["text"] == "Fixture voice")
    msg = dict(id=uid(), chatId=uid(), text="Synthetic mobile message", parent="", lang="en", model=fixture.CHAT)
    lab.req("/api/chats/send", msg, phone, 202)
    stream = lab.req("/api/chats/stream", dict(chatId=msg["chatId"], id=msg["id"]), phone)[0]
    check("phone chat completes over SSE after manager sign-out", b'"status":"done"' in stream)
    job = dict(id=uid(), text="Synthetic task")
    lab.req("/api/tasks", job, phone, 202)
    for _ in range(80):
        task = lab.req("/api/state", cookie=phone)[0]["tasks"][0]
        if task["status"] == "done":
            break
        time.sleep(.05)
    check("task uses discovered model", task.get("result") == "**Hello** Pocket")
    lab.stop()
    lab.start()
    assert lab.req("/api/state", cookie=phone)[0]["chats"][0]["id"] == msg["chatId"]
    check("origin, certificate, paired phone and history survive restart", True)
    lab.stop()
    lab.env["TIINY_API_KEY"] = secrets.token_urlsafe()
    lab.start()
    state = lab.req("/api/state", cookie=phone)[0]
    assert state["device"]["accessDenied"] and not state["device"]["ready"] and lab.api.denials
    lab.stop()
    check("denied grant fails closed without model control or retries on another endpoint",
          not lab.api.unexpected and sum(p.endswith("/chat/completions") for p, _ in lab.api.hits) == 2)
    check("logs omit synthetic secrets", all(value.encode() not in lab.out.read_bytes()
          for value in (grant, code, cookie, phone, lab.env["TIINY_API_KEY"])))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--app", type=Path, default=Path(__file__).resolve().parents[1])
    app = parser.parse_args().app.resolve()
    assert __debug__
    fixture.CHAT, fixture.ASR = "Example/Small-Chat", "Example/Transcriber-ASR"
    with tempfile.TemporaryDirectory() as tmp, Provider((HOST, 0), Fake) as api:
        api.denials, api.hits, api.unexpected = 0, [], []
        threading.Thread(target=api.serve_forever, daemon=True).start()
        lab = StoreLab(app, Path(tmp), api)
        try:
            run(lab)
        finally:
            lab.stop()
            api.shutdown()


if __name__ == "__main__":
    main()
