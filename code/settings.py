"""Origin and listener configuration shared by the service and the local operator."""
import ipaddress
import os
import re
import sys
from urllib.parse import urlsplit
from tailscale_route import PORT, tail_address


def canonical_origin(value):
    if not isinstance(value, str) or len(value) > 300 or not re.fullmatch(r"https://[A-Za-z0-9.\-:\[\]]+/?", value):
        raise ValueError("An absolute HTTPS origin is required.")
    parts = urlsplit(value)
    host = parts.hostname or ""
    if not host or parts.netloc.endswith(":") or parts.port == 0 or len(host) > 253:
        raise ValueError("Invalid host or port.")
    try:
        addr = ipaddress.ip_address(host)
    except ValueError:
        if re.fullmatch("[.0-9]+", host) or not all(
                re.fullmatch("[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", x) for x in host.split(".")):
            raise ValueError("Invalid DNS name.") from None
    else:
        if addr.is_unspecified or addr.is_multicast:
            raise ValueError("Invalid public address.")
        host = f"[{addr}]" if addr.version == 6 else str(addr)
    suffix = f":{parts.port}" if parts.port not in (None, 443) else ""
    return "https://" + host + suffix


class Settings:
    def __init__(self):
        self.bind = os.getenv("TIINY_BIND", "0.0.0.0")
        if self.bind not in ("127.0.0.1", "0.0.0.0"):
            raise ValueError("Choose a loopback or all-interfaces listener.")
        self.http = int(os.getenv("TIINY_HTTP_PORT", "8080"))
        self.https = int(os.getenv("TIINY_HTTPS_PORT", "8443"))
        if self.http == self.https or not all(0 < p < 65536 for p in (self.http, self.https)):
            raise ValueError("Choose two distinct TCP ports.")
        self.origins = {"lan": canonical_origin(os.environ.get("TIINY_PUBLIC_ORIGIN"))}
        if os.getenv("TIINY_REMOTE_ORIGIN"):
            remote = canonical_origin(os.environ["TIINY_REMOTE_ORIGIN"])
            host = urlsplit(remote).hostname
            try:
                permitted = ipaddress.ip_address(host) in ipaddress.ip_network("100.64.0.0/10")
            except ValueError:
                permitted = host.endswith(".ts.net")
            if not permitted or remote == self.origins["lan"]:
                raise ValueError("Use a separate Tailscale HTTPS address for the remote route.")
            self.origins["tailscale"] = remote
        self.routes = {urlsplit(v).netloc: k for k, v in self.origins.items()}
        # Keep pre-provisioned HTTPS routes and the Mac Live host independent.
        self.tail_ip = os.getenv("TIINY_TAILSCALE_IP") or None
        mode = os.getenv("TIINY_TAILSCALE", "auto")
        if mode not in ("auto", "off"):
            raise ValueError("Choose auto or off for Tailscale discovery.")
        self.tail_enabled = ("tailscale" not in self.origins and sys.platform == "linux"
                             and self.bind != "127.0.0.1" and mode == "auto")
        if self.tail_ip and (not self.tail_enabled or not tail_address(self.tail_ip)):
            raise ValueError("Supply only the Pocket Tailscale IPv4 address for mapped mode.")
        if self.tail_enabled and (PORT in (self.http, self.https)
                                  or tail_address(urlsplit(self.origins["lan"]).hostname)):
            raise ValueError("Use a separate LAN endpoint and reserve the Tailscale port.")
