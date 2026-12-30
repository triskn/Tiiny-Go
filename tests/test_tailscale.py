"""Synthetic TiinyOS interfaces and loopback TLS only. No daemon or real profiles."""
import http.client
import ipaddress
import json
import os
from pathlib import Path
import socket
import ssl
import struct
import sys
import tempfile
import threading
import time
from email.message import Message
from types import SimpleNamespace
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "code"), str(ROOT / "vendor")]
from jobs import Fault
from pairing import PhoneAccess, cookie_digest
from service import Handler, Listener
from settings import Settings
from tailscale_route import PORT, PhoneRoute, system_link, publish_link
from transport import identity

IP = "100.95.10.20"
LAN = "https://192.0.2.1:18443"
ENV = {"TIINY_PUBLIC_ORIGIN": LAN}


class Discovery(unittest.TestCase):
    def test_interface_needs_up_point_to_point_tail_ip_and_host_mask(self):
        def read(ip=IP, flags=17, mask=32, last=7):
            data = {0x8913: struct.pack("16xH",flags),
                    0x8915: bytes(20)+ipaddress.IPv4Address(ip).packed,
                    0x891b: bytes(20)+ipaddress.IPv4Network(f"0.0.0.0/{mask}").netmask.packed}
            with patch("sys.platform","linux"), patch("socket.socket"), \
                    patch("socket.if_nametoindex",side_effect=[7,last]), \
                    patch("fcntl.ioctl",side_effect=lambda s, i, r: data[i]):
                return system_link()
        self.assertEqual(read(),(IP,7))
        for params in [dict(ip="192.0.2.9"),dict(flags=1),dict(mask=24),dict(last=9)]:
            self.assertIsNone(read(**params))

    def test_live_loopback_disabled_and_existing_proxy(self):
        with patch.dict(os.environ,ENV,clear=True), patch("sys.platform","darwin"):
            self.assertFalse(Settings().tail_enabled)
        with patch.dict(os.environ,ENV,clear=True), patch("sys.platform","linux"):
            for config in [dict(TIINY_BIND="127.0.0.1"),dict(TIINY_TAILSCALE="off"),
                           dict(TIINY_REMOTE_ORIGIN="https://pocket.example.ts.net")]:
                with patch.dict(os.environ,config):
                    self.assertFalse(Settings().tail_enabled)
            for ip in ["0.0.0.0","192.0.2.9","100.128.0.1","example.ts.net","100.64.1.2:55"]:
                with patch.dict(os.environ,TIINY_TAILSCALE_IP=ip), self.assertRaises(ValueError):
                    Settings()
            with patch.dict(os.environ,TIINY_TAILSCALE_IP=IP):
                settings = Settings()
                self.assertTrue(settings.tail_enabled)
                self.assertEqual(settings.tail_ip,IP)
                self.assertEqual(settings.routes,{"192.0.2.1:18443":"lan"})

    def test_remote_listener_rejects_lan_and_lan_rejects_tail(self):
        app = SimpleNamespace(settings=SimpleNamespace(tail_enabled=True))
        local = SimpleNamespace(remote=None,app=app)
        remote = SimpleNamespace(remote=object(),app=app)
        for src, dst, lan_ok, tail_ok in [
                ("192.0.2.3","192.0.2.1",True,False),(IP,"192.0.2.1",False,True),
                ("192.0.2.3",IP,False,False)]:
            req = SimpleNamespace(getsockname=lambda:(dst,443))
            self.assertEqual(Listener.verify_request(local,req,(src,1)),lan_ok)
            self.assertEqual(Listener.verify_request(remote,req,(src,1)),tail_ok)

    def test_managed_origin_denies_manager_on_remote_source_even_with_lan_host(self):
        with patch.dict(os.environ,dict(ENV,TIINY_REMOTE_ORIGIN="https://pocket.example.ts.net"),clear=True):
            server = SimpleNamespace(remote=None,app=SimpleNamespace(settings=Settings()))
        headers = Message()
        headers["Host"] = "192.0.2.1:18443"
        request = SimpleNamespace(headers=headers,server=server,client_address=(IP,1234),command="GET")
        for path in ["/manage","/api/authorize","/owner/anything/api/state"]:
            request.path = path
            with self.assertRaises(Fault) as result:
                Handler.origin(request)
            self.assertEqual(result.exception.code,"owner")


