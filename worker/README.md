# Local processing worker

The portal owns `/data/nix.sqlite` and its `jobs` migration. Mount the same `/data`
directory into portal and worker. Build from the repository root with
`docker build -f worker/Dockerfile -t nix-worker .`. Run a single worker with a
persistent `/models` volume and an Ollama container on the same private network.
The worker takes a Linux exclusive file lock and requeues interrupted stages on
startup. It waits until the portal database and jobs migration are available.

Defaults: Hebrew `ivrit-ai/whisper-large-v3-turbo-ct2`, CPU int8, two threads,
Hugging Face cache `/models/hf`, Ollama `http://ollama:11434`, summary model
`qwen3.5:4b-q4_K_M`. Set `ASR_MODEL` to a local model directory to use an existing CT2
snapshot, or mount the existing Hugging Face hub cache at `/models/hf`. With an
empty cache the first ASR job downloads the model. Warm it up with:

```sh
docker compose run --rm worker python -c 'from faster_whisper import WhisperModel; WhisperModel("ivrit-ai/whisper-large-v3-turbo-ct2", device="cpu", compute_type="int8", download_root="/models/hf/hub", cpu_threads=2)'
docker compose exec ollama ollama pull qwen3.5:4b-q4_K_M
```

For real anonymous speaker clustering, install the two models in the worker's
model volume. [Official sherpa model instructions](https://k2-fsa.github.io/sherpa/onnx/speaker-diarization/models.html)
and the [official Python API example](https://github.com/k2-fsa/sherpa-onnx/blob/master/python-api-examples/offline-speaker-diarization.py)
describe these models and configuration. Download the segmentation archive from
`https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2`,
extract its `model.int8.onnx` as `/models/diarization/segmentation.onnx`, and download
`https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/nemo_en_titanet_small.onnx`
as `/models/diarization/embedding.onnx`. Preserve the models' license files.
Alternate paths can be supplied with `DIARIZATION_SEGMENTATION` and
`DIARIZATION_EMBEDDING`. Speaker labels are approximate anonymous clusters, never
person identities; the embedding model is not Hebrew-specific and quality must
be checked against representative Hebrew recordings. Without models or on any
diarization error, segments retain `speaker: null` with an explicit warning.

The ASR and diarization children exit before summarization starts, releasing
their model memory. Transcript JSON is committed atomically before optional
stages. Summary failure retains the transcript and an unavailable summary;
`summary_method: unavailable` is explicit and all extracted lists remain empty.
Every nonempty extracted summary item must cite existing transcript IDs.
This validates references, not semantic truth; users must review draft claims.
Long transcripts are processed in bounded batches and hierarchically reduced;
if a reduction cannot fit safely, the worker retains the transcript and reports
the unavailable summary instead of silently truncating the meeting.

Environment options: `CPU_THREADS` (2), `MAX_DURATION_SECONDS` (21600),
`PROCESS_TIMEOUT` (86400 per audio stage), `SUMMARY_TIMEOUT` (900 per request),
`DIARIZATION_THRESHOLD` (0.5), `SUMMARY_MODEL`, `OLLAMA_URL`, `HF_HUB_CACHE`,
`ASR_MODEL`, `DATA_DIR`. Audio decoding loads the recording into RAM; set a lower
duration/upload limit on smaller hosts. Plan disk space for original recordings,
model caches, and results. Raw audio remains on the local mounted volume;
with the default provider, summary requests contain transcript text and go only
to the configured Ollama URL.

## Optional Gemini summaries

The explicit `compose.gemini.yaml` override selects `SUMMARY_PROVIDER=gemini`
and the stable `GEMINI_MODEL=gemini-3.8-flash`. It loads `secrets/gemini.env` into
the worker only. Store `GEMINI_API_KEY` there with file mode 600 and directory
mode 700; `secrets/` is excluded from Git. Never add this file to the portal's
environment or publish the key in the browser. No billing changes are made by
this application. Google AI Pro's consumer allowance is separate from API project
quotas, credits and billing; check these in AI Studio before activation.

`GEMINI_TIMEOUT` defaults to 600 seconds per request; temporary failures retry up
to three times. This is a request ceiling, not a completion-time promise.

```sh
docker compose -f compose.yaml -f compose.processing.yaml -f compose.public.yaml -f compose.gemini.yaml up -d --no-deps worker
```

Only transcript text is sent to Google's Gemini API; original audio, diarization
and saved results stay on the VPS. Gemini receives up to 100,000 characters per
batch, then reduces partial summaries if necessary. Every outcome must still cite
existing transcript IDs, and output stays a draft. Full provider response bodies
and keys are not logged. Missing credentials, blocked/truncated answers or invalid
references fail explicitly and retain the transcript. No silent provider fallback
or automatic paid-tier activation occurs. Retry a failed job from its checkpoint;
there is no need to reupload or retranscribe the audio.

Portable queue/result tests (no model packages needed):
`python -m unittest discover -s worker -v`.
These tests do not measure Hebrew transcription or speaker accuracy. A real
recording must be processed on the deployment host after models are installed.
