# VPS transcription feasibility probe — 2026-10-19

## Observed host

- Hostinger KVM 2, Ubuntu 24.04.3, 2 virtual CPUs (AMD EPYC 9354P host).
- 7.8 GiB RAM total, approximately 6.8 GiB available before the probe; no swap.
- Approximately 88 GiB free disk space.
- Docker and Python available; an existing OpenClaw service was running.
- SSH with the existing local key was rejected. Hostinger's authenticated web console worked.

## Actual result

Executed a throwaway Docker container using Python 3.12, faster-whisper, CPU int8,
the multilingual `small` model, 2 inference threads, and beam size 5.
Container limits: 1.5 CPUs and 3 GiB RAM. No ports were published.

| Measurement | Result |
| --- | --- |
| Public English sample duration | 11.0 seconds |
| Transcription elapsed time | 4.055 seconds |
| Model initialization | 2.279 seconds, with previously downloaded model cached |
| Peak Python process RSS | 623.63 MiB |

The model returned the expected English sentence. This was a short smoke test,
not a Hebrew meeting accuracy test or a sustained throughput benchmark. Process
RSS is not total container memory. Do not extrapolate a one-hour meeting ETA
from these numbers.

## Compatibility issue and resolution

The initial command lost newlines through the browser terminal; a single-line
equivalent corrected that transport issue. The first valid Python run then failed
at audio decoding because PyAV 19 removed `metadata_errors`. Installing with
`av<19` resolved the error and allowed transcription to complete.

Upstream reference: https://github.com/SYSTRAN/faster-whisper/issues/1589

## Scope and remaining validation

The VPS is a viable candidate for further testing; dependency on the user's PC
has not been established as necessary. Next use a representative Hebrew meeting
recording with multiple speakers and technical terms, then test local summarizing
and cited question answering separately. None of those quality or latency checks
have passed yet. No production portal or external GitHub integration was created.

The benchmark container exited and was automatically removed. The Python image,
model cache in `/tmp/nix-stt-probe`, and `/tmp/nix-stt-benchmark.log` remain on the
VPS for repeatability. No server login permissions or existing services were changed.
Local `benchmark.py` preserves the equivalent probe; `requirements.txt` records
the intended repeatable dependency constraints.
