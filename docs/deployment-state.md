# Deployment state — 2026-10-19

## Current override — 2026-10-21

Production summaries now use Gemini (`gemini-3.8-flash`), not Ollama. For every
future deployment use all four files so updates retain the provider selection:

```sh
docker compose -f compose.yaml -f compose.processing.yaml -f compose.public.yaml -f compose.gemini.yaml up -d --build
```

The API key is held only in remote `app/secrets/gemini.env` (mode 600, parent 700)
and loaded only into the worker. Never print it or include it in source archives.
Transcription, audio, speaker processing and results remain on the VPS; transcript
text is sent to Google for summaries and their content titles with user consent.
No billing or public port changes were made. Historical deployment entries below
describe earlier releases; see `2026-10-21-summary-repair.md` for current evidence.

- Source is in the user's requested NIX STT folder.
- VPS: Hostinger KVM 2, IP 168.231.111.14.
- Authenticated Hostinger web console is the current deployment path. Existing
  local SSH key is not authorized; no SSH keys or permissions were changed.
- App: `/opt/nix-stt-upload/app`; runtime data is `app/data` on that server.
- `docker compose up -d --build` started the private portal (default Compose
  project `app`). Bound port: `127.0.0.1:8097`.
- Generated team password exists only in remote `app/.env`, permission 600.
  `.env` contains COOKIE_SECURE=true and APP_ORIGIN=https://srv1316011.hstgr.cloud.
- Public DNS for `srv1316011.hstgr.cloud` points to 168.231.111.14. The server's
  `/etc/hosts` maps its own hostname to loopback, so use explicit IP for external
  connectivity checks and DNS for browser HTTPS.
- Ports 80/443 were unused at inspection. OpenClaw listens only on its existing
  loopback ports. No service/firewall/SSH changes were made.
- Verified source tar SHA-256:
  `9c0d3746ea0b918083f4611b1e23c4374719d021b862397c8386b234f4beb3d2`.
- `npm test` passed 9/9 on Windows and in Node 24 on this VPS.
- Production `/health` responded `{"ok":true}` over server loopback.
- Production authentication, a generated 32,044-byte silent WAV upload, finalization,
  and byte-for-byte download were verified. The clearly labeled test recording
  remains in the first project as a connection check.
- `deploy/Caddyfile` and `compose.public.yaml` have also been copied to the server.

## Public activation completed

The user approved public HTTPS activation in the asynchronous confirmation prompt.
`docker compose -f compose.yaml -f compose.public.yaml up -d` started the gateway.
Caddy validation passed; both portal and gateway containers are running.
The public URL https://srv1316011.hstgr.cloud opened with trusted HTTPS, and a real
browser login with the generated team code succeeded. The authenticated project
and recording list was visible. Live mobile screenshot:
`docs/screenshots/portal-live-mobile.png`.

## Repeatable deployment procedure

1. Check `/tmp/nix-stt-https-check.log` for the completed Caddy configuration validation.
2. The official caddy:2-alpine image is prepared and the public gateway is running.
3. To apply subsequent configuration updates, run
   `docker compose -f compose.yaml -f compose.public.yaml up -d`.
   This publishes the HTTPS login page through ports 80/443, obtains a public
   certificate and proxies authenticated upload/download requests to localhost.
4. Verify an external trusted HTTPS connection and browser login; never bypass a
   certificate warning. Give the user the URL and team access code through a
   private local handoff artifact; do not put the code in README, screenshots or Git.

## Automatic processing release — 2026-10-19

The upload-only limitation above has been replaced by automatic processing.
Use all three Compose files, including `compose.processing.yaml`, for future
updates. Services are portal, gateway, worker and private Ollama; there are no
new public ports. Existing data, session secret, `.env` and other VPS services
were preserved. Code and a consistent SQLite snapshot were saved in a dated
`/opt/nix-stt-upload/code-backup-*` directory before deployment; this is not an
independent audio backup.

- SQLite jobs enqueue on completed upload and recover interrupted processing.
- Worker uses the cached ivrit-ai Hebrew ASR model, int8 CPU, and separate
  subprocesses for ASR/real sherpa anonymous speaker clustering. Uncertain
  segments retain an unknown speaker. Original audio is never removed.
- Private Ollama uses `qwen3.5:4b-q4_K_M`, with thinking disabled. The smaller
  qwen2.5 model was rejected after misclassifying historical narration as tasks.
- Persistent models: `/opt/nix-stt-models/{hf,diarization,ollama}`. Worker and
  summary stages run sequentially and unload models between heavy stages.
- Authenticated UI shows playback, transcript timestamps, draft summary,
  cited outcomes, human editing/approval, retry and Markdown export.
- Local API integration tests: 11/11; portable worker tests: 8/8. API tests also
  passed in Node 24 on the production VPS.
- Two clearly named public FLEURS test uploads, 33.24 seconds each, completed
  the real upload/queue/ASR/diarization/summary path. Their results are in כללי.
- Real model fixtures covered explicit Hebrew decisions, owner/due dates and an
  open server question, versus historical narration with no meeting outcomes.
  Conservative validation excludes pending choices/approvals from decisions and
  anonymous voice labels from owners. This is not a semantic accuracy guarantee.
- Final deployed validator passed against both real-model fixture outputs.
  Browser verification also exercised playback seeking (23.95s / 33.24s), saving
  the unchanged public test result as revision 2, and approving that test fixture
  as revision 3. The approval was a QA action on public sample audio, not approval
  of any real team meeting. Screenshot: `docs/screenshots/processing-live.png`.

Not yet validated: a continuous two-hour, 6–7 person Hebrew/English meeting,
overlapping speech accuracy, and sustained long-meeting summary quality/runtime.
Every automatic summary remains a draft requiring review. Knowledge chat,
GitHub publication and independent audio backup are still not connected.

## Interface and recoverable deletion — 2026-10-19

Live portal now uses self-hosted Assistant throughout, a responsive Hebrew
interface, recording trash icons, undo and project recycle bins with restore.
Processing recordings are protected from deletion; trash retains files and quota.
13 API integration tests passed locally and on the VPS; 10 portable worker tests
passed. Browser exercised trash/undo on the silent connection test and verified
the font loaded. The user's 536.799s lesson completed with 113 segments and was
never deleted. Its automatic overview had a wrong primary chapter and incomplete
coverage; revision 2 was manually corrected against the whole transcript and
remains an unapproved draft. Real-model topic regression still fails despite
opening-context propagation; outcome fixtures pass. Experimental replacement
prompts were not deployed. See `docs/ux-refresh.md` for evidence and limitations.
