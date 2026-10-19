# Processing release — 2026-10-19

The user explicitly requested implementation through a usable product, without
further design questions. First release acceptance: phone upload to the existing
HTTPS portal automatically queues processing on the VPS, then shows timestamped
Hebrew transcript and a clearly marked draft summary on that same meeting.

Implementation boundaries:

- Preserve all stored uploads, sessions, projects and the existing HTTPS gateway.
- Node owns authenticated upload/results/edit/approval/export endpoints.
- One Python worker claims SQLite jobs, decodes audio, transcribes with the
  previously benchmarked ivrit-ai model, optionally diarizes with real models,
  then releases the ASR process before local Ollama summarization.
- Results are atomic JSON files; human edits use revision checks and reset
  approval. Citations must reference existing transcript segments.
- Local models only; no paid inference or new public ports. No invented speakers.
- Verify upload → queue → real Hebrew processing → browser results, API tests,
  restart recovery, and explicit summary facts before handing over.
- Knowledge chat, GitHub publishing and independent backup remain separate work;
  they do not block the agreed first meeting pilot. Keep originals on phones.

Integration sequence: backend tests/endpoints; worker and UI in separate file
scopes; review; combined tests; source-only deployment with code backup; live
Hebrew fixture; browser proof and concise phone instructions.
