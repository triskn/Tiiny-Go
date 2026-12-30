"""Drive actual manager and phone pages against the isolated Web Agent."""
import base64
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading

from cryptography import x509
from cryptography.hazmat.primitives import serialization

sys.path.insert(0, str(Path(__file__).resolve().parent))
from integration import Fake, Provider, HOST
from store_check import StoreLab

base = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='tiiny-web-ui-') as tmp, Provider((HOST,0),Fake) as api:
    api.hits,api.unexpected,api.denials=[],[],0
    threading.Thread(target=api.serve_forever,daemon=True).start()
    lab = StoreLab(base, Path(tmp), api)
    try:
        env = {k:v for k,v in os.environ.items() if k in ('NODE_PATH','PATH','CHROME_PATH')}
        env.update(HOME=tmp, TMPDIR=tmp)
        def setup(title):
            subprocess.run(['node',base/'tests/setup.cjs',f'http://{HOST}:{lab.http}',title],
                           env=env,check=True,timeout=35)
        key = lab.env.pop("TIINY_API_KEY")
        lab.start()
        setup("Model access required")
        lab.stop()
        lab.env["TIINY_API_KEY"] = key
        lab.start()
        setup("Waiting for owner approval")
        code = lab.launch(lab.root)
        cert = x509.load_pem_x509_certificate((lab.dir/'https.pem').read_bytes())
        pk = cert.public_key().public_bytes(serialization.Encoding.DER,serialization.PublicFormat.SubjectPublicKeyInfo)
        data = json.dumps(dict(endpoint=lab.root, code=code,
                               pin=base64.b64encode(hashlib.sha256(pk).digest()).decode()))
        subprocess.run(['node',base/'tests/browser.cjs'],input=data,text=True,env=env,check=True,timeout=80)
        assert not api.unexpected and not api.denials
        assert [p for p,_ in api.hits].count('/pocket/v1/asr/recognize')==2
        assert [p for p,_ in api.hits].count('/pocket/v1/chat/completions')==1
    finally:
        lab.stop()
        api.shutdown()
