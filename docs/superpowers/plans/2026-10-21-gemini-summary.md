# Gemini summary implementation plan

> Execute inline; preserve the existing deployed checkpoint recovery and local
> provider. The user selected Gemini after rejecting local performance/quality.

**Goal:** Reliable cloud summaries of existing saved transcripts, with credentials
held only by the worker and no automatic billing changes.

**Architecture:** A small standard-library Gemini JSON client using the officially
supported stateless generateContent API. Existing validation, drafts, source IDs,
cache and job recovery remain the publication boundary. Provider selection is
explicit; missing credentials never silently route data elsewhere. Stable model:
`gemini-3.8-flash`, documented September 2026, with configurable model name.

- [x] Add `worker/gemini.py` and mocked transport tests: key in header only,
  structured JSON, STOP required, bounded retries, no raw provider error bodies.
- [x] Integrate provider dispatch in `worker/processor.py`, full-transcript
  batches bounded to 100,000 characters for Gemini, provider/model cache identity,
  common citation validation, content titles and `gemini:` result provenance.
- [x] Extend `lib/results.mjs` readiness to trusted Gemini results; test it.
- [x] Add `compose.gemini.yaml`, worker-only secret environment file, Docker copy,
  ignored `secrets/` and hidden-entry setup wizard. Preserve all existing secrets.
- [x] Run worker/API tests, independent review and server syntax/tests. Back up
  results/SQLite; deploy code without enabling Gemini before credentials exist.
- [x] Hand off Google terms/key creation and hidden key entry to the user. Enable
  the provider and retry the two failed summaries from checkpoints, verifying
  real summaries, content titles, source validation and transcript preservation.

Both production jobs completed on the recovery check dated 2026-10-22 (Israel).
See `docs/2026-10-21-summary-repair.md`. No billing change was made; account-specific
remaining credits/quotas were not established and are not assumed from AI Pro.

The API subscription is separate from the consumer chat allowance. Google AI Pro
currently advertises monthly Cloud credits, but eligibility/redemption and API
billing must be checked in the user's account. Do not assume free unlimited API.

Primary references: [model](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash),
[supported API](https://ai.google.dev/gemini-api/docs/generate-content/text-generation),
[billing](https://ai.google.dev/gemini-api/docs/billing),
[keys](https://ai.google.dev/gemini-api/docs/api-key).
