"""TLS identity for the Web Agent. No discovery, model key or machine login required."""
import datetime as dt
import ipaddress
import os
import ssl
from pathlib import Path
from urllib.parse import urlsplit

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

from storage import _read, _commit

UTC = dt.timezone.utc


def _name(host):
    try:
        return x509.IPAddress(ipaddress.ip_address(host))
    except ValueError:
        return x509.DNSName(host)


def _new_identity(names):
    key = ec.generate_private_key(ec.SECP256R1())
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Tiiny Go")])
    now = dt.datetime.now(UTC)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(subject)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - dt.timedelta(minutes=5))
        .not_valid_after(now + dt.timedelta(days=365))
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .add_extension(x509.SubjectAlternativeName(names), critical=False)
        .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
        .sign(key, hashes.SHA256())
    )
    return cert.public_bytes(serialization.Encoding.PEM) + key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    )


def _time(cert, field):
    updated = getattr(cert, field + "_utc", None)
    return updated if updated else getattr(cert, field).replace(tzinfo=UTC)


def identity(storage, settings, *, remote=None):
    prefix = "TIINY_TAILSCALE_TLS" if remote else "TIINY_TLS"
    certpath = os.getenv(prefix + "_CERT_FILE")
    keypath = os.getenv(prefix + "_KEY_FILE")
    if bool(certpath) != bool(keypath):
        raise ValueError("Supply both certificate and private key.")
    origins = [remote] if remote else settings.origins.values()
    names = list(dict.fromkeys(_name(urlsplit(v).hostname) for v in origins))
    now = dt.datetime.now(UTC)
    if certpath:
        data = Path(certpath).read_bytes()
    else:
        path = storage / ("https-tail.pem" if remote else "https.pem")
        try:
            data = _read(path)
            cert = x509.load_pem_x509_certificate(data)
            current = cert.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
            replace = set(current) != set(names) or _time(cert, "not_valid_after") < now + dt.timedelta(days=30)
        except FileNotFoundError:
            replace = True
        if replace:
            data = _new_identity(names)
            _commit(path, data)
        certpath = path
        keypath = None
    cert = x509.load_pem_x509_certificate(data)
    ext = cert.extensions.get_extension_for_class(x509.SubjectAlternativeName)
    if not set(names).issubset(set(ext.value)) or not _time(cert,"not_valid_before") <= now < _time(cert,"not_valid_after"):
        raise ValueError("Check the certificate dates and subject alternative names.")
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.set_alpn_protocols(["http/1.1"])
    ctx.load_cert_chain(certpath, keypath)
    return ctx, cert.fingerprint(hashes.SHA256()).hex(":").upper()
