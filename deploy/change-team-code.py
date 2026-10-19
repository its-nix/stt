"""Run interactively on the VPS. Never print or accept a team code as an argument."""
import getpass
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys

ROOT = Path('/opt/nix-stt-upload/app')

def main():
    if not sys.stdin.isatty():
        raise SystemExit('Run this helper in the interactive server console.')
    env = ROOT / '.env'
    lines = env.read_text().splitlines()
    if sum(line.startswith('TEAM_PASSWORD=') for line in lines) != 1:
        raise SystemExit('Expected one TEAM_PASSWORD setting. No changes made.')
    code = getpass.getpass('Choose team code (6-32 letters/numbers; input hidden): ')
    if not re.fullmatch(r'[A-Za-z0-9]{6,32}', code):
        raise SystemExit('Use 6-32 English letters and/or digits. No changes made.')
    if code != getpass.getpass('Enter the same code again: '):
        raise SystemExit('Codes did not match. No changes made.')
    updated = '\n'.join('TEAM_PASSWORD=' + code if line.startswith('TEAM_PASSWORD=') else line for line in lines) + '\n'
    tmp = ROOT / '.env.new'
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.fchmod(fd,0o600)
        with os.fdopen(fd,'w') as stream:
            stream.write(updated); stream.flush(); os.fsync(stream.fileno())
        os.replace(tmp,env)
    finally:
        tmp.unlink(missing_ok=True)
    secret = ROOT / 'data' / '.session-secret'
    secret.write_bytes(secrets.token_bytes(32)); secret.chmod(0o600)
    subprocess.run(['docker','compose','-f','compose.yaml','-f','compose.public.yaml',
        '-f','compose.processing.yaml','up','-d','--no-deps','--force-recreate','portal'], cwd=ROOT,check=True)
    print('TEAM_CODE_UPDATED. Existing sessions expired; sign in to the portal with your new code.')

if __name__ == '__main__':
    main()
