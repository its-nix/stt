# Summary repair — 2026-10-21

## Evidence

The prior worker cutover completed, but both real PDM recordings failed again.
The replacement worker logs show `Summary exceeded generation limit`, with
Ollama `done_reason=length`. Audio and complete transcript checkpoints survived.
Repeating the same request twice did not solve that output truncation.

A read-only test on three real transcript segments compared the old 4B model
against `qwen3:1.7b`. The old model timed out at 240 seconds on one test and reached
the output cap on a separate short streaming test, without emitting thinking.
The 1.7B model returned a complete structured Hebrew response in 92 seconds
(75 generated tokens, `done_reason=stop`), passing the existing summary validator.
Content inspection then found unsupported details in that small-model response.
The 1.7B candidate is rejected despite passing structural validation. Structural
validation is not a grounding/quality test. Do not retain it as the default.

## Changes

- Retain the prior 4B local model pending a bounded-output real-content check.
- Use Qwen's documented non-thinking sampling parameters instead of greedy
  decoding, with a presence penalty to reduce endless repetition. This is a
  hypothesis under test, not a proven cause of the failed recordings.
  [Qwen model card](https://huggingface.co/Qwen/Qwen3.5-4B#best-practices)
- Smaller map batches and bounded overview/item text; reserve more output tokens
  and context so a complete JSON response can close.
- On invalid/truncated output, retry once with an explicitly shorter request.
  Never publish a response marked truncated.
- Cache each validated map/reduction result by source content, opening context,
  model and prompt version. Revalidate source references on cache reads. A failed
  cache write must not discard a valid result.
- Continue from saved transcript/speaker checkpoints; do not repeat ASR or remove
  audio. Keep strict source-ID validation and the empty tasks array.

## Validation and rollout

20 portable worker tests passed, including truncation retry, cache reuse and
invalidation, cache-write failure, invalid citations, and checkpoint reuse.
Independent code review found no blockers; full recording validation is separate.

The worker was deployed with a consistent SQLite snapshot, code backup and copies
of both original result JSON files in
`/opt/nix-stt-upload/summary-repair-20261021073921`.
Only the failed short recording was queued initially, to validate real completion
before retrying the longer recording. No new public access, providers or paid
services were added. No recording was uploaded to Discord/Craig.

The first retry deployment temporarily selected the 1.7B candidate. Its own retry
was cancelled after source inspection rejected the model. No original ASR was
interrupted; the complete saved result and audio remain in place. The source
default is restored to 4B, with cache version 3 excluding trial outputs. A 4B
real-source probe is running before the full recording is requeued.

The installed Ollama is 0.40.6. Older upstream reports of ignored JSON format with
`think=false` were fixed before this version; they are not established as the
cause here. Do not infer completion from passing tests or structural validation.

## User selected Gemini

The user has Google AI Pro and prioritizes reliability/strength over provider.
Prepared an explicit Gemini override, stable `gemini-3.8-flash`, server-only key,
stateless structured-output requests, bounded transient retries, mandatory STOP
completion and the same citation validator. Gemini can receive the whole current
recordings within the 100,000-character batch budget, avoiding unnecessary local
map calls. Audio/ASR/diarization stay local. No task extraction was added.

26 worker tests and 26 portal/API tests passed locally; independent review found
no blockers. Live Gemini compatibility, quota and factual quality require the
user's credential. No real transcript has been sent to Google by this change yet.
Google AI Studio currently shows its welcome/terms dialog; the user must accept
terms and create the key. A one-time hidden-entry wizard is prepared in
`/tmp/nix-gemini-setup.sh` on the server. It writes only
`app/secrets/gemini.env` (600; parent 700), never the portal's `.env`.

AI Pro currently advertises monthly Cloud credits; API use still depends on
project quotas/billing and credit redemption. No billing was linked, payment made,
or paid tier enabled. Check the user's actual project before production calls.

Server preparation completed (`GEMINI_PREPARED` in
`/tmp/nix-gemini-prepare.log`): worker and portal images built; 26 worker tests and
26 API/portal tests passed in isolated containers; Compose override and wizard
syntax validated. Both saved transcript segment arrays exactly match the prior
backup and both audio sizes match the database. New backup:
`/opt/nix-stt-upload/gemini-backup-20261021081411`.

Live containers were deliberately not replaced yet: no Gemini key exists in the
worker environment. Once the user completes Google account setup and the hidden
entry wizard, activate all four Compose files and retry the failed summaries.
Neither failed real summary is repaired or marked complete at this handoff.

## Credentialed compatibility check

The user completed the hidden-entry wizard; the key file exists with mode 600.
A basic structured Gemini request succeeded. Reusing Ollama's bounded response
grammar for summaries failed with HTTP 400 (`Request contains an invalid
argument`). A controlled public-source request with the same instructions/data,
but a lean structural schema, succeeded in 134.4 seconds with valid Hebrew
overview, cited decision and pending server-choice question. No real meeting
transcript was sent by these compatibility probes.

The Gemini formatter now uses a small fixed response shape; application validation
still requires existing source IDs, nonempty text and bounded item counts. It
still rejects truncated/blocked responses and supplies an empty tasks array.
Title length is checked in Python instead of adding provider grammar constraints.
Cache version is 5. Regression tests cover constant schema size for 800 source IDs
and the title length guard. 28 worker tests passed locally; full recordings are
the separate acceptance check after activation.

## Live activation and remaining failure

The user entered the dedicated key through the hidden wizard. Gemini was
activated with all four Compose files; backup:
`/opt/nix-stt-upload/gemini-activation-20261021083823`.
The short real PDM recording (157 segments) completed with Gemini provenance,
a Hebrew overview, a valid source link and a content-based title. Its overview
was inspected against the saved transcript; the repository-sharing question's
unresolved status is ambiguous in the source and still needs human review.
No automatic draft was approved on the user's behalf.

An HTTP 503 during content-title generation recovered through the existing retry
path. The short recording finished before the worker was gracefully replaced.
The transport now allows `GEMINI_TIMEOUT=600` seconds per request (previously 180),
with redacted transient-connection retry logging. This is not an ETA or wall-clock
guarantee. 28 worker tests pass locally; the lean-schema image also passed all 28
on the VPS before activation. The prior 26 portal/API tests passed on both hosts.

Only the long failed job (705 preserved segments) was requeued, without ASR.
On the next user continuation at 16:35 UTC the portal showed that its summary
failed again. The cause is not established: do not infer quota, timeout or invalid
output without reading its logs. The web terminal expired; browser permission to
Hostinger management was declined, so a new console/user authorization is needed.
The short result is complete; the long recording is **not repaired**. Final
post-run audio/transcript comparison and long-summary acceptance remain pending.

## Recovery after console renewal — 2026-10-22 (Israel)

The renewed terminal established the long job's exact failure: all three Gemini
attempts returned HTTP 503 on October 21 at 08:49–08:52 UTC. No citation, decoding
or transcript failure was present in that traceback. The same saved job was
requeued once after access was restored; the existing provider retry path handled
an initial 503 and produced a complete structured summary on this attempt.
The Hebrew overview was inspected in the live portal against source passages,
including the opening discussion and dated milestones. Content-title generation
also completed; both jobs are now `complete` with `gemini:gemini-3.8-flash`
provenance. Both saved summaries pass the shared validator and contain no tasks.
The live portal shows both recordings ready with content-based titles. Screenshot
proof is held locally in ignored `docs/screenshots/gemini-summaries-ready.png`.
These remain unapproved drafts;
structural validity and this spot check do not establish exhaustive factual quality.

Both current transcript arrays exactly match the activation backup: 157 and 705
segments respectively. Original audio sizes match the database: 10,393,888 and
44,936,461 bytes. No reupload, ASR rerun, provider switch, credential or billing
change was needed. The earlier unavailable-state notes above are historical.
