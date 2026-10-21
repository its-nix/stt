"""Stateless Gemini JSON transport. Credentials and provider bodies never enter logs."""
import json
import logging
import os
import re
import time
import urllib.error
import urllib.request

LOG = logging.getLogger('nix.gemini')


def generate_json(system, data, schema, model):
    key = os.getenv('GEMINI_API_KEY', '').strip()
    if not key:
        raise RuntimeError('Gemini API key is not configured')
    if not re.fullmatch(r'gemini-[a-zA-Z0-9.\-]+', model):
        raise ValueError('Invalid Gemini model name')
    body = {'systemInstruction':{'parts':[{'text':system}]},
            'contents':[{'role':'user','parts':[{'text':json.dumps(data,ensure_ascii=False)}]}],
            'generationConfig':{'responseFormat':{'text':{'mimeType':'APPLICATION_JSON','schema':schema}},
                                'maxOutputTokens':8192, 'thinkingConfig':{'thinkingLevel':'low'}}}
    request = urllib.request.Request(
        'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent',
        data=json.dumps(body).encode(),
        headers={'Content-Type':'application/json','x-goog-api-key':key})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request,timeout=int(os.getenv('GEMINI_TIMEOUT','600'))) as response:
                envelope = json.load(response)
            break
        except urllib.error.HTTPError as error:
            status = error.code
            if status in (429,500,502,503,504) and attempt < 2:
                try: delay = min(60,max(1,int(error.headers.get('Retry-After',2**(attempt+1)))))
                except (ValueError,TypeError): delay = 2**(attempt+1)
                error.close()
                LOG.warning('Gemini temporarily unavailable (HTTP %s); retrying',status)
                time.sleep(delay)
                continue
            error.close()
            raise RuntimeError(f'Gemini request failed (HTTP {status})') from None
        except (urllib.error.URLError,TimeoutError):
            if attempt == 2: raise RuntimeError('Gemini connection unavailable') from None
            LOG.warning('Gemini connection interrupted; retrying')
            time.sleep(2**(attempt+1))
    candidates = envelope.get('candidates',[])
    if not candidates or candidates[0].get('finishReason') != 'STOP':
        raise ValueError('Gemini did not return a complete answer')
    parts = candidates[0].get('content',{}).get('parts',[])
    content = ''.join(part.get('text','') for part in parts if not part.get('thought'))
    value = json.loads(content)
    if not isinstance(value,dict):
        raise ValueError('Gemini response must be an object')
    return value
