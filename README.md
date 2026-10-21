# NIX STT

פיילוט להעלאת הקלטות ישיבה מהטלפון לשרת, תמלול בעברית וסיכום לפי פרויקט.

Source repository: [Nix-HQ/stt](https://github.com/Nix-HQ/stt) (private).

## What works

- Hebrew mobile interface; one shared team access code; projects and recordings.
- Persistent light/dark theme, the supplied NIX STT logo, and a searchable project dropdown.
- Automatic project-based meeting names and durable per-project meeting numbers.
- Self-hosted Assistant typography, responsive upload steps and accessible controls.
- Recording trash icons, immediate undo and a project recycle bin with restore.
  Audio and results are retained; active processing is protected from deletion.
- Activity appears only for the selected project; no project is selected on a fresh
  page. Whole projects can move to a separate recoverable project recycle bin.
  Active uploads/processing block project deletion; stored files still count toward quota.
- Focused summary/transcript dialogs with source seeking and context-specific editing.
  Consecutive segments from the same known speaker display as one speech turn;
  source segments and citation timestamps remain intact.
- Resumable 4 MiB chunks with SHA-256 verification, 2 GiB/file, 10 GiB reserved quota.
- Authenticated downloads, SQLite metadata, recording bytes on local disk.
- Reopen the page and reselect the same original file to continue an interrupted upload.
- Keep the browser open and screen awake until upload succeeds. iOS background upload
  is not guaranteed. Server processing can continue after upload is complete.

- Automatic durable processing queue, real Hebrew CPU transcription, anonymous
  speaker clustering where models can determine it, timestamped audio playback.
- Draft summaries with decisions, open questions and sources; production uses
  Gemini, with local Ollama available as an explicitly configured alternative.
  Follow-up task extraction is disabled; legacy task data is retained but hidden from views and exports.
- Human transcript/summary editing, revision conflict checks, approval and Markdown
  export. Failed jobs can retry without uploading again; original audio is retained.

Knowledge chat, moving completed meetings between projects and automatic publication of meeting results to GitHub
remain planned. Independent backup is not configured: keep original recordings.
Audio decoding is validated during processing; invalid audio produces a failed job.
Use PDM, אלגואה, כללי, or create a project.

## Local development (Node 24+; no dependencies)

Set TEAM_PASSWORD to a unique value of at least 6 characters, COOKIE_SECURE=false,
and run `npm start`. Visit http://127.0.0.1:8097. Set variables through your shell;
`.env` is consumed by Docker Compose, not automatically by `npm start`.

Run `npm test` for real HTTP/storage integration tests.

## VPS deployment

Copy the source to a dedicated directory, create `.env` with mode 600, then run
`docker compose -f compose.yaml -f compose.public.yaml -f compose.processing.yaml up -d --build`.
See `worker/README.md` for local model preparation. Required variables:

```
TEAM_PASSWORD=<unique shared team code, at least 6 characters>
COOKIE_SECURE=true
APP_ORIGIN=https://your-hostname
```

The service binds to **127.0.0.1:8097** only. An HTTPS reverse proxy must publish
the selected hostname. Keep `COOKIE_SECURE=true` publicly; use HTTPS on phones
because SHA-256 browser APIs require a secure context. Do not expose plain HTTP.
Inspect existing ports and proxy configuration first to avoid affecting other apps.
Do not commit `.env`, `data/`, recordings, or session secrets. Back up `data/`
consistently (stop the portal or use SQLite backup and copy recording files).

All authenticated users share read and upload access. This is a small-team pilot,
not a multi-tenant service. Incomplete uploads reserve their declared size until
cancelled; trashed recordings remain recoverable and count toward storage. The 10 GiB app quota does
not replace host disk monitoring. Transcription runs locally on the VPS; production
summaries send transcript text to Gemini. See `worker/README.md` for its explicit
four-file Compose configuration and credential handling. Model weights are
downloaded from their upstream repositories during setup.
