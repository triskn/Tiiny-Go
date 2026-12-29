"""Loopback end-to-end tests. Real Web Agent processes, synthetic model responses only."""
import argparse
import concurrent.futures
import contextlib
import hashlib
import http.client
import http.server
import json
import os
from pathlib import Path
import secrets
import socket
import socketserver
import sqlite3
import ssl
import subprocess
import sys
import tempfile
import threading
import time
from urllib.parse import urlsplit, parse_qs
import uuid

HOST = '127.0.0.1'
CHAT = 'Qwen/Qwen4-35B-A3B'
ASR = 'Qwen/Qwen3-ASR-1.7B'


def check(label, ok):
    if not ok:
        raise AssertionError(label)
    print("PASS", label, flush=True)


def uid():
    return str(uuid.uuid4())


def now():
    return time.time_ns()//1000000


def ports():
    with contextlib.ExitStack() as held:
        pair = [held.enter_context(socket.socket()) for _ in range(2)]
        for s in pair:
            s.bind((HOST,0))
        return [s.getsockname()[1] for s in pair]


class Provider(http.server.ThreadingHTTPServer):
    def server_bind(self):
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address


class Fake(http.server.BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def respond(self, code, data):
        kind = 'text/event-stream' if isinstance(data, bytes) else 'application/json'
        raw = data if isinstance(data,bytes) else json.dumps(data).encode()
        self.send_response(code)
        self.send_header('Content-Type',kind)
        self.send_header('Content-Length',str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        api = self.server
        path = urlsplit(self.path).path
        if self.headers.get('Authorization') != 'Bearer '+api.key:
            api.denials += 1
            return self.respond(401, {'error':'access denied'})
        api.hits.append((path,now()))
        if path=='/pocket/v1/models':
            return self.respond(200, {'data':[{'id':CHAT},{'id':ASR}]})
        data = self.rfile.read(int(self.headers.get('Content-Length',0)))
        if path=='/pocket/v1/asr/recognize' and b'RIFF' in data and parse_qs(urlsplit(self.path).query).get('model')==[ASR]:
            return self.respond(200,dict(is_final=True,metadata={'model_info':{'name':ASR.split('/')[-1]}},
                                         channel={'alternatives':[{'transcript':'Fixture voice'}]}))
        if path=='/pocket/v1/chat/completions' and json.loads(data)['model']==CHAT:
            def event(text,finish=None):
                row=dict(model=CHAT,choices=[dict(index=0,finish_reason=finish,delta=dict(content=text))])
                return b'data: '+json.dumps(row).encode()+b'\n\n'
            return self.respond(200,event('**Hello')+event('** Pocket','stop')+b'data: [DONE]\n\n')
        api.unexpected.append(path)
        return self.respond(403,{})

    do_POST=do_GET


class Lab:
    def __init__(self, app, work, api):
        self.api, self.work, self.app = api, work, app
        self.proc = None
        self.out = work/'console'
        self.http,self.https = ports()
        self.root = f'https://{HOST}:{self.https}'
        self.remote = f'https://pocket.example.ts.net:{self.https}'
        self.dir = work/'tiiny-go-web'
        self.grant = work/'model-grant'
        self.accepted = []
        self.set_key()
        self.env = dict(HOME=str(work),PATH='/usr/bin:/bin:/usr/local/bin',TMPDIR=str(work),
            TIINY_DATA_DIR=str(work), TIINY_PUBLIC_ORIGIN=self.root, TIINY_BIND=HOST,
            TIINY_REMOTE_ORIGIN=self.remote,
            TIINY_BASE_URL=f'http://{HOST}:{api.server_port}/pocket/v1', TIINY_API_KEY_FILE=str(self.grant),
            TIINY_OWNER_GRANT_FILE=str(work/'approval.json'),
            TIINY_HTTP_PORT=str(self.http),TIINY_HTTPS_PORT=str(self.https))

    def set_key(self):
        self.api.key = secrets.token_urlsafe(32)
        self.accepted.append(self.api.key)
        self.grant.write_text(self.api.key)

    def plain(self,path):
        c=http.client.HTTPConnection(HOST,self.http,timeout=2)
        try:
            c.request('GET',path)
            r=c.getresponse()
            return r.status,r.getheader('Location')
        finally:
            c.close()

    def start(self):
        with self.out.open('ab') as log:
            self.proc=subprocess.Popen([sys.executable,'-IB',self.app/'code/service.py'],env=self.env,
                cwd=self.work,stdout=log,stderr=log,stdin=subprocess.DEVNULL)
        for _ in range(200):
            if self.proc.poll() is not None:
                # Only the service's short, sanitized startup message is expected here.
                raise RuntimeError('Service exited during startup: '+self.out.read_text()[-220:])
            try:
                if self.plain('/healthz')[0]==200:
                    break
            except OSError:
                pass
            time.sleep(.04)
        else:
            raise TimeoutError('No health response')
        self.ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        self.ctx.load_verify_locations(cafile=str(self.dir/'https.pem'))
        if hasattr(ssl,'VERIFY_X509_PARTIAL_CHAIN'):
            self.ctx.verify_flags|=ssl.VERIFY_X509_PARTIAL_CHAIN

    def stop(self):
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                rc=self.proc.wait(timeout=12)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait()
                raise
            if rc!=0:
                raise RuntimeError('Service did not stop cleanly')

    def link(self):
        out=subprocess.run([sys.executable,'-IB',self.app/'code/manage.py','link'],env=self.env,
                           cwd=self.work,capture_output=True,check=True,timeout=12)
        href=out.stdout.decode().strip()
        assert href.startswith(self.root+'/manage#owner=') and len(href.split('=')[-1])==43
        return href.partition('#owner=')[2]

    def req(self,path,data=None,cookie='',want=200,**changes):
        headers={'User-Agent':'Fixture iPhone'}
        if cookie:
            headers['Cookie']=cookie
        if data is not None:
            headers.update({'Origin':self.root,'X-Tiiny-Go':'1'})
            if isinstance(data,bytes):
                headers['Content-Type']='application/octet-stream'
            else:
                data=json.dumps(data).encode()
                headers['Content-Type']='application/json'
        headers.update(changes)
        c=http.client.HTTPSConnection(HOST,self.https,context=self.ctx,timeout=8)
        try:
            c.request('GET' if data is None else 'POST',path,data,headers)
            r=c.getresponse()
            raw=r.read()
            if want is not None and r.status!=want:
                raise AssertionError((path.rsplit('/',1)[-1],r.status,want,raw[:105] if r.status>=400 else '-'))
            assert all(x.encode() not in raw for x in self.accepted)
            result=json.loads(raw) if r.getheader('Content-Type','').startswith('application/json') else raw
            return result,r.getheader('Set-Cookie') or '',r.status
        finally:
            c.close()

    def authorize(self, code):
        body,head,_=self.req('/api/authorize',{'code':code})
        assert 'HttpOnly' in head and 'Secure' in head
        return '/owner/'+body['scope']+'/api/',head.split(';')[0]


def run(lab):
    req,api=lab.req,lab.api
    lab.start()
    check('service healthy, HTTP only redirects to configured HTTPS manager',
          lab.plain('/')==(303,lab.root+'/manage') and lab.plain('/api/state')[0]==404)
    check('real phone and manager documents', all(b'v0.1.6-store.1' in req(path)[0] for path in ('/','/manage')))
    req('/api/state',want=401)
    req('/api/state',want=403,Host='mismatch.invalid')
    req('/api/authorize',{'code':api.key},want=401)
    check('unknown host, anonymous and model-only access denied',True)
    first=lab.link()
    req('/api/authorize',{'code':first},want=403,Origin='https://wrong.invalid')
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        results=list(pool.map(lambda _:req('/api/authorize',{'code':first},want=None),range(2)))
    check('exactly one owner exchange wins concurrent redemption',sorted(r[2] for r in results)==[200,401])
    prefix,owner=lab.authorize(lab.link())
    def admin(path,data=None,want=200):
        return req(prefix+path,data,owner,want)[0]
    state=admin('state')
    check('owner sees inference-only models and no unconfigured tunnel',
          state['client']['role']=='owner' and state['device']['ready'] and state['device']['asrReady']
          and not state['modelCare']['management'] and 'instant' not in state)
    denied=req(prefix+'models/prepare',{},owner,None)[2]
    check('management is disabled by default',denied in (403,404,409))
    admin('pair/start',{'remember':True,'route':'lan'})
    pair=admin('state')['pairing']
    check('QR is generated with configured origin and certificate fingerprint',
          pair['url'].startswith(lab.root+'/#pair=') and pair['fingerprint'] and b'<svg' in admin('qr.svg'))
    code=pair['url'].split('#pair=')[1]
    result,head,_=req('/api/pair',{'code':code})
    phone=head.split(';')[0]
    def mobile(path,data=None,want=200):
        return req('/api/'+path,data,phone,want)[0]
    check('remembered, secure phone session',result['ok'] and 'Secure' in head and 'HttpOnly' in head)
    req('/api/pair',{'code':code},want=401)
    req(prefix+'state',cookie=phone,want=401)
    mobile('pair/start',{},403)
    mobile('models/prepare',{},403)
    check('one-use QR and separate manager privileges',True)
    admin('logout',{})
    admin('state',want=401)
    check('manager sign-out leaves phone connected',mobile('state')['client']['role']=='phone')
    sample=b'Example upload, no personal documents.'
    check('text import through isolated document reader',mobile('import/txt',sample)['text']==sample.decode())
    voice=b'\x05\x01'*16000
    check('synthetic PCM routes to configured speech API',mobile('transcribe',voice)['text']=='Fixture voice')
    msg=dict(id=uid(),chatId=uid(),text='Fixture chat',parent='',lang='en',model=CHAT)
    def read_turn():
        return mobile('chats/read',{'chatId':msg['chatId']})['chat']['turns'][-1]
    def send(message):
        mobile('chats/send',message,202)
        for _ in range(70):
            turn=read_turn()
            if turn['status']=='done':
                return turn['result']=='**Hello** Pocket'
            time.sleep(.1)
        return False
    check('chat works with no management endpoints',send(msg))
    stream=mobile('chats/stream',dict(chatId=msg['chatId'],id=msg['id']))
    check('SSE turn retrieval',b'**Hello** Pocket' in stream)
    lab.grant.write_text('revoked-test-grant')
    check('rejected model credential cannot fall back',not mobile('state')['device']['online'] and api.denials>0)
    lab.grant.write_text('')
    check('empty mounted credential fails closed',mobile('state')['device']['accessDenied'])
    lab.set_key()
    check('atomic grant source can be refreshed without a restart',mobile('state')['device']['ready'])
    stamped=now()+4200
    job=dict(id=uid(),text='offline phone test',runAt=stamped,repeat='once')
    check('scheduled work acknowledged',mobile('tasks',job,202)['task']['status']=='scheduled')
    fp=(lab.dir/'fingerprint').read_bytes()
    lab.stop()
    lab.start()
    check('new process serving original TLS identity before task is due',now()<stamped and fp==(lab.dir/'fingerprint').read_bytes())
    while now()<stamped+1300:
        time.sleep(.1)
    with contextlib.closing(sqlite3.connect((lab.dir/'tasks.sqlite3').as_uri()+'?mode=ro',uri=True)) as db:
        row=db.execute('SELECT status,result,finishedAt FROM tasks WHERE id=?',(job['id'],)).fetchone()
    hits=[stamp for path,stamp in api.hits if path.endswith('/chat/completions')]
    check('task committed exactly once before phone returns, no online owner',
          row and row[:2]==('done','**Hello** Pocket') and row[2]>=stamped and len(hits)==2 and hits[0]<stamped<=hits[1])
    check('pairing, history and result survive restart',mobile('state')['tasks'][0]['status']=='done' and read_turn()['id']==msg['id'])
    check('follow-up and speech still work',send(dict(msg,id=uid(),parent=msg['id'],text='Second turn')) and mobile('transcribe',voice)['text']=='Fixture voice')
    req('/api/authorize',{'code':first},want=401)
    approval=secrets.token_urlsafe(32)
    def grant(deadline):
        (lab.work/'approval.json').write_text(json.dumps(dict(origin=lab.root,expires=deadline,sha256=hashlib.sha256(approval.encode()).hexdigest())))
    grant(int(time.time())-1)
    req('/api/authorize',{'code':approval},want=401)
    grant(int(time.time())+100)
    prefix,owner=lab.authorize(approval)
    req('/api/authorize',{'code':approval},want=401)
    check('external single-use handoff contract, expired and replay rejected',True)
    # Exercise the configured virtual host without opening any remote connection.
    authority=urlsplit(lab.remote).netloc
    remote={'Host':authority,'Origin':lab.remote}
    check('simulated Tailscale origin shows phone UI only',b'data-route="remote"' in req('/',**remote)[0])
    req('/manage',want=403,**remote)
    req(prefix+'state',cookie=owner,want=403,**remote)
    req('/api/state',cookie=phone,want=401,**remote)
    admin('pair/start',dict(route='tailscale',remember=False))
    invite=admin('state')['pairing']['url']
    assert invite.startswith(lab.remote+'/#pair=')
    remote_code=invite.split('=')[1]
    req('/api/pair',dict(code=remote_code),want=401)
    _,h,_=req('/api/pair',dict(code=remote_code),**remote)
    temporary=h.split(';')[0]
    req('/api/state',cookie=temporary,want=401)
    item=req('/api/state',cookie=temporary,**remote)[0]
    check('simulated remote pairing and cookies restricted to their route',item['client']['route']=='tailscale')
    check('phone state omits manager invite controls','instant' not in item and 'phones' not in item and not item['pairing'])
    admin('revoke',{'id':admin('state')['phones'][0]['id']})
    mobile('state',want=401)
    lab.stop()
    lab.start()
    req('/api/authorize',{'code':approval},want=401)
    mobile('state',want=401)
    req('/api/state',cookie=temporary,want=401,**remote)
    check('temporary phone session not restored',True)
    check('revocation and grant consumption survive process replacement',True)
    lab.stop()
    check('no model control or unexpected routes requested',not api.unexpected)
    confidential=[*lab.accepted,code,approval,first,phone.split('=',1)[1],owner.split('=',1)[1]]
    files=[lab.out,*lab.dir.iterdir()]
    check('no raw session or provider secrets in logs or persisted app files',
          not any(x.encode() in p.read_bytes() for p in files if p.is_file() for x in confidential))


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--app',type=Path)
    args=parser.parse_args()
    base=(args.app or Path(__file__).resolve().parents[1]).resolve()
    assert __debug__
    with tempfile.TemporaryDirectory(prefix='go-agent-') as temp, Provider((HOST,0),Fake) as api:
        api.denials,api.hits,api.unexpected=0,[],[]
        threading.Thread(target=api.serve_forever,daemon=True).start()
        lab=Lab(base,Path(temp),api)
        try:
            run(lab)
        finally:
            lab.stop()
            api.shutdown()

if __name__=='__main__':
    main()
