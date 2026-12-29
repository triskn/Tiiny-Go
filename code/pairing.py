"""One-use phone invites bound to a trusted route and its HTTPS origin."""
from collections import deque
import hashlib
import hmac
import json
import re
import secrets
import threading
import time
import uuid

from broker import stamp
from jobs import Fault
from storage import _read, _commit
from tailscale_route import PORT, tail_address

COOKIE_NAME = "__Host-tiiny_go_web_phone"
PAIR_TTL = 300
AUTH_TTL = 86400
REMEMBER_TTL = 30 * AUTH_TTL
CODE = re.compile(r"[A-Za-z0-9_-]{43}")


def cookie_header(token, ttl=AUTH_TTL):
    return f"{COOKIE_NAME}={token}; Max-Age={ttl}; Path=/; Secure; HttpOnly; SameSite=Strict"


def cookie_digest(header, route):
    values = [p.strip().partition("=")[2] for p in header.split(";")
              if p.strip().partition("=")[0] == COOKIE_NAME]
    if len(values) != 1 or not CODE.fullmatch(values[0]):
        return None
    return route, hashlib.sha256(values[0].encode("ascii")).hexdigest()


def label(ua):
    for name in ("iPhone", "iPad", "Android"):
        if name in ua:
            return name
    return "Mobile browser"


class PhoneAccess:
    def __init__(self, origins, storage, fingerprint, remote=None):
        self.lock = threading.RLock()
        self.origins = origins
        self.remote = remote
        self.client_origins = {}
        self.path = storage / "phones.json"
        self.fingerprint = fingerprint
        self.pending = None
        self.clients = {}
        self.bad = deque()
        self._restore()

    def _restore(self):
        try:
            saved = json.loads(_read(self.path))
        except FileNotFoundError:
            return
        now = stamp()
        if saved.get("schema") != 1 or len(saved["entries"]) > 4:
            raise ValueError("Unknown phone database.")
        for row in saved["entries"]:
            phone = row["client"]
            route = phone["route"]
            if (not re.fullmatch("[0-9a-f]{64}", row["digest"])
                    or str(uuid.UUID(phone["id"])) != phone["id"]
                    or phone["remember"] is not True
                    or not 0 < phone["expiresAt"] - phone["createdAt"] <= REMEMBER_TTL * 1000):
                raise ValueError("Invalid phone record.")
            origin = row["origin"]
            valid = route in self.origins and origin == self.origins[route]
            if route == "tailscale" and self.remote:
                match = re.fullmatch(rf"https://([0-9.]+):{PORT}", origin)
                valid = match and tail_address(match[1])
            if (valid
                    and phone["createdAt"] <= now + 60000 and phone["expiresAt"] > now):
                key = route, row["digest"]
                self.clients[key] = (phone, time.monotonic() + (phone["expiresAt"] - now)/1000)
                self.client_origins[key] = origin

    def _origin(self, route):
        if route == "tailscale" and self.remote:
            return self.remote.origin if self.remote.server else None
        return self.origins.get(route)

    def _replace(self, clients):
        origins = {key: self.client_origins.get(key) or self._origin(key[0]) for key in clients}
        rows = [{"digest": key[1], "origin": origins[key], "client": phone}
                for key, (phone, _) in clients.items() if phone["remember"]]
        _commit(self.path, json.dumps({"schema": 1, "entries": rows}).encode())
        self.clients = clients
        self.client_origins = origins

    def _expire(self):
        now, ms = time.monotonic(), stamp()
        if self.pending and (now >= self.pending["until"] or ms >= self.pending["expiresAt"]):
            self.pending = None
        while self.bad and now - self.bad[0] >= 60:
            self.bad.popleft()
        expired = [key for key, (phone, until) in self.clients.items()
                   if now >= until or ms >= phone["expiresAt"] or ms < phone["createdAt"]-60000]
        if expired:
            self._replace({k:v for k,v in self.clients.items() if k not in expired})

    def start(self, remember, route):
        with self.lock:
            self._expire()
            if not isinstance(route, str) or route not in ("lan", "tailscale"):
                raise Fault(400, "tail_unavailable", "Check your remote address.")
            if len(self.clients) >= 4:
                raise Fault(409, "capacity", "Remove an old phone before adding another.")
            if route == "tailscale" and self.remote:
                self.remote.sync(self, start=True)
            if not self._origin(route):
                raise Fault(503, "tail_unavailable", "Check Tailscale in TiinyOS.")
            self.pending = dict(code=secrets.token_urlsafe(32), route=route, remember=remember,
                                expiresAt=stamp()+PAIR_TTL*1000, until=time.monotonic()+PAIR_TTL)
            self.bad.clear()

    def stop(self):
        with self.lock:
            self.pending = None

    def maintain(self):
        if self.remote:
            with self.lock:
                self._expire()
                self.remote.sync(self)

    def state(self):
        with self.lock:
            self._expire()
            item = self.pending
            pair = None
            if item:
                dynamic = item["route"] == "tailscale" and self.remote
                pair = dict(route=item["route"], remember=item["remember"], expiresAt=item["expiresAt"],
                            url=self._origin(item["route"])+"/#pair="+item["code"], qr="/api/qr.svg",
                            fingerprint=self.remote.fingerprint if dynamic else self.fingerprint)
            tail = self.origins.get("tailscale")
            return dict(phones=[dict(phone) for phone, _ in self.clients.values()],
                        pairing=pair, fingerprint=self.fingerprint,
                        tailscale=self.remote.state() if self.remote else dict(
                            configured=bool(tail), verified=False, url=tail, fingerprint=self.fingerprint))

    def login(self, code, ua, route, previous):
        with self.lock:
            self._expire()
            item = self.pending
            if len(self.bad) >= 30:
                raise Fault(429, "slow", "Wait a minute before trying again.")
            if (not item or route != item["route"] or not self._origin(route) or not isinstance(code,str)
                    or not CODE.fullmatch(code) or not hmac.compare_digest(item["code"],code)):
                if item:
                    self.bad.append(time.monotonic())
                raise Fault(401, "invalid", "Get a new invitation in Device & pairing.")
            ttl = REMEMBER_TTL if item["remember"] else AUTH_TTL
            created = stamp()
            phone = dict(id=str(uuid.uuid4()), name=label(ua), createdAt=created, route=route,
                         expiresAt=created+ttl*1000, remember=item["remember"])
            current = self.clients.copy()
            current.pop(previous, None)
            raw = secrets.token_urlsafe(32)
            current[(route,hashlib.sha256(raw.encode()).hexdigest())] = (phone, time.monotonic()+ttl)
            self._replace(current)
            self.pending = None
            return cookie_header(raw, ttl)

    def require(self, key):
        with self.lock:
            self._expire()
            if key not in self.clients or self.client_origins[key] != self._origin(key[0]):
                raise Fault(401, "pair", "Pair with this Pocket first.")
            return dict(self.clients[key][0])

    def revoke(self, identifier):
        with self.lock:
            kept = {key:v for key,v in self.clients.items() if v[0]["id"] != identifier}
            if len(kept) == len(self.clients):
                raise Fault(404, "gone", "This phone has already been unpaired.")
            self._replace(kept)
