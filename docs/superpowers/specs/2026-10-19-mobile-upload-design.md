# NIX STT — mobile upload pilot

Build the entry point already agreed in chat: any team member opens a Hebrew,
mobile-friendly HTTPS portal, enters the team access code, chooses or creates a
project, supplies a meeting title, and uploads an original recording. The server
retains recordings; the laptop retains source code. All authenticated members see
all projects and completed recordings.

This slice ends at durable, playable/downloadable audio ready for transcription.
It must explicitly say transcription is not yet connected; never show fictional
summaries, processing, GitHub sync, or completed transcripts.

## Implementation decisions

- Node.js 24 built-ins only, SQLite metadata, filesystem audio, vanilla HTML/CSS/JS.
- RTL Hebrew interface, warm ivory/ink design with orange accent, responsive at 360px.
- A shared team password, scrypt password comparison, signed HttpOnly SameSite=Strict
  session cookie with 7-day expiry. Secure cookies on the HTTPS deployment.
- All data and download APIs require authentication. Login attempts are throttled.
  Mutations require same origin and JSON or application/octet-stream as appropriate.
- Accept .m4a, .mp3, .wav, .aac, .ogg, .opus, .webm, .mp4, .flac; limit 2 GiB/file.
  Extension admission is not proof of valid audio; decoding validation belongs to
  the next processing slice. Serve files as attachments with nosniff.
- 4 MiB sequential chunks. Each chunk carries its SHA-256; retries are idempotent.
  Client stores upload ID and file identity in localStorage; reselecting the same
  file resumes from the server's authoritative byte offset after reload/disconnect.
  Show that Safari must stay open until completion; background continuation is not
  promised. A lost response is reconciled with GET upload status.
- Persist per-upload offset in SQLite after appending/flushing. On restart truncate
  uncommitted tail before continuing. Serialize writes per upload. Finalization
  checks expected size and atomically renames; a repeated completion is safe.
- Never use a user-supplied name as a filesystem path. UUIDs identify stored files.
- Reserve active upload sizes plus completed sizes against a 10 GiB pilot quota.
- Initial projects PDM, אלגואה, כללי. Duplicate normalized names reuse the project.
- Private server deployment first on 127.0.0.1:8097; publish only after final
  action-time confirmation for public security-sensitive access through browser UI.
- Use an existing service or domain only after inspecting it; do not modify OpenClaw.

## Acceptance

Prove auth isolation, traversal rejection, quota/size admission, bad digest and
offset rejection, duplicate chunk replay, interrupted upload recovery across
server restart, finalize retry, exact byte-for-byte download, and a Hebrew mobile
browser workflow. A real phone recording still needs an end-user trial.
