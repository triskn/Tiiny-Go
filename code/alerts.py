"""Phone-scoped, opt-in, payload-free Web Push. Never transmit task data."""
import base64
import http.client
import json
import re
import threading
import time
from urllib.parse import urlsplit

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec

from broker import encode, stamp
from jobs import Fault
from storage import _commit, _read


# Never turn a paired phone's subscription into an arbitrary HTTP destination.
# Only opaque paths from the supported push services. No redirects or proxies.
SERVICES = {
    "web.push.apple.com": r"/[A-Za-z0-9_=.~-]{16,2048}",
    "fcm.googleapis.com": r"/(?:fcm/send|wp)/[A-Za-z0-9_:=-]{16,2048}",
    "updates.push.services.mozilla.com": r"/wpush/v[12]/[A-Za-z0-9_=-]{16,2048}",
}


def destination(endpoint):
    if isinstance(endpoint, str) and endpoint.isascii() and 0 < len(endpoint) <= 2300:
        for host, allowed in SERVICES.items():
            prefix = "https://" + host
            if endpoint.startswith(prefix) and re.fullmatch(allowed, endpoint[len(prefix):]):
                return urlsplit(endpoint)
    raise Fault(400, "push_endpoint", "This push provider is not supported.")


def public_key(key):
    raw = key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def send_ping(endpoint, key):
    # RFC 8030, 8292. Payload-free messages require no subscriber encryption
    # keys. The service worker always displays fixed, locally translated copy.
    import jwt
    url = destination(endpoint)
    token = jwt.encode({"aud": "https://" + url.hostname, "exp": int(time.time()) + 3600},
                       key, algorithm="ES256")
    headers = {"Authorization": "vapid t=" + token + ", k=" + public_key(key),
               "TTL": "3600", "Urgency": "normal", "Topic": "tiiny-tasks", "Content-Length": "0"}
    conn = http.client.HTTPSConnection(url.hostname, 443, timeout=6)
    try:
        conn.request("POST", url.path, body=b"", headers=headers)
        return conn.getresponse().status
    finally:
        conn.close()


class Alerts:
    def __init__(self, folder, pair, jobs, stop):
        self.pair, self.jobs, self.stop = pair, jobs, stop
        self.lock = threading.RLock()
        self.file = folder / "task-alerts.json"
        self.pem = folder / "task-alerts.pem"
        self.clients = {}
        self.key = None
        self.retry = {}
        self.worker = threading.Thread(target=self._loop, name="task-alerts", daemon=True)
        # Invalid state disables delivery, never the task service.
        try:
            self.key = serialization.load_pem_private_key(_read(self.pem), password=None)
            if not isinstance(self.key, ec.EllipticCurvePrivateKey) or not isinstance(self.key.curve, ec.SECP256R1):
                raise ValueError()
            raw = json.loads(_read(self.file))
            if not isinstance(raw, dict) or len(raw) > 4:
                raise ValueError()
            for row in raw.values():
                if not isinstance(row, dict) or type(row["since"]) is not int:
                    raise ValueError()
                destination(row["endpoint"])
            self.clients = raw
        except (OSError, TypeError, ValueError, KeyError, Fault):
            self.clients = {}

    def _save(self):
        _commit(self.file, encode(self.clients) if self.clients else None)

    def info(self, phone, provision=False):
        with self.lock:
            if provision and not self.key:
                key = ec.generate_private_key(ec.SECP256R1())
                _commit(self.pem, key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                                     serialization.NoEncryption()))
                self.key = key
            row = self.clients.get(phone)
            data = dict(enabled=bool(row), lastError=row.get("error", "") if row else "",
                        lastAccepted=row.get("accepted") if row else None)
            if provision:
                data["publicKey"] = public_key(self.key)
            return data

    def remove(self, phone):
        with self.lock:
            if self.clients.pop(phone, None):
                self._save()
            self.retry.pop(phone, None)

    def subscribe(self, phone, endpoint):
        destination(endpoint)
        with self.lock:
            if not self.key:
                raise Fault(409, "push_key", "Reopen notification settings.")
            if self.clients.get(phone, {}).get("endpoint") == endpoint:
                return self.info(phone)
            if phone not in self.clients and len(self.clients) >= 4:
                raise Fault(409, "capacity", "Remove an unused pairing first.")
            old = self.clients
            self.clients = {p:r for p,r in old.items() if r["endpoint"] != endpoint}
            self.clients[phone] = dict(endpoint=endpoint, since=stamp())
            try:
                self._save()
            except Exception:
                self.clients = old
                raise
            self.retry.pop(phone, None)
            return self.info(phone)

    def _authorized(self):
        return {p["id"] for p in self.pair.state()["phones"]}

    def _deliver(self, phone, latest, test=False):
        # Serialize claims locally. Never hold a pair, queue or file lock across
        # network activity. 410/404 retire a subscription, other failures back off.
        if phone not in self._authorized():
            self.remove(phone)
            return False
        with self.lock:
            row = self.clients.get(phone)
            if not row or not self.key or (not test and row["since"] >= latest):
                return False
            now = time.monotonic()
            if now < self.retry.get(phone, 0):
                if test:
                    raise Fault(429, "slow", "Please try again shortly.")
                return False
            self.retry[phone] = now + 15
            key, endpoint = self.key, row["endpoint"]
        try:
            status = send_ping(endpoint, key)
        except Exception:
            status = 0
        success = status in (200, 201, 202, 204)
        with self.lock:
            if self.clients.get(phone) is not row:
                return False
            if status in (404, 410):
                self.remove(phone)
                return False
            if success:
                if not test:
                    row["since"] = latest
                    self.retry.pop(phone, None)
                row.update(accepted=stamp(), error="")
            else:
                row["error"] = "network" if not status else "service"
                self.retry[phone] = time.monotonic() + (120 if status != 429 else 600)
            self._save()
        return success

    def test(self, phone):
        if not self.info(phone)["enabled"]:
            raise Fault(409, "push_missing", "Enable system notifications first.")
        return dict(accepted=self._deliver(phone, 0, test=True))

    def poll(self):
        with self.lock:
            clients = list(self.clients)
        if not clients:
            return
        active = self._authorized()
        latest = max((t["finishedAt"] or 0 for t in self.jobs.summaries()
                      if t["status"] in ("done", "failed", "uncertain")), default=0)
        for phone in clients:
            if self.stop.is_set():
                return
            if phone not in active:
                self.remove(phone)
            elif latest:
                self._deliver(phone, latest)

    def _loop(self):
        while not self.stop.wait(3):
            try:
                self.poll()
            except Exception as exc:
                print(json.dumps(dict(event="alerts_error", kind=type(exc).__name__)), flush=True)
