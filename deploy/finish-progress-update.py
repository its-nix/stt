"""One-time graceful cutover: finish the current recording before replacing worker."""
import datetime
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import uuid

root = Path('/opt/nix-stt-upload/app')
ids = [str(uuid.UUID(value)) for value in sys.argv[1:]]
compose = ['docker', 'compose', '-f', 'compose.yaml', '-f', 'compose.processing.yaml', '-f', 'compose.public.yaml']
print('Waiting for the current recording to finish; no forced restart.', flush=True)
# The worker's SIGTERM handler sets stopped=True and lets process() finish.
# This explicit long grace period prevents Compose's default 10-second kill.
subprocess.run(compose + ['stop', '-t', '86400', 'worker'], cwd=root, check=True)
print('Previous worker finished. Activating tested replacement.', flush=True)
db = sqlite3.connect(root / 'data/nix.sqlite', timeout=30)
with db:
    for uid in ids:
        result = root / 'data/results' / (uid + '.json')
        if not result.is_file():
            continue
        value = json.loads(result.read_text(encoding='utf-8'))
        if value.get('upload_id') != uid or value.get('summary_method') != 'unavailable' or not value.get('segments'):
            continue
        db.execute("UPDATE jobs SET state='queued',error=NULL,updated=? WHERE upload_id=? AND state='failed'",
                   (datetime.datetime.now(datetime.timezone.utc).isoformat(), uid))
db.close()
subprocess.run(compose + ['up', '-d', '--no-deps', 'worker'], cwd=root, check=True)
print('PROGRESS_WORKER_UPDATED; failed summary-only recordings queued once.', flush=True)
