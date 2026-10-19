"""Small, repeatable Hebrew feasibility check, not a meeting-quality benchmark.

Source: Google FLEURS, he_il/test (CC BY 4.0).
https://huggingface.co/datasets/google/fleurs
Run in the isolated VPS probe container with faster-whisper, av<19 and pyarrow.
"""
import hashlib
import gc
import io
import json
import os
import pathlib
import resource
import time
import unicodedata
import urllib.request

import pyarrow as pa
import pyarrow.parquet as pq
from faster_whisper import WhisperModel
from faster_whisper.audio import decode_audio

ROOT = pathlib.Path('/work')
ROOT.mkdir(exist_ok=True)
MODEL_NAME = os.environ.get('MODEL_NAME', 'small')
LABEL = os.environ.get('BENCHMARK_LABEL', 'small')


def words(text):
    text = unicodedata.normalize('NFKD', text).lower()
    return ''.join(
        ' ' if unicodedata.category(c).startswith('P') else c
        for c in text if not unicodedata.category(c).startswith('M')
    ).split()


def distance(reference, hypothesis):
    previous = list(range(len(hypothesis) + 1))
    for i, reference_word in enumerate(reference, 1):
        current = [i]
        for j, hypothesis_word in enumerate(hypothesis, 1):
            current.append(min(current[-1] + 1, previous[j] + 1,
                               previous[j - 1] + (reference_word != hypothesis_word)))
        previous = current
    return previous[-1]


meta_url = 'https://huggingface.co/api/datasets/google/fleurs/revision/refs%2Fconvert%2Fparquet'
with urllib.request.urlopen(meta_url, timeout=30) as response:
    revision = json.load(response)['sha']
source = f'https://huggingface.co/datasets/google/fleurs/resolve/{revision}/he_il/test/0000.parquet'
dataset = ROOT / 'he_il-test.parquet'
if not dataset.exists():
    print('Downloading bounded Hebrew test shard (about 470 MB)', flush=True)
    request = urllib.request.Request(source)
    temporary = dataset.with_suffix('.part')
    with urllib.request.urlopen(request, timeout=120) as response, temporary.open('wb') as output:
        total = 0
        while chunk := response.read(1024 * 1024):
            total += len(chunk)
            if total > 500 * 1024**2:
                raise RuntimeError('Dataset download exceeded 500 MiB bound')
            output.write(chunk)
    temporary.rename(dataset)
file_hash = hashlib.file_digest(dataset.open('rb'), 'sha256').hexdigest()
batch = next(pq.ParquetFile(dataset).iter_batches(batch_size=10)).to_pylist()
gc.collect()
pa.default_memory_pool().release_unused()
print('Sample rows loaded:', len(batch), flush=True)
started = time.monotonic()
model = WhisperModel(MODEL_NAME, device='cpu', compute_type='int8', cpu_threads=2, num_workers=1)
load_seconds = time.monotonic() - started
results = []
for index, row in enumerate(batch):
    audio_bytes = row['audio']['bytes']
    reference = row['transcription']
    audio = decode_audio(io.BytesIO(audio_bytes), sampling_rate=16000)
    started = time.monotonic()
    segments, info = model.transcribe(audio, language='he', beam_size=5)
    hypothesis = ' '.join(segment.text for segment in segments)
    elapsed = time.monotonic() - started
    reference_words, hypothesis_words = words(reference), words(hypothesis)
    result = dict(row_index=index, id=row.get('id'), audio_seconds=len(audio)/16000,
                  transcribe_seconds=elapsed, word_errors=distance(reference_words, hypothesis_words),
                  reference_words=len(reference_words), reference=reference, hypothesis=hypothesis)
    results.append(result)
    print('SAMPLE', index, 'seconds', round(result['audio_seconds'], 2),
          'elapsed', round(elapsed, 2), 'errors', result['word_errors'],
          '/', result['reference_words'], flush=True)

summary = dict(dataset='google/fleurs', subset='he_il', split='test', revision=revision,
               dataset_sha256=file_hash, sample_selection='first 10 rows; convenience sample',
               model=MODEL_NAME, compute_type='int8', language='he', beam_size=5, cpu_threads=2,
               container_cpu_limit=1.5, container_memory_gib=int(os.environ.get('MEMORY_LIMIT_GIB','3')),
               samples=len(results), audio_seconds=sum(r['audio_seconds'] for r in results),
               transcribe_seconds=sum(r['transcribe_seconds'] for r in results),
               word_errors=sum(r['word_errors'] for r in results),
               reference_words=sum(r['reference_words'] for r in results),
               model_load_seconds=load_seconds,
               peak_process_rss_mib=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024)
summary['normalized_word_error_rate'] = summary['word_errors']/summary['reference_words']
summary['real_time_factor'] = summary['transcribe_seconds']/summary['audio_seconds']
report = dict(summary=summary, samples=results,
              limitations=['Read speech; not a 6–7-person meeting.',
                           'Not a sustained one-to-two-hour test.',
                           'Hebrew forced; no dedicated Hebrew/English code-switch evaluation.',
                           'Small convenience sample; not a model leaderboard result.',
                           'Does not evaluate summaries, speaker identities, or the portal pipeline.'])
(ROOT / ('results-' + LABEL + '.json')).write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf8')
print('SUMMARY', json.dumps(summary, ensure_ascii=False), flush=True)