class Loopback(Listener):
    """Use a random loopback port and simulate only the OS ingress and peer."""
    def __init__(self,app,port,ctx,*,remote,bind):
        assert port == PORT
        assert bind == (app.settings.bind if remote.mapped_ip else remote.link[0])
        with patch.object(remote,"bind"):
            super().__init__(app,0,ctx,remote=remote,bind="127.0.0.1")

    def verify_request(self,request,address):
        return address[0] == "127.0.0.1" and super().verify_request(request,("100.90.0.1",1))


class RemotePhones(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.data = Path(temp.name)
        self.enter_patch(patch.dict(os.environ,ENV,clear=True))
        with patch("sys.platform","linux"):
            settings = Settings()
        self.app = SimpleNamespace(settings=settings,stop=threading.Event(),jobs=SimpleNamespace(closing=False))
        self.link = self.enter_patch(patch("tailscale_route.system_link",return_value=(IP,7)))
        _, self.pin = identity(self.data,settings)
        self.restart()

    def enter_patch(self, obj):
        self.addCleanup(obj.stop)
        return obj.start()

    def restart(self):
        if hasattr(self,"route"):
            self.route.close()
        self.route = PhoneRoute(self.app,self.data,Loopback)
        self.addCleanup(self.route.close)
        self.pair = self.app.pair = PhoneAccess(self.app.settings.origins,self.data,self.pin,self.route)
        self.pair.maintain()

    def request(self,path,body=None,host=None,expected=200):
        # Validate the generated certificate against the synthetic Tailscale address.
        context = ssl.create_default_context(cafile=str(self.data/"https-tail.pem"))
        if hasattr(ssl,"VERIFY_X509_PARTIAL_CHAIN"):
            context.verify_flags |= ssl.VERIFY_X509_PARTIAL_CHAIN
        authority = host or f"{IP}:{PORT}"
        headers = {"Host":authority,"Origin":"https://"+authority,"X-Tiiny-Go":"1","Content-Type":"application/json"}
        with socket.create_connection(self.route.server.server_address,timeout=3) as raw:
            conn = http.client.HTTPConnection("127.0.0.1")
            conn.sock = context.wrap_socket(raw,server_hostname=IP)
            try:
                conn.request("POST" if body else "GET",path,json.dumps(body) if body else None,headers)
                resp = conn.getresponse()
                self.assertEqual(resp.status,expected)
                return resp.read(),resp.getheader("Set-Cookie")
            finally:
                conn.close()

    def pair_phone(self,route="tailscale",remember=True):
        self.pair.start(remember,route)
        code = self.pair.pending["code"]
        cookie = self.pair.login(code,"iPhone",route,None)
        return cookie_digest(cookie.split(";")[0],route)

    def test_private_https_qr_and_manager_separation(self):
        self.assertIsNone(self.route.server)
        self.pair.start(True,"tailscale")
        row = self.pair.state()["pairing"]
        self.assertTrue(row["url"].startswith(f"https://{IP}:{PORT}/#pair="))
        self.assertNotEqual(row["fingerprint"],self.pin)
        self.assertEqual(identity(self.data,self.app.settings)[1],self.pin)
        self.assertIn(b'data-route="remote"',self.request("/")[0])
        for path in ["/manage","/owner/anything/api/state","/api/authorize"]:
            self.request(path,expected=403)
        self.request("/manage",host="192.0.2.1:18443",expected=403)
        self.request("/",host="192.0.2.1:18443",expected=403)
        payload = {"code":self.pair.pending["code"]}
        with self.assertRaises(Fault):
            self.pair.login(payload["code"],"iPhone","lan",None)
        cookie = self.request("/api/pair",payload)[1].split(";")[0]
        self.request("/api/pair",payload,expected=401)
        self.assertTrue(self.pair.require(cookie_digest(cookie,"tailscale"))["remember"])
        with self.assertRaises(Fault):
            self.pair.require(cookie_digest(cookie,"lan"))
        self.link.return_value = None
        self.request("/",expected=403)
        self.pair.maintain()
        self.assertIsNone(self.route.server)

    def test_offline_restore_renumber_revoke_and_isolation(self):
        lan = self.pair_phone("lan")
        tail = self.pair_phone()
        self.link.return_value = None
        self.restart()
        self.assertEqual(len(self.pair.state()["phones"]),2)
        self.assertFalse(self.pair.state()["tailscale"]["configured"])
        self.assertIsNone(self.route.server)
        with self.assertRaises(Fault):
            self.pair.require(tail)
        self.pair.require(lan)
        self.link.return_value = ("100.90.20.21",8)
        self.pair.maintain()
        with self.assertRaises(Fault):
            self.pair.require(tail)
        self.assertIsNone(self.route.server)
        self.link.return_value = (IP,9)
        self.pair.maintain()
        self.assertIsNotNone(self.route.server)
        identifier = self.pair.require(tail)["id"]
        self.link.return_value = None
        self.pair.maintain()
        self.pair.revoke(identifier)
        self.link.return_value = (IP,10)
        self.restart()
        self.assertIsNone(self.route.server)
        self.assertEqual(len(self.pair.state()["phones"]),1)
        self.pair.require(lan)

    def test_late_network_temporary_access_link_change_and_idle_close(self):
        self.link.return_value = None
        self.pair.maintain()
        with self.assertRaises(Fault):
            self.pair.start(True,"tailscale")
        self.assertIsNone(self.pair.pending)
        self.link.return_value = (IP,11)
        self.pair.maintain()
        self.assertTrue(self.pair.state()["tailscale"]["configured"])
        self.assertIsNone(self.route.server)
        self.pair.start(False,"tailscale")
        self.pair.stop()
        self.pair.maintain()
        self.assertIsNone(self.route.server)
        key = self.pair_phone(remember=False)
        self.pair.start(False,"tailscale")
        self.link.return_value = (IP,12)
        self.pair.maintain()
        self.assertIsNone(self.route.server)
        self.assertIsNone(self.pair.pending)
        with self.assertRaises(Fault):
            self.pair.require(key)

    def test_mapped_address_without_local_tun_and_failed_bind(self):
        self.app.settings.tail_ip = IP
        status = self.data/"link"
        self.enter_patch(patch("tailscale_route.LINK_FILE",status))
        with patch("time.sleep",side_effect=InterruptedError), self.assertRaises(InterruptedError):
            publish_link(self.data)
        self.link.side_effect = AssertionError("must not read host interface")
        self.restart()
        self.assertTrue(self.pair.state()["tailscale"]["mapped"])
        with patch.object(self.route,"listener",side_effect=OSError), self.assertRaises(Fault):
            self.pair.start(False,"tailscale")
        self.assertTrue(self.pair.state()["tailscale"]["failed"])
        self.assertIsNone(self.pair.pending)
        self.pair_phone("lan")
        self.pair_phone()
        self.assertFalse(self.pair.state()["tailscale"]["failed"])
        self.assertFalse(self.pair.state()["tailscale"]["verified"])
        self.pair.start(False,"tailscale")
        status.write_text(f"{IP} 7 {time.time()-10}")
        self.pair.maintain()
        self.assertIsNone(self.pair.pending)
        self.assertIsNone(self.route.server)
        for value in ["", "x"*200, f"100.65.1.8 7 {time.time()}", f"{IP} 8 {time.time()+100}"]:
            status.write_text(value)
            self.pair.maintain()
            self.assertIsNone(self.route.server)
        status.write_text(f"{IP} 8 {time.time()}")
        self.pair.maintain()
        self.assertIsNotNone(self.route.server)
        status.unlink()
        self.pair.maintain()
        self.assertIsNone(self.route.server)

    def test_separate_tls_identity_with_supplied_lan_certificate(self):
        pem = str(self.data/"https.pem")
        with patch.dict(os.environ,TIINY_TLS_CERT_FILE=pem,TIINY_TLS_KEY_FILE=pem):
            self.assertEqual(identity(self.data,self.app.settings)[1],self.pin)
            self.pair.start(True,"tailscale")
            self.assertNotEqual(self.pair.state()["pairing"]["fingerprint"],self.pin)
            self.request("/")
            self.assertEqual(identity(self.data,self.app.settings)[1],self.pin)
