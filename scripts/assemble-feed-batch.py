import argparse
import concurrent.futures
import json
import math
import re
import subprocess
import urllib.request
import wave
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('--ref', required=True)
parser.add_argument('--output', required=True)
parser.add_argument('--posts', default='2-20')
args = parser.parse_args()
if not re.fullmatch(r'[0-9a-f]{40}', args.ref):
    raise SystemExit('Use a pinned Git commit')
root = Path.cwd()
out_root = Path(args.output).resolve()
data = json.loads((root / 'docs/feed/posts-001-020.json').read_text())
cast = json.loads((root / 'docs/feed/cast-registry.json').read_text())['cast']
expected = {c['id']: c['voice'] for c in cast}
numbers = set()
for part in args.posts.split(','):
    ends = [int(x) for x in part.split('-')]
    numbers.update(range(ends[0], ends[-1] + 1))
posts = [p for p in data['posts'] if p['number'] in numbers]

def assemble(post):
    number = str(post['number']).zfill(2)
    out = out_root / number / 'audio'
    out.mkdir(parents=True, exist_ok=True)
    base = 'https://raw.githubusercontent.com/tomnewport/probe/' + args.ref + '/' + post['basePath'] + '/audio/'
    def download(name):
        with urllib.request.urlopen(base + name, timeout=60) as response:
            content = response.read()
        (out / name).write_bytes(content)
        return content
    manifest = json.loads(download('manifest.json'))
    if [(t['characterId'], t['de']) for t in manifest['dialogue']] != [(t['characterId'], t['de']) for t in post['lines']]:
        raise ValueError('Dialogue differs from the authored post ' + number)
    rate = None
    pcm = []
    timeline = []
    cursor = 0.35
    for index, turn in enumerate(manifest['dialogue']):
        if turn['voice']['name'] != expected[turn['characterId']]:
            raise ValueError('Incorrect cast voice in post ' + number)
        filename = turn['file']
        if not re.fullmatch(r'\d{2}-[a-z-]+\.wav', filename):
            raise ValueError('Invalid WAV filename')
        download(filename)
        with wave.open(str(out / filename), 'rb') as reader:
            if reader.getnchannels() != 1 or reader.getsampwidth() != 2 or reader.getcomptype() != 'NONE':
                raise ValueError('Expected mono LINEAR16')
            if rate is None:
                rate = reader.getframerate()
                pcm.append(b'\0' * (round(0.35 * rate) * 2))
            if reader.getframerate() != rate:
                raise ValueError('Sample rates differ')
            audio = reader.readframes(reader.getnframes())
        seconds = len(audio) / (2 * rate)
        timeline.append({**turn, 'startSeconds': cursor, 'endSeconds': cursor + seconds})
        gap = 0.65 if index == len(manifest['dialogue']) - 1 else 0.30
        pcm.extend([audio, b'\0' * (round(gap * rate) * 2)])
        cursor += seconds + gap
    master = out / 'dialogue.wav'
    with wave.open(str(master), 'wb') as writer:
        writer.setnchannels(1)
        writer.setsampwidth(2)
        writer.setframerate(rate)
        writer.writeframes(b''.join(pcm))
    duration = sum(len(b) for b in pcm) / (2 * rate)
    video_seconds = max(4, math.ceil(duration))
    if video_seconds > 30:
        raise ValueError('Split or edit the dialogue before rendering post ' + number)
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-i', str(master), '-af', 'loudnorm=I=-16:TP=-2:LRA=11', '-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le', '-y', str(out / 'dialogue-master.wav')], check=True)
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-i', str(master), '-ar', '24000', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '48k', '-y', str(out / 'dialogue.mp3')], check=True)
    timing = {'id': post['id'], 'number': post['number'], 'sourceCommit': args.ref, 'durationSeconds': duration, 'videoDurationSeconds': video_seconds, 'sampleRate': rate, 'ratio': '1:1', 'dialogue': timeline, 'audioSource': 'Original assigned GCP voices; no voice substitution'}
    (out / 'timing.json').write_text(json.dumps(timing, ensure_ascii=False, indent=2) + '\n')
    return {'number': post['number'], 'duration': duration, 'videoDuration': video_seconds, 'estimatedRunwayCredits': 20 + 30 * video_seconds}

with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
    results = sorted(pool.map(assemble, posts), key=lambda r: r['number'])
out_root.mkdir(parents=True, exist_ok=True)
(out_root / 'audio-plan.json').write_text(json.dumps({'sourceCommit': args.ref, 'posts': results}, indent=2) + '\n')
print(json.dumps({'sourceCommit': args.ref, 'posts': results}))
