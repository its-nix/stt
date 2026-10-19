"""Run inside the worker image on the private app network. Public FLEURS audio only."""
import hashlib
import io
import json
from pathlib import Path
import urllib.request
import wave

import numpy as np
import pyarrow.parquet as pq
from faster_whisper.audio import decode_audio

rows = next(pq.ParquetFile('/corpus/he_il-test.parquet').iter_batches(batch_size=3)).to_pylist()
audio = np.concatenate([np.concatenate([decode_audio(io.BytesIO(row['audio']['bytes']), sampling_rate=16000), np.zeros(8000,dtype=np.float32)]) for row in rows])
out = io.BytesIO()
with wave.open(out,'wb') as wav:
    wav.setnchannels(1); wav.setsampwidth(2); wav.setframerate(16000)
    wav.writeframes((np.clip(audio,-1,1)*32767).astype('<i2').tobytes())
payload = out.getvalue()
password = next(line.split('=',1)[1].strip() for line in Path('/src/.env').read_text().splitlines() if line.startswith('TEAM_PASSWORD='))
origin = 'http://portal:8097'
cookie = ''
def request(route,data=None,method=None,headers=None):
    raw = json.dumps(data).encode() if isinstance(data,dict) else data
    h = {'Cookie':cookie, **({'Content-Type':'application/json'} if isinstance(data,dict) else {}), **(headers or {})}
    return urllib.request.urlopen(urllib.request.Request(origin+route,data=raw,headers=h,method=method),timeout=30)
login=request('/api/login',{'password':password});cookie=login.headers['Set-Cookie'].split(';',1)[0];login.close()
projects=json.load(request('/api/projects'))['projects'];project=next(p for p in projects if p['name']=='כללי')
recording=json.load(request('/api/uploads',{'projectId':project['id'],'title':'בדיקת מסלול בעברית · דגימת FLEURS ציבורית','filename':'hebrew-pipeline-test.wav','size':len(payload),'fingerprint':hashlib.sha256(payload).hexdigest()}))
uid=recording['id']
for offset in range(0,len(payload),4*1024**2):
    block=payload[offset:offset+4*1024**2]
    request(f'/api/uploads/{uid}/chunk',block,'PUT',{'Content-Type':'application/octet-stream','Upload-Offset':str(offset),'Chunk-Sha256':hashlib.sha256(block).hexdigest()}).close()
request(f'/api/uploads/{uid}/complete',{},'POST').close()
Path('/work/portal-smoke-id.txt').write_text(uid)
print(json.dumps({'recording_id':uid,'seconds':len(audio)/16000,'reference':[r['transcription'] for r in rows]},ensure_ascii=False),flush=True)
