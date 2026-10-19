# Hebrew baseline — 2026-10-19

## Source and selection

Google FLEURS, `he_il/test`, first 10 rows (a convenience sample, not random).
Dataset: https://huggingface.co/datasets/google/fleurs — CC BY 4.0.
The public Parquet test shard was downloaded on the VPS, bounded to 500 MiB.
No team recordings or personal data were used; no dataset login was required.

## Observed results

Executed on the same Hostinger VPS in an isolated temporary Python 3.12 container,
with CPU limited to 1.5 cores and memory capped at 3 GiB. faster-whisper `small`,
CPU int8, two threads, beam size 5, explicit Hebrew language, no initial prompt.

| Measurement | Actual result |
| --- | --- |
| Samples | 10 |
| Total audio | 97.56 seconds |
| Transcription elapsed time | 51.53 seconds |
| Reference words after normalization | 189 |
| Word edit errors (insertions + deletions + substitutions) | 82 |
| Aggregate normalized WER | 43.39% |
| Real-time factor | 0.528 |
| Peak process RSS including dataset preparation | 2426.7 MiB |

Normalization applies NFKD, lowercasing, removal of combining marks, replacement
of punctuation with spaces, and whitespace tokenization. WER is not a semantic
correctness score. Model load time is excluded from transcription elapsed time.
The high peak includes PyArrow reading the dataset and must not be presented as
the model's standalone runtime memory requirement.

Raw references, hypotheses, revision, file hash and per-row metrics were saved on
the VPS in `/tmp/nix-stt-hebrew/results.json`. Log: `/tmp/nix-stt-hebrew.log`.
The script was generalized locally after the initial run to support MODEL_NAME
and BENCHMARK_LABEL; future default runs write `results-small.json` instead.

## Interpretation and limits

Hebrew inference runs, but this small-model baseline is not acceptable evidence
of readiness for serious NIX meetings. It had substantial errors even on this
small read-speech sample. Evaluate a stronger Hebrew-capable model next; do not
claim that local small-model speed proves useful meeting transcription.

This does not evaluate mixed Hebrew/English technical conversation, overlapping
voices, room acoustics, speaker identities, two-hour stability, summaries or the
portal pipeline. Do not extrapolate a meeting completion deadline from 98 seconds
of read speech. Summaries and factual decisions require separate checks.

## Follow-up comparison: Hebrew-adapted model

After approval of the remaining grill decisions, the Hebrew-adapted model was
actually run on the same VPS, same first 10 FLEURS rows, same dataset revision
and file hash, same normalization, forced Hebrew, beam size 5, int8, two inference
threads and 1.5-CPU container limit.

Model:
https://huggingface.co/ivrit-ai/whisper-large-v3-turbo-ct2
Cached model revision observed: `72ad623a37947395efcc3933132353790e5a12f5`.

| Measurement | small baseline | ivrit.ai turbo |
| --- | --- | --- |
| Samples / audio | 10 / 97.56 s | 10 / 97.56 s |
| Word edit errors / reference words | 82 / 189 | 35 / 189 |
| Normalized WER | 43.39% | 18.52% |
| Transcription elapsed time | 51.53 s | 135.35 s |
| Real-time factor | 0.528 | 1.387 |

Follow-up container memory limit: 4 GiB, versus 3 GiB in the baseline. Follow-up
peak process RSS was 2109.7 MiB including dataset preparation. The script also
releases unused PyArrow memory before inference in the follow-up; memory values
must not be interpreted as a controlled model-only memory comparison.
Follow-up model loading including initial download took 34.96 seconds and is not
included in transcription elapsed time.

Raw follow-up report: `/tmp/nix-stt-hebrew/results-ivrit-turbo.json` on the VPS.
Log: `/tmp/nix-stt-hebrew-turbo.log`. The temporary comparison container exited
and was automatically removed; models and dataset cache remain for repeat tests.

Interpretation: the Hebrew-adapted model is a better candidate for the next pilot
tests, with substantially fewer edit errors on this small sample. It is slower.
18.52% WER is not an 81.48% semantic accuracy guarantee, and the sample is too
small and unlike a meeting to establish readiness or a two-hour processing SLA.
Speaker separation, code-switching, summaries and production integration remain
untested. No production portal code or security configuration was changed by
this comparison.
