"""Private phone ingress through TiinyOS. Never start or configure Tailscale."""
import ipaddress
import os
from pathlib import Path
import socket
import stat
import struct
import sys
import tempfile
import threading
import time
from urllib.parse import urlsplit

NETWORK = ipaddress.IPv4Network("100.64.0.0/10")
DEVICE = "tailscale0"
PORT = 18444
LINK_FILE = Path("/run/tiiny-go-tail/link")


def tail_address(value):
    try:
        return ipaddress.IPv4Address(value) in NETWORK
    except ValueError:
        return False


def system_link():
    """Read only the Linux TUN in this network namespace, without DNS or a daemon API."""
    import fcntl

    if sys.platform != "linux":
        return None
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            req = struct.pack("16s24x", DEVICE.encode())
            index = socket.if_nametoindex(DEVICE)
            flags = struct.unpack_from("H", fcntl.ioctl(sock, 0x8913, req), 16)[0]
            if flags & 0x11 != 0x11:  # IFF_UP and IFF_POINTOPOINT
                return None
            ip = str(ipaddress.IPv4Address(fcntl.ioctl(sock, 0x8915, req)[20:24]))
            mask = fcntl.ioctl(sock, 0x891b, req)[20:24]
            if tail_address(ip) and mask == b"\xff" * 4 and socket.if_nametoindex(DEVICE) == index:
                return ip, index
    except (OSError, ValueError):
        pass
    return None


def mapped_link(expected):
    """Accept only a fresh host observation for the IP bound by the launcher."""
    try:
        fd = os.open(LINK_FILE, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as stream:
            if not stat.S_ISREG(os.fstat(fd).st_mode):
                return None
            data = stream.read(97)
        if len(data) > 96:
            return None
        ip, index, observed = data.decode("ascii").split()
        if ip == expected and int(index) > 0 and -1 <= time.time() - float(observed) <= 6:
            return ip, int(index)
    except (OSError, ValueError):
        pass
    return None


def publish_link(directory):
    """TiinyOS launcher helper. Publish no keys, daemon state or other interfaces."""
    if (not directory.is_absolute() or directory.is_symlink() or not directory.is_dir()
            or directory.stat().st_uid != os.getuid() or directory.stat().st_mode & 0o022):
        raise SystemExit("Provide an absolute, dedicated runtime directory.")
    while True:
        link = system_link()
        if link:
            with tempfile.NamedTemporaryFile(dir=directory, mode="w", delete=False) as f:
                f.write(f"{link[0]} {link[1]} {time.time()}\n")
                os.fchmod(f.fileno(), 0o600)
            os.replace(f.name, directory / "link")
        else:
            (directory / "link").unlink(missing_ok=True)
        time.sleep(2)


class PhoneRoute:
    """The pairing lock serializes changes to the link, listener and invitations."""
    def __init__(self, app, storage, listener):
        self.app, self.storage, self.listener = app, storage, listener
        self.mapped_ip = app.settings.tail_ip
        self.server = self.link = self.fingerprint = None
        self.failed = False

    def current(self):
        return mapped_link(self.mapped_ip) if self.mapped_ip else system_link()

    @property
    def origin(self):
        return f"https://{self.link[0]}:{PORT}" if self.link else None

    def bind(self, sock):
        if not self.mapped_ip:
            option = getattr(socket, "SO_BINDTODEVICE", None)
            if option is None:
                raise OSError("Interface binding is unavailable")
            sock.setsockopt(socket.SOL_SOCKET, option, DEVICE.encode() + b"\0")
        if self.link != self.current():
            raise OSError("Tailscale interface changed")

    def accepts(self, server, host):
        return (self.server is server and self.link is not None and self.link == self.current()
                and host == urlsplit(self.origin).netloc and not self.app.stop.is_set())

    def close(self):
        server, self.server = self.server, None
        self.fingerprint = None
        if server:
            server.shutdown()
            server.server_close()

    def sync(self, pair, *, start=False):
        from transport import identity
        from cryptography.x509 import ExtensionNotFound

        link = self.current()
        if link != self.link:
            self.close()
            self.link, self.failed = link, False
            if pair.pending and pair.pending["route"] == "tailscale":
                pair.pending = None
            # Discard temporary access. A remembered phone stays revocable offline
            # and can only return on the very same HTTPS origin.
            for key, (phone, _) in list(pair.clients.items()):
                if key[0] == "tailscale" and not phone["remember"]:
                    del pair.clients[key]
                    del pair.client_origins[key]
        if not link or self.app.stop.is_set():
            if pair.pending and pair.pending["route"] == "tailscale":
                pair.pending = None
            self.close()
            return
        pending = pair.pending and pair.pending["route"] == "tailscale"
        active = any(k[0] == "tailscale" and pair.client_origins[k] == self.origin for k in pair.clients)
        if not (start or pending or active):
            self.close()
            return
        if self.server:
            return
        try:
            ctx, pin = identity(self.storage, self.app.settings, remote=self.origin)
            bind = self.app.settings.bind if self.mapped_ip else link[0]
            server = self.listener(self.app, PORT, ctx, remote=self, bind=bind)
            try:
                threading.Thread(target=server.serve_forever, args=(0.1,), daemon=True).start()
            except RuntimeError:
                server.server_close()
                raise
            self.server, self.fingerprint, self.failed = server, pin, False
        except (OSError, ValueError, ExtensionNotFound, RuntimeError):
            self.failed = True

    def state(self):
        return dict(supported=True, configured=bool(self.link), listening=bool(self.server),
                    mapped=bool(self.mapped_ip), failed=self.failed, verified=False,
                    url=self.origin, fingerprint=self.fingerprint)


if __name__ == "__main__":
    # Optional deployment input on the TiinyOS host, never in the browser.
    if len(sys.argv) == 3 and sys.argv[1] == "--watch":
        publish_link(Path(sys.argv[2]))
    if sys.argv[1:] != ["--ip"]:
        raise SystemExit("Choose --ip or --watch DIRECTORY.")
    link = system_link()
    if not link:
        raise SystemExit("No active TiinyOS Tailscale interface.")
    print(link[0])
