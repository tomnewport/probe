import argparse
import hashlib
import json
import math
import subprocess
import urllib.request
from pathlib import Path
from PIL import Image, ImageDraw

parser = argparse.ArgumentParser()
parser.add_argument('--number', type=int, required=True)
parser.add_argument('--root', required=True)
parser.add_argument('--sources', required=True)
args = parser.parse_args()
number = str(args.number).zfill(2)
root = Path(args.root).resolve() / number
root.mkdir(parents=True, exist_ok=True)
sources = json.loads(Path(args.sources).read_text())
source = root / 'source-video.mp4'
if not source.exists():
    with urllib.request.urlopen(sources[str(args.number)], timeout=90) as response:
        source.write_bytes(response.read())
def probe(path):
    return json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', str(path)]))
info = probe(source)
video = next(s for s in info['streams'] if s['codec_type'] == 'video')
duration = float(video.get('duration') or info['format']['duration'])
if video['width'] != video['height']:
    raise ValueError('Video is not square')
timing = json.loads((root / 'audio/timing.json').read_text())
if timing['durationSeconds'] > duration + 0.15:
    raise ValueError('Rendered video would truncate the original dialogue')
final = root / 'video.mp4'
subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-i', str(source), '-i', str(root / 'audio/dialogue-master.wav'), '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-ar', '24000', '-ac', '1', '-af', 'apad', '-t', str(duration), '-metadata:s:a:0', 'language=deu', '-movflags', '+faststart', '-y', str(final)], check=True)
checks = probe(final)
v = next(s for s in checks['streams'] if s['codec_type'] == 'video')
a = next(s for s in checks['streams'] if s['codec_type'] == 'audio')
if v['width'] != v['height'] or v['codec_name'] != 'h264' or a['codec_name'] != 'aac' or a['channels'] != 1:
    raise ValueError('Final format check failed')
binary = final.read_bytes()
record = {'number': args.number, 'file': str(final), 'bytes': len(binary), 'gitBlobSha': hashlib.sha1(b'blob ' + str(len(binary)).encode() + b'\0' + binary).hexdigest(), 'width': v['width'], 'height': v['height'], 'durationSeconds': float(checks['format']['duration']), 'videoCodec': v['codec_name'], 'audioCodec': a['codec_name'], 'sampleRate': int(a['sample_rate']), 'channels': a['channels'], 'audioSource': 'Original assigned GCP dialogue, normalized with project settings; generated soundtrack replaced', 'encoding': 'H.264 CRF20 slow, yuv420p, AAC96k mono24k, faststart'}
(root / 'checks.json').write_text(json.dumps(record, indent=2) + '\n')
times = sorted(set([0.5, max(0.5, duration - 0.5)] + [(turn['startSeconds'] + turn['endSeconds']) / 2 for turn in timing['dialogue']]))
cols = min(4, len(times))
rows = math.ceil(len(times) / cols)
board = Image.new('RGB', (cols * 240, rows * 270), '#f4eee5')
draw = ImageDraw.Draw(board)
frames = root / 'review-frames'
frames.mkdir(exist_ok=True)
for index, moment in enumerate(times):
    path = frames / (str(index) + '.png')
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-ss', str(moment), '-i', str(final), '-frames:v', '1', '-vf', 'scale=240:240', '-y', str(path)], check=True)
    x, y = (index % cols) * 240, (index // cols) * 270
    board.paste(Image.open(path).convert('RGB'), (x, y))
    draw.text((x + 6, y + 246), 'Post ' + number + ' / ' + str(round(moment, 2)) + ' s', fill='#222222')
board.save(root / 'review.jpg', quality=92)
print(json.dumps(record))
