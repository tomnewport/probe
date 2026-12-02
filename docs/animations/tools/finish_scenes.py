#!/usr/bin/env python3
"""Export generated full-scene rewards without deforming character pixels.

Requires ffmpeg/ffprobe and the Pillow, NumPy and SciPy dependencies used by
finish_signatures.py, whose flat particle symbols are shared here.
Usage: finish_scenes.py INPUT_ROOT OUTPUT_ROOT BATCH_JSON
INPUT_ROOT/<scene-id>/source.mp4 is the original generated clip.
Keep original source files outside the public/runtime asset registry.
"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import subprocess
import sys

from PIL import Image

sys.dont_write_bytecode = True
from finish_signatures import ICONS

WIDTH, HEIGHT, FPS, FRAME_COUNT = 1280, 720, 24, 72
EFFECTS = {
    'rehearsal-vera-mira-001': [('note', .42, .34, 1.05, .65, .015, -.10, 34),
                              ('note', .49, .29, 1.20, .65, .010, -.08, 28)],
    'technical-alex-ines-001': [('bolt', .20, .49, 1.20, .60, -.010, -.09, 36),
                               ('bolt', .25, .43, 1.33, .60, .005, -.07, 28)],
    'dressing-room-toni-mira-001': [('heart', .50, .43, 1.95, .65, .008, -.10, 36),
                                   ('heart', .55, .34, 2.10, .60, .010, -.08, 28)],
    'stage-door-karl-vera-001': [('glint', .46, .57, 1.10, .55, .005, -.04, 30),
                                ('glint', .52, .52, 1.25, .55, .005, -.04, 23)],
    'balcony-klose-berger-001': [('heart', .85, .58, 2.00, .65, .010, -.10, 34),
                                ('heart', .89, .49, 2.15, .60, .005, -.08, 27)],
}


def probe(path):
    return json.loads(subprocess.run(
        ['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', str(path)],
        capture_output=True, text=True, check=True).stdout)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def add_particles(frame, effects, t):
    result = frame.convert('RGBA')
    for kind, x, y, start, duration, dx, dy, size in effects:
        progress = (t-start)/duration
        if not 0 <= progress <= 1:
            continue
        opacity = min(1, progress/.14, (1-progress)/.28)
        pixels = max(1, round(size*(.65+.35*min(1, progress/.18))))
        sprite = ICONS[kind].resize((pixels, pixels), Image.Resampling.LANCZOS)
        sprite.putalpha(sprite.getchannel('A').point(lambda a: round(a*opacity)))
        result.alpha_composite(sprite, (round(WIDTH*(x+dx*progress)-pixels/2),
                                        round(HEIGHT*(y+dy*progress)-pixels/2)))
    return result.convert('RGB')


def encoder(path, codec):
    common = ['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
              '-s', f'{WIDTH}x{HEIGHT}', '-r', str(FPS), '-i', '-', '-an']
    if codec == 'webm':
        options = ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuv420p', '-crf', '32', '-b:v', '0',
                   '-deadline', 'good', '-cpu-used', '5', '-row-mt', '1', '-threads', '4']
    else:
        options = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24',
                   '-preset', 'veryfast', '-threads', '2', '-movflags', '+faststart']
    return subprocess.Popen(common+options+[str(path)], stdin=subprocess.PIPE, stderr=subprocess.PIPE)


def finish(scene, input_root, output_root):
    scene_id = scene['id']
    source = input_root/scene_id/'source.mp4'
    info = probe(source)
    video_stream = next(s for s in info['streams'] if s['codec_type'] == 'video')
    source_duration = float(info['format']['duration'])
    assert source_duration >= 2.95, (scene_id, source_duration)
    source_had_audio = any(s['codec_type'] == 'audio' for s in info['streams'])
    webm = output_root/(scene_id+'.webm')
    mp4 = output_root/(scene_id+'.mp4')
    poster = output_root/(scene_id+'-poster.png')
    keyframe = output_root/(scene_id+'-keyframe.png')
    output_root.mkdir(parents=True, exist_ok=True)
    effects = scene.get('particleEffects', EFFECTS.get(scene_id, []))
    motion_end_ms = scene.get('motionEndMs', 3000)
    assert 0 < motion_end_ms <= 3000, (scene_id, motion_end_ms)
    reader = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', str(source),
                               '-t', str(motion_end_ms / 1000),
                               '-vf', f'fps={FPS},scale={WIDTH}:{HEIGHT}:flags=lanczos',
                               '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    encoders = [encoder(webm, 'webm'), encoder(mp4, 'mp4')]
    bytes_per_frame = WIDTH*HEIGHT*3
    last = None
    padded = 0
    try:
        for index in range(FRAME_COUNT):
            data = reader.stdout.read(bytes_per_frame)
            if len(data) == bytes_per_frame:
                last = Image.frombytes('RGB', (WIDTH, HEIGHT), data)
            elif last is not None and not data:
                padded += 1
            else:
                raise RuntimeError(f'{scene_id}: incomplete input frame {index}')
            frame = add_particles(last, effects, index/FPS)
            if index == 60:
                frame.resize((960, 540), Image.Resampling.LANCZOS).save(poster, optimize=True)
            encoded = frame.tobytes()
            for proc in encoders:
                proc.stdin.write(encoded)
    finally:
        reader.stdout.close()
        reader_error = reader.stderr.read().decode()
        reader.wait()
        for proc in encoders:
            proc.stdin.close()
    if reader.returncode:
        raise RuntimeError(reader_error)
    for proc in encoders:
        error = proc.stderr.read().decode()
        if proc.wait():
            raise RuntimeError(error)
    for path in [webm, mp4]:
        result = probe(path)
        assert len(result['streams']) == 1, (scene_id, 'unexpected audio')
        assert abs(float(result['format']['duration'])-3) < .002, (scene_id, result['format'])
        stream = result['streams'][0]
        assert (stream['width'], stream['height']) == (WIDTH, HEIGHT)
        assert stream['avg_frame_rate'] == '24/1', (scene_id, stream['avg_frame_rate'])
        assert stream['codec_name'] == ('vp9' if path == webm else 'h264')
    metadata = {k: scene[k] for k in ['id', 'title', 'family', 'mood', 'setting', 'characters',
                                     'actor', 'reactor', 'action', 'extras', 'keyframeTaskId',
                                     'keyframeModel', 'keyframeEdit', 'sourceTaskId', 'motionModel',
                                     'motionBrief', 'previousRenderTaskIds', 'guestCast',
                                     'opera', 'composer', 'roles', 'keyframeGeneration'] if k in scene}
    metadata.update(family='scene', productionStatus='rendered_needs_review', runtimeApproved=False,
                    durationMs=3000, width=WIDTH, height=HEIGHT, fps=FPS, frameCount=FRAME_COUNT,
                    transparentBackground=False, audio=False, loop=False,
                    video=webm.name, compatibleVideo=mp4.name, poster=poster.name, keyframe=keyframe.name,
                    source={'durationSeconds': source_duration, 'width': video_stream['width'],
                            'height': video_stream['height'], 'nativeAudio': source_had_audio,
                            'nativeAudioDiscarded': True, 'sha256': sha(source)},
                    finishing={'characterPixelDeformation': False, 'cameraMotionAdded': False,
                               'timing': ('24 fps, first three seconds' if motion_end_ms == 3000
                                          else '24 fps; motion followed by a whole-frame final hold'),
                               'motionEndMs': motion_end_ms, 'paddedFrames': padded,
                               'particleLayer': [{'motif': e[0], 'x': e[1], 'y': e[2],
                                                  'startMs': round(e[3]*1000), 'durationMs': round(e[4]*1000)} for e in effects]},
                    review={'format': 'passed', 'castAndSetting': 'pending_frame_sequence_review',
                            'mouths': 'pending_frame_sequence_review', 'physicalStory': 'pending_frame_sequence_review',
                            'userPlaybackAndStyle': 'pending', 'notes': []},
                    hashes={'webmSha256': sha(webm), 'mp4Sha256': sha(mp4),
                            'posterSha256': sha(poster), 'keyframeSha256': sha(keyframe)})
    if scene.get('previousKeyframeTaskIds'):
        metadata['previousKeyframeTaskIds'] = scene['previousKeyframeTaskIds']
    if scene.get('opera'):
        metadata['operaReference'] = {'synopsisUrl': scene['source'],
                                     'casting': 'Newly designed visual house-cast pastiche'}
    metadata['characterReferences'] = scene.get('characterReferences', [
        {'characterId': c['characterId'],
         'url': 'https://raw.githubusercontent.com/tomnewport/probe/be2bc62b925f24e08bb57ec43f54c5442dff7d79/docs/characters/' + c['characterId'] + '-neutral.png'}
        for c in scene['characters']])
    webm.with_suffix('.json').write_text(json.dumps(metadata, indent=2)+'\n')
    print(scene_id, 'PASS: 3s, 24fps, silent WebM/MP4', webm.stat().st_size, mp4.stat().st_size, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input_root', type=Path)
    parser.add_argument('output_root', type=Path)
    parser.add_argument('batch', type=Path)
    args = parser.parse_args()
    batch = json.loads(args.batch.read_text())
    assert batch['scenes'] and len({s['id'] for s in batch['scenes']}) == len(batch['scenes'])
    assert Counter(s['mood'] for s in batch['scenes']) == batch['counts']
    for scene in batch['scenes']:
        finish(scene, args.input_root, args.output_root)


if __name__ == '__main__':
    main()
