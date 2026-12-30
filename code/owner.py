"""Single-use launch grants, path-scoped manager sessions and explicit sign-out."""
from collections import deque
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import stat
import threading
import time

from jobs import Fault
from storage import _read, _commit, exclusive

GRANT_TIME = 300
SESSION_TIME = 43200
NAME = "__Secure-tiiny_go_owner"
FORMAT = re.compile(r"[A-Za-z0-9_-]{43}")
ROUTE = re.compile(r"^/owner/([A-Za-z0-9_-]{32})(/api/[^?#]*)$")


def digest(text):
    return hashlib.sha256(text.encode("ascii")).hexdigest()


def denied():
    return Fault(401, "owner_login", "Open a fresh manager link from your operator.")


def issue(storage, origin):
    """Local operator action. Only the digest is written to the private volume."""
    value = secrets.token_urlsafe(32)
    record = dict(sha256=digest(value), origin=origin, expires=int(time.time()) + GRANT_TIME)
    with exclusive(storage / "launch.lock"):
        _commit(storage / "launch.json", json.dumps(record).encode())
    return origin + "/manage#owner=" + value


def _mounted(path):
    # An optional read-only hand-off from a trusted deployment controller.
    # The controller must authorize the owner before delivering the matching link.
    if not Path(path).is_absolute():
        raise ValueError("Use an absolute grant path.")
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as f:
        if not stat.S_ISREG(os.fstat(f.fileno()).st_mode):
            raise ValueError("Invalid grant file.")
        return f.read(1025)


def consume(storage, origin, code):
    given = digest(code)
    with exclusive(storage / "launch.lock"):
        now = time.time()
        try:
            used = json.loads(_read(storage / "spent.json"))
        except FileNotFoundError:
            used = {}
        if not isinstance(used, dict):
            return False
        used = {k: v for k, v in used.items() if v > now}
        if given in used or len(used) >= 96:
            return False
        for mounted in (False, True):
            path = os.getenv("TIINY_OWNER_GRANT_FILE") if mounted else storage / "launch.json"
            if not path:
                continue
            try:
                raw = _mounted(path) if mounted else _read(path)
                record = json.loads(raw)
                if (len(raw) > 1024 or not isinstance(record, dict)
                    or record.get("origin") != origin or type(record.get("expires")) is not int
                    or not now < record["expires"] <= now + GRANT_TIME
                    or not hmac.compare_digest(given, record.get("sha256", ""))):
                    continue
            except (ValueError, TypeError, OSError):
                continue
            used[given] = record["expires"]
            _commit(storage / "spent.json", json.dumps(used).encode())
            if not mounted:
                _commit(path, None)
            return True
    return False


def cookie(scope, raw, ttl=SESSION_TIME):
    return (f"{NAME}={raw}; Path=/owner/{scope}/api/; HttpOnly; Secure; "
            f"SameSite=Strict; Max-Age={ttl}")


class Owners:
    def __init__(self, storage, origin):
        self.lock = threading.RLock()
        self.storage = storage
        self.origin = origin
        self.sessions = {}
        self.attempts = deque()

    def _expire(self):
        now = time.monotonic()
        while self.attempts and self.attempts[0] < now - 60:
            self.attempts.popleft()
        for key in list(self.sessions):
            if now >= self.sessions[key]["end"]:
                del self.sessions[key]

    def exchange(self, code):
        with self.lock:
            self._expire()
            if len(self.attempts) >= 36:
                raise Fault(429, "slow", "Wait a minute and try again.")
            if not isinstance(code, str) or not FORMAT.fullmatch(code) or not consume(self.storage, self.origin, code):
                self.attempts.append(time.monotonic())
                raise denied()
            if len(self.sessions) >= 12:
                del self.sessions[next(iter(self.sessions))]
            key, raw = secrets.token_urlsafe(24), secrets.token_urlsafe(32)
            self.sessions[key] = {"token": digest(raw), "end": time.monotonic() + SESSION_TIME}
            return key, cookie(key, raw)

    def require(self, path, header):
        match = ROUTE.fullmatch(path)
        if not match:
            raise denied()
        key, route = match.groups()
        values = [item.strip().partition("=")[2] for item in header.split(";")
                  if item.strip().partition("=")[0] == NAME]
        if len(values) != 1 or not FORMAT.fullmatch(values[0]):
            raise denied()
        with self.lock:
            self._expire()
            if key not in self.sessions or not hmac.compare_digest(digest(values[0]), self.sessions[key]["token"]):
                raise denied()
        return route

    def logout(self, path, header):
        with self.lock:
            self.require(path, header)
            key = ROUTE.fullmatch(path)[1]
            del self.sessions[key]
            return cookie(key, "", 0)
