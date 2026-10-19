"""Throwaway feasibility probe; uses a public English sample, not meeting data."""
import json
import resource
import time
import urllib.request
import wave

from faster_whisper import WhisperModel

urllib.request.urlretrieve(
    "https://raw.githubusercontent.com/ggml-org/whisper.cpp/master/samples/jfk.wav",
    "/tmp/nix-stt-sample.wav",
)
with wave.open("/tmp/nix-stt-sample.wav") as audio:
    duration = audio.getnframes() / audio.getframerate()

started = time.monotonic()
model = WhisperModel("small", device="cpu", compute_type="int8", cpu_threads=2, num_workers=1)
load_seconds = time.monotonic() - started
started = time.monotonic()
segments, info = model.transcribe("/tmp/nix-stt-sample.wav", language="en", beam_size=5)
transcript = " ".join(segment.text for segment in segments)
elapsed = time.monotonic() - started
print(json.dumps({
    "model": "small", "compute_type": "int8", "cpu_threads": 2,
    "audio_seconds": duration, "transcribe_seconds": elapsed,
    "model_load_and_download_seconds": load_seconds,
    "peak_process_rss_mb": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024,
    "transcript": transcript,
}), flush=True)
