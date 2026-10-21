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
