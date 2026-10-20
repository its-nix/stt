# Visible upload and processing progress

The user reported both daily meeting parts failed, then retried part A. Production
logs show both failed in validate_summary with Invalid summary list. Audio and
transcripts exist (part A approximately 2764 seconds/706 segments, part B
641 seconds/157 segments). Part A was actively transcribing during diagnosis.

The minimised regression reproduces failure when an optional empty decision or
question array is omitted/null. We cannot recover the exact old model response,
so this demonstrates a contract weakness, not proof of its precise payload.
Use Ollama's JSON schema output format and normalize only absent/null lists.
Keep invalid nonempty items and unknown/missing citations as errors; retry invalid
responses once. Do not discard invalid evidence and falsely claim success.

Retry summary failures from the persisted transcript/speaker checkpoint without
repeating ASR or replacing completed/approved results. Retain atomic result writes.

Add a durable noncritical worker progress file for each recording: stage, stage
start, last update, audio duration/processed seconds, summary batches done/total.
Expose partial transcript/summary availability and queue position through the
authenticated existing endpoints. Ignore stale progress from earlier attempts.

UI: one activity board spanning all projects, including current upload, active
processing, failures and the last three recent completions. A rotating ring means
unknown progress; stage percentages use measured units only and stay below 100
until completion. Show upload ETA from the current connection rate. Processing
ETA is a rough range until measured; include remaining diarization/summary work,
not only file transfer. Label estimates and current-stage percentages explicitly.
Keep completion, transcript access, retry and connection-loss states visible.
Use the existing Assistant font/themes, reduced-motion support and phone layout.

Deploy portal only after confirming no upload is transferring. Build the worker
without replacing the running one. The one-time finish-progress-update helper
uses a 24-hour graceful stop (worker finishes process() before exiting), then
starts the tested replacement and queues failed summaries for only the two
specified recordings. Never use default short Compose stop timeout on active work.

Validation: HTTP/SQLite/API persistence tests, ETA/model state tests, worker schema
and checkpoint tests, desktop/390px browser inspection, then production state and
original audio/transcript preservation checks. No reupload is required.

## Verified deployment state

25 Node tests and 17 worker tests passed locally; the VPS also passed the test
suites before portal rollout. Desktop and 390px browser checks passed with no
horizontal overflow. A real synthetic local WAV upload remained visible as queued
after transfer, then changed to the ready-results card after fixture completion.
Production login was completed by the user; the activity board was inspected with
the two real recordings. No new code or session credentials were read.

Portal is deployed. Backup: `/opt/nix-stt-upload/progress-backup-20261020191051`
(code, consistent SQLite snapshot, both pre-existing result JSON files). Both audio
files still match their database sizes. The active ASR PID 66228 remained running
across portal rollout and the graceful-stop request, consuming CPU normally.

At the last observation part A was still transcribing; part B had its preserved
transcript and a failed summary. The replacement worker image is built. The
one-time cutover helper is running and waiting for the original worker to finish
the current recording. Log: `/tmp/nix-progress-cutover.log`. Do not force-restart
the worker or infer that the production summaries are repaired yet. The helper
will start the replacement and queue only still-failed summaries for the two IDs.
Check for `PROGRESS_WORKER_UPDATED` and real completed results on the next check.
