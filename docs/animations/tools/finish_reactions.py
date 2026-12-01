#!/usr/bin/env python3
"""Finish Probe's common reactions and corrected signatures.

Usage: finish_reactions.py INPUT_ROOT OUTPUT_ROOT BATCH_JSON
INPUT_ROOT/<reaction-id>/source.mp4 contains the untouched generated video.
Requires ffmpeg, ffprobe, Pillow, NumPy and SciPy, as finish_signatures.py does.
Only whole-frame scale/placement, a pale rim and separate particles are added.
The actual acting, mouth contours and loop seams still require visual review.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

from finish_signatures import decode, ICONS, INK, RIM, EFFECTS as SIGNATURE_EFFECTS

SIZE, FPS, FRAMES = 512, 24, 24
EFFECTS = {
    'approval': [('heart', 424, 206, .35, .55, 4, -45, 34),
                 ('heart', 455, 166, .44, .50, -4, -35, 27)],
    'disapproval': [],
    'time_ticking': [('clock', 420, 202, .20, .43, 4, -28, 33),
                     ('clock', 454, 161, .43, .43, -4, -26, 28)],
    'teaching': [('bulb', 451, 117, .24, .55, 0, -25, 39)],
}


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def clock_icon():
    im = Image.new('RGBA', (256, 256))
    d = ImageDraw.Draw(im)
    d.ellipse((28, 28, 228, 228), fill='#f4bf42', outline=INK, width=12)
    d.line([(128, 66), (128, 130), (176, 156)], fill=INK, width=13, joint='curve')
    rim = Image.new('RGBA', im.size, RIM)
    rim.putalpha(im.getchannel('A').filter(ImageFilter.MaxFilter(15)))
    rim.alpha_composite(im)
    return rim


REACTION_ICONS = dict(ICONS, clock=clock_icon())


def reaction_matte(rgb):
    # The signature matte's broad neutral range can flood through charcoal hair.
    # Match the actual pale corner backdrop instead, retaining dark neutral ink.
    corners = np.concatenate([rgb[:12,:12].reshape(-1,3), rgb[:12,-12:].reshape(-1,3),
                              rgb[-12:,:12].reshape(-1,3), rgb[-12:,-12:].reshape(-1,3)])
    backdrop = np.median(corners.astype(float), axis=0)
    luminance = rgb.mean(axis=2)
    spread = np.ptp(rgb.astype(np.int16), axis=2)
    neutral = (spread < 35) & (luminance > max(100, backdrop.mean()-48))
    seeds = np.zeros(neutral.shape, bool)
    seeds[[0,-1],:] = neutral[[0,-1],:]
    seeds[:,[0,-1]] = neutral[:,[0,-1]]
    background = ndimage.binary_propagation(seeds, mask=neutral)
    foreground = ~background
    labels, _ = ndimage.label(foreground)
    counts = np.bincount(labels.ravel())
    foreground &= counts[labels] > 50
    alpha = Image.fromarray((foreground*255).astype('uint8')).filter(ImageFilter.GaussianBlur(.45))
    result = Image.fromarray(rgb).convert('RGBA')
    result.putalpha(alpha)
    return result


def effects_for(reaction):
    if reaction['intent']=='signature':
        return SIGNATURE_EFFECTS[reaction['characterId']]
    return EFFECTS[reaction['intent']]


def add_particles(frame, effects, t):
    for kind, x, y, start, duration, dx, dy, size in effects:
        p = (t-start)/duration
        if not 0 <= p <= 1:
            continue
        opacity = min(1, p/.14, (1-p)/.28)
        px = max(1, round(size*(.65+.35*min(1, p/.18))))
        sprite = REACTION_ICONS[kind].resize((px, px), Image.Resampling.LANCZOS)
        sprite.putalpha(sprite.getchannel('A').point(lambda a: round(a*opacity)))
        frame.alpha_composite(sprite, (round(x+dx*p-px/2), round(y+dy*p-px/2)))


def encode(frames, destination):
    subprocess.run([
        'ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba',
        '-s', f'{SIZE}x{SIZE}', '-r', str(FPS), '-i', '-', '-an',
        '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-crf', '24', '-b:v', '0',
        '-deadline', 'good', '-cpu-used', '3', '-row-mt', '1', '-threads', '2', '-auto-alt-ref', '0',
        '-metadata:s:v:0', 'alpha_mode=1', str(destination)
    ], input=b''.join(f.tobytes() for f in frames), check=True)


def finish(reaction, source, output_root):
    rgb, info = decode(source)
    indices = np.asarray(reaction.get('sourceFrameIndices',
        np.linspace(0, len(rgb)-1, FRAMES).round().astype(int)),dtype=int)
    if len(indices)!=FRAMES or indices.min()<0 or indices.max()>=len(rgb):
        raise ValueError(f'{reaction["id"]}: invalid whole-frame timing selection')
    cutouts = [reaction_matte(rgb[i]) for i in indices]
    boxes = [im.getchannel('A').getbbox() for im in cutouts]
    if not all(boxes):
        raise ValueError(f'{reaction["id"]}: empty matte frame')
    box = (min(b[0] for b in boxes), min(b[1] for b in boxes),
           max(b[2] for b in boxes), max(b[3] for b in boxes))
    width, height = box[2]-box[0], box[3]-box[1]
    scale = min(390/height, 400/width)
    target = (round(width*scale), round(height*scale))
    right_aligned = reaction['intent'] == 'teaching'
    offset = ((472-target[0]) if right_aligned else (SIZE-target[0])//2,
              460-target[1])
    frames = []
    effects = effects_for(reaction)
    for i, cutout in enumerate(cutouts):
        character = cutout.crop(box).resize(target, Image.Resampling.LANCZOS)
        stage = Image.new('RGBA', (SIZE, SIZE))
        stage.alpha_composite(character, offset)
        rim = Image.new('RGBA', stage.size, RIM)
        rim.putalpha(stage.getchannel('A').filter(ImageFilter.MaxFilter(5)))
        rim.alpha_composite(stage)
        add_particles(rim, effects, i/FPS)
        frames.append(rim)
    output_root.mkdir(parents=True, exist_ok=True)
    video = output_root/(reaction.get('outputBasename',reaction['id'])+'.webm')
    poster = video.with_suffix('.png')
    encode(frames, video)
    frames[reaction.get('posterFrameIndex',18)].save(poster,optimize=True)
    metadata = {k: reaction[k] for k in ['id', 'characterId', 'intent', 'loop',
                'sourceTaskId', 'referenceUrl', 'promptText', 'action', 'particleCue']}
    for key in ['keyframeTaskId', 'keyframePrompt', 'previousRenderTaskIds',
                'previousRenderNotes', 'bodyEnergy', 'name', 'keyframeReview',
                'previousKeyframeTaskIds', 'keyframeCorrectionPrompt']:
        if key in reaction:
            metadata[key] = reaction[key]
    metadata.update(
        family='reaction', productionStatus='rendered_needs_review', runtimeApproved=False,
        width=SIZE, height=SIZE, fps=FPS, frameCount=FRAMES, durationMs=1000,
        transparentBackground=True, audio=False,
        mouthPlan=reaction.get('mouthPlan',{'mode': 'held_closed', 'independentLipMotion': False,
                   'independentJawMotion': False, 'holdMs': [0, 1000]}),
        video=video.name, poster=poster.name,
        source={'durationSeconds': float(info['format']['duration']),
                'frameCount': len(rgb), 'sha256': sha(source),
                'nativeAudio': any(s['codec_type']=='audio' for s in info['streams']),
                'nativeAudioDiscarded': True},
        finishing={'method': 'edge-connected-adaptive-neutral-background-v1',
                   'characterPixelDeformation': False, 'mouthPixelsRedrawn': False,
                   'timing': reaction.get('sourceFrameOrder','24 samples across the complete source, including the final frame'),
                   'sourceFrameIndices': indices.tolist(),
                   'scale': scale, 'sourceUnionBox': box, 'targetSize': target,
                   'offset': offset, 'particleLayer': effects},
        review={'format': 'pending', 'mouths': 'pending', 'gesture': 'pending',
                'loopSeam': 'pending' if reaction['loop'] else 'not_applicable',
                'smallSizeAndAlpha': 'pending', 'userPlaybackAndStyle': 'pending',
                'notes': []},
        hashes={'webmSha256': sha(video), 'posterSha256': sha(poster)})
    if right_aligned:
        metadata.update(screenAnchor='bottom_right', gestureDirection='viewer_upper_left',
                        contentSpace='above and to the left of the character')
    video.with_suffix('.json').write_text(json.dumps(metadata, indent=2)+'\n')
    return frames, metadata


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input_root', type=Path)
    parser.add_argument('output_root', type=Path)
    parser.add_argument('batch', type=Path)
    args = parser.parse_args()
    data = json.loads(args.batch.read_text())
    for reaction in data['reactions']:
        _, metadata = finish(reaction, args.input_root/reaction['id']/'source.mp4',
                             args.output_root)
        print(reaction['id'], metadata['hashes']['webmSha256'], flush=True)


if __name__ == '__main__':
    main()
