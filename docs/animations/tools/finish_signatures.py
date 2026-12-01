#!/usr/bin/env python3
"""Finish generated flat-colour signatures; never deform character or mouth pixels.

Requires Python with Pillow, NumPy and SciPy, plus ffmpeg/ffprobe on PATH.
Usage: finish_signatures.py INPUT_ROOT OUTPUT_ROOT CHECKPOINT_JSON
INPUT_ROOT/<character-id>/source.mp4 must be the original generated frames.
The neutral, edge-connected backdrop is removed; enclosed greys/whites remain.
Then normalize whole-frame scale, add a pale rim and a small vector particle cue.
Review the result: this colour matte is specific to these neutral backdrops.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

SIZE, FPS, FRAMES = 512, 24, 24
INK, RIM = '#263238', '#fff6e7'
COLORS = {'note': '#18a49a', 'heart': '#f07163', 'bolt': '#f4bf42',
          'bulb': '#f4bf42', 'glint': '#f4bf42'}
EFFECTS = {
    'frau-klose': [('glint', 345, 240, .60, .32, 0, -12, 22)],
    'herr-berger': [('heart', 414, 280, .36, .52, 14, -75, 30),
                    ('heart', 445, 225, .45, .50, -8, -60, 24)],
    'alex': [('bolt', 423, 345, .42, .48, 12, -65, 35),
             ('bolt', 456, 300, .53, .42, -5, -45, 24)],
    'maestra-vera': [('note', 420, 270, .40, .55, 12, -80, 32),
                     ('note', 450, 210, .49, .48, -5, -60, 26)],
    'mira': [('note', 416, 280, .39, .56, 12, -80, 34),
             ('note', 449, 220, .45, .52, -4, -70, 27),
             ('note', 408, 170, .51, .45, 8, -55, 23)],
    'ben': [('note', 420, 295, .40, .55, 10, -75, 36),
            ('note', 452, 225, .47, .49, -4, -60, 29),
            ('note', 410, 175, .53, .43, 9, -55, 24)],
    'nico': [('bulb', 435, 160, .41, .55, 0, -40, 40),
             ('glint', 452, 215, .49, .42, 8, -36, 19),
             ('glint', 73, 255, .53, .40, -5, -30, 19)],
    'ines': [],
    'karl': [('glint', 145, 370, .44, .37, -6, -12, 22),
             ('glint', 111, 340, .57, .34, -7, -15, 17)],
    'toni': [('bulb', 430, 210, .48, .47, 0, -45, 37)]
}


def run(args, **kwargs):
    return subprocess.run(args, check=True, **kwargs)


def decode(path):
    info = json.loads(run(['ffprobe', '-v', 'error', '-show_streams',
                          '-show_format', '-of', 'json', str(path)],
                         capture_output=True, text=True).stdout)
    stream = next(s for s in info['streams'] if s['codec_type'] == 'video')
    w, h = stream['width'], stream['height']
    raw = run(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 'rawvideo',
               '-pix_fmt', 'rgb24', '-'], capture_output=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, h, w, 3), info


def matte(rgb):
    spread = np.ptp(rgb.astype(np.int16), axis=2)
    luminance = rgb.mean(axis=2)
    neutral = ((spread < 24) & (luminance > 55)) | ((spread < 65) & (luminance > 210))
    seeds = np.zeros(neutral.shape, bool)
    seeds[[0, -1], :] = neutral[[0, -1], :]
    seeds[:, [0, -1]] = neutral[:, [0, -1]]
    background = ndimage.binary_propagation(seeds, mask=neutral)
    foreground = ~background
    labels, _ = ndimage.label(foreground)
    counts = np.bincount(labels.ravel())
    foreground &= counts[labels] > 50
    alpha = Image.fromarray((foreground * 255).astype('uint8')).filter(
        ImageFilter.GaussianBlur(.45))
    result = Image.fromarray(rgb).convert('RGBA')
    result.putalpha(alpha)
    return result


def icon(kind):
    # Draw at 4x and downsample during compositing for clean flat-colour edges.
    im = Image.new('RGBA', (256, 256))
    d = ImageDraw.Draw(im)
    fill = COLORS[kind]
    if kind == 'note':
        d.line([(116, 180), (116, 44), (204, 68)], fill=INK, width=25)
        d.line([(116, 180), (116, 44), (204, 68)], fill=fill, width=13)
        d.ellipse((44, 157, 129, 217), fill=fill, outline=INK, width=8)
        d.polygon([(112, 40), (207, 64), (207, 109), (112, 83)], fill=fill)
        d.line([(112, 40), (207, 64), (207, 109), (112, 83), (112, 40)], fill=INK, width=8)
    elif kind == 'heart':
        points = []
        for t in np.linspace(0, 2 * math.pi, 140):
            x = 16 * math.sin(t) ** 3
            y = 13 * math.cos(t) - 5 * math.cos(2*t) - 2 * math.cos(3*t) - math.cos(4*t)
            points.append((128 + x*6, 115 - y*6))
        d.polygon(points, fill=fill)
        d.line(points + [points[0]], fill=INK, width=9, joint='curve')
    elif kind == 'bolt':
        points = [(142, 20), (55, 140), (115, 140), (97, 237), (207, 101), (143, 101)]
        d.polygon(points, fill=fill)
        d.line(points + [points[0]], fill=INK, width=9, joint='curve')
    elif kind == 'bulb':
        d.ellipse((55, 28, 201, 174), fill=fill, outline=INK, width=9)
        d.rounded_rectangle((94, 156, 162, 215), radius=10, fill=fill, outline=INK, width=9)
        d.line([(98, 185), (158, 185)], fill=INK, width=8)
        d.line([(113, 213), (143, 213)], fill=INK, width=9)
        d.line([(128, 157), (128, 126), (104, 102), (128, 115), (153, 101)], fill=INK, width=7)
    else:
        points = [(128, 20), (151, 102), (234, 128), (151, 151), (128, 234), (104, 151), (21, 128), (104, 103)]
        d.polygon(points, fill=fill)
        d.line(points + [points[0]], fill=INK, width=8, joint='curve')
    rim = Image.new('RGBA', im.size, RIM)
    rim.putalpha(im.getchannel('A').filter(ImageFilter.MaxFilter(15)))
    rim.alpha_composite(im)
    return rim


ICONS = {kind: icon(kind) for kind in COLORS}


def particles(frame, slug, t):
    for kind, x, y, start, duration, dx, dy, size in EFFECTS[slug]:
        p = (t - start) / duration
        if not 0 <= p <= 1:
            continue
        opacity = min(1, p / .14, (1-p) / .28)
        scale = .65 + .35 * min(1, p/.18)
        px = max(1, round(size * scale))
        sprite = ICONS[kind].resize((px, px), Image.Resampling.LANCZOS)
        sprite.putalpha(sprite.getchannel('A').point(lambda a: round(a * opacity)))
        frame.alpha_composite(sprite, (round(x + dx*p - px/2), round(y + dy*p - px/2)))


def finish(slug, src, dest):
    rgb, info = decode(src)
    indices = np.linspace(0, len(rgb)-1, FRAMES).round().astype(int)
    frames = [matte(rgb[i]) for i in indices]
    boxes = [f.getchannel('A').getbbox() for f in frames]
    box = (min(b[0] for b in boxes), min(b[1] for b in boxes),
           max(b[2] for b in boxes), max(b[3] for b in boxes))
    w, h = box[2]-box[0], box[3]-box[1]
    scale = min(390/h, 400/w)
    target = (round(w*scale), round(h*scale))
    offset = ((SIZE-target[0])//2, 460-target[1])
    output = []
    for i, frame in enumerate(frames):
        character = frame.crop(box).resize(target, Image.Resampling.LANCZOS)
        stage = Image.new('RGBA', (SIZE, SIZE))
        stage.alpha_composite(character, offset)
        rim = Image.new('RGBA', stage.size, RIM)
        rim.putalpha(stage.getchannel('A').filter(ImageFilter.MaxFilter(5)))
        rim.alpha_composite(stage)
        particles(rim, slug, i/FPS)
        output.append(rim)
    dest.parent.mkdir(parents=True, exist_ok=True)
    command = ['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba',
               '-s', f'{SIZE}x{SIZE}', '-r', str(FPS), '-i', '-', '-an',
               '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-crf', '24', '-b:v', '0',
               '-deadline', 'good', '-cpu-used', '3', '-row-mt', '1',
               '-auto-alt-ref', '0', '-metadata:s:v:0', 'alpha_mode=1', str(dest)]
    run(command, input=b''.join(f.tobytes() for f in output))
    output[12].save(dest.with_suffix('.png'))
    return output, {'sourceDurationSeconds': float(info['format']['duration']),
                    'sourceSha256': hashlib.sha256(src.read_bytes()).hexdigest(),
                    'outputSha256': hashlib.sha256(dest.read_bytes()).hexdigest(),
                    'width': SIZE, 'height': SIZE, 'fps': FPS, 'frameCount': FRAMES,
                    'durationMs': 1000, 'audio': False, 'transparentBackground': True,
                    'particleMotifs': [x[0] for x in EFFECTS[slug]],
                    'matting': 'edge-connected-neutral-background-v1',
                    'characterPixelDeformation': False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input_root', type=Path)
    parser.add_argument('output_root', type=Path)
    parser.add_argument('checkpoint', type=Path)
    args = parser.parse_args()
    data = json.loads(args.checkpoint.read_text())
    for character in data['characters']:
        slug = character['characterId']
        output = args.output_root / f'{slug}-signature.webm'
        _, meta = finish(slug, args.input_root/slug/'source.mp4', output)
        meta.update(characterId=slug, intent='signature', loop=False,
                    productionStatus='rendered_needs_review',
                    sourceTaskId=next(x['taskId'] for x in data['sources'] if x['characterId'] == slug),
                    alphaAttemptTaskId=next(x['taskId'] for x in data['alpha'] if x['characterId'] == slug),
                    alphaAttemptUsed=False)
        output.with_suffix('.json').write_text(json.dumps(meta, indent=2)+'\n')
        print(slug, output.stat().st_size, flush=True)


if __name__ == '__main__':
    main()
