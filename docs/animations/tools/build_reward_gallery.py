#!/usr/bin/env python3
"""Build a review gallery for an additional full-backdrop reward batch.

Usage: build_reward_gallery.py BATCH_JSON OUTPUT_DIRECTORY
Run finish_scenes.py first and author OUTPUT_DIRECTORY/review.json against the
selected task IDs. Existing batches and their reviews are never overwritten.
"""
import argparse
from collections import Counter
import hashlib
import html
import json
from pathlib import Path
import subprocess

from PIL import Image, ImageDraw, ImageFont

NAMES = {'mira': 'Mira', 'ben': 'Ben', 'maestra-vera': 'Maestra Vera',
         'toni': 'Toni', 'alex': 'Alex', 'nico': 'Nico', 'ines': 'Ines',
         'karl': 'Karl', 'frau-klose': 'Frau Klose', 'herr-berger': 'Herr Berger',
         'costume-designer': 'Costume designer'}


def write_json(path, data):
    path.write_text(json.dumps(data, indent=2) + '\n')


def load_records(batch, out):
    reviews = json.loads((out / 'review.json').read_text())
    reviewed = {r['id']: r for r in reviews['scenes']}
    records = []
    for scene in batch['scenes']:
        record = json.loads((out / (scene['id'] + '.json')).read_text())
        review = reviewed[scene['id']]
        assert record['sourceTaskId'] == scene['sourceTaskId'] == review['sourceTaskId']
        for field, digest in [('video', 'webmSha256'), ('compatibleVideo', 'mp4Sha256'),
                              ('poster', 'posterSha256'), ('keyframe', 'keyframeSha256')]:
            assert hashlib.sha256((out / record[field]).read_bytes()).hexdigest() == record['hashes'][digest]
        assert record['durationMs'] == 3000 and record['frameCount'] == 72
        assert not record['audio'] and not record['transparentBackground']
        assert len(record['characters']) == 2
        assert {c['role'] for c in record['characters']} == {'actor', 'reactor'}
        record['observedAction'] = review['observed']
        record['review'].update(method=reviews['method'], castAndSetting=review['castAndSetting'],
                                mouths=review['mouths'], physicalStory=review['story'],
                                notes=review['notes'], userPlaybackAndStyle='pending')
        record['productionStatus'] = ('needs_revision' if review['story'] == 'needs_revision'
                                      or review['mouths'] == 'needs_revision' else 'rendered_needs_review')
        record['runtimeApproved'] = False
        write_json(out / (scene['id'] + '.json'), record)
        scene.update(status=record['productionStatus'], observedAction=record['observedAction'],
                     review=record['review'], delivery={k: record[k] for k in
                     ['video', 'compatibleVideo', 'poster', 'keyframe', 'durationMs', 'width', 'height', 'fps', 'frameCount']})
        records.append(record)
    assert Counter(r['mood'] for r in records) == batch['counts']
    assert len({r['id'] for r in records}) == len(records)
    return records


def make_preview(records, mood, out):
    group = [r for r in records if r['mood'] == mood]
    assert 1 <= len(group) <= 5
    rows = (len(group) + 1) // 2
    size = (960, 40 + rows * 310)
    width, height, stride = 480, 270, 480 * 270 * 3
    font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 16)
    small = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 14)
    sources = []
    for r in group:
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(out / r['compatibleVideo']),
                              '-vf', 'fps=8,scale=480:270', '-frames:v', '24',
                              '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
                             capture_output=True, check=True).stdout
        assert len(raw) == stride * 24
        sources.append(raw)
    frames = []
    for i in range(24):
        frame = Image.new('RGB', size, '#fff6e7')
        draw = ImageDraw.Draw(frame)
        draw.text((16, 12), 'PROBE · More ' + mood + ' scenes · Three seconds each', font=font, fill='#263238')
        for n, (r, raw) in enumerate(zip(group, sources)):
            x, y = n % 2 * width, 40 + n // 2 * 310
            frame.paste(Image.frombytes('RGB', (width, height), raw[i * stride:(i + 1) * stride]), (x, y))
            draw.text((x + 12, y + 277), r['title'], font=small, fill='#263238')
        for n, line in enumerate([str(len(group)) + ' new ' + mood + ' scenes.', 'Full theatrical backdrops.',
                                  'Silent, 1280 × 720, 24 fps.', 'Preview repeats; individual clips play once.',
                                  'Review candidates for Probe.']):
            draw.text((500, 40 + (rows - 1) * 310 + 50 + n * 30), line, font=small, fill='#263238')
        frames.append(frame)
    canvas = Image.new('RGB', (size[0], size[1] * 2))
    canvas.paste(frames[0], (0, 0)); canvas.paste(frames[-1], (0, size[1]))
    palette = canvas.quantize(colors=128, method=Image.Quantize.MEDIANCUT)
    indexed = [f.quantize(palette=palette, dither=Image.Dither.NONE) for f in frames]
    path = out / (mood + '-preview.gif')
    indexed[0].save(path, save_all=True, append_images=indexed[1:], duration=[120, 130] * 12,
                    loop=0, optimize=True, disposal=1)
    with Image.open(path) as result:
        duration = 0
        for i in range(result.n_frames):
            result.seek(i); duration += result.info['duration']
        assert duration == 3000


def make_gallery(records, out):
    cards = []
    for r in records:
        cast = NAMES[r['actor']] + ' and ' + NAMES[r['reactor']]
        if r.get('opera'):
            cast += ' · ' + r['opera']
        notes = ' '.join(r['review']['notes'])
        status = 'Needs revision' if r['productionStatus'] == 'needs_revision' else 'Review candidate'
        cards.append(f'''<article data-mood="{r['mood']}" id="{r['id']}">
<h2>{html.escape(r['title'])}</h2><p class="cast">{html.escape(cast)} · {r['mood']}</p>
<video controls muted playsinline preload="none" poster="{r['poster']}" aria-label="{html.escape(r['title'], quote=True)}">
<source src="{r['video']}" type="video/webm"><source src="{r['compatibleVideo']}" type="video/mp4"></video>
<p>{html.escape(r['observedAction'])}</p><p class="note">{html.escape(status + '. ' + notes)}</p>
<nav aria-label="Downloads for {html.escape(r['title'], quote=True)}"><a download href="{r['video']}">WebM</a>
<a download href="{r['compatibleVideo']}">MP4</a><a href="{r['id']}.json">Metadata</a></nav></article>''')
    page = '''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Probe · More reward scenes</title><style>
:root{font-family:system-ui,sans-serif;color:#263238;background:#fff6e7;color-scheme:light;font-size:16px}
body{max-width:1440px;margin:auto;padding:32px}h1{font-size:2rem;margin:0 0 12px}header p{max-width:880px;line-height:1.6}
.tools{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:28px 0}button,select{font:inherit;padding:10px 14px;border:1px solid #758481;border-radius:7px;background:white;color:#263238}
button{cursor:pointer}button[aria-pressed=true]{background:#176f69;color:white}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,400px),1fr));gap:22px}
article{background:white;border:1px solid #d2d3cb;border-radius:12px;padding:18px;scroll-margin-top:20px}[hidden]{display:none!important}
h2{font-size:1.3rem;margin:0 0 8px}.cast,.note,nav{font-size:.9rem;line-height:1.5}.cast{margin:0 0 12px}.note{color:#526263}
video{display:block;width:100%;aspect-ratio:16/9;border-radius:7px;background:#263238}article p{line-height:1.5}nav{display:flex;gap:20px;flex-wrap:wrap}
a{color:#176f69}a:focus-visible,button:focus-visible,select:focus-visible,video:focus-visible{outline:3px solid #d47d18;outline-offset:3px}
@media(max-width:480px){body{padding:16px}.tools{gap:8px}button{padding:9px 11px}}
</style><header><h1>More reward scenes</h1><p>Ten new three-second moving illustrations for Probe: five triumphant and five comedic, including the horned helmet, the stage-snack thought bubble and Ben's very relaxed quick change.</p>
<p>Plus three extravagant stage scenes from Die Zauberflöte, Die Walküre and Lohengrin, with our cast in costume.</p>
<p>Full backdrops · Two principal characters · Silent · Plays once. These are review candidates; complete playback and style acceptance remain pending.</p>
<p><a href="https://github.com/tomnewport/probe/tree/main/docs/animations/candidates/scenes">Earlier scene batch</a> · <a href="triumphant-preview.gif">Triumphant overview</a> · <a href="comedic-preview.gif">Comedic overview</a> · <a href="dramatic-preview.gif">Opera overview</a></p></header>
<div class="tools" aria-label="Playback controls"><button type="button" data-filter="all" aria-pressed="true">All thirteen</button><button type="button" data-filter="triumphant" aria-pressed="false">Five triumphant</button><button type="button" data-filter="comedic" aria-pressed="false">Five comedic</button><button type="button" data-filter="dramatic" aria-pressed="false">Three operatic</button>
<label>Speed <select id="speed"><option value="1">Normal</option><option value="0.5">Half speed</option><option value="0.25">Quarter speed</option></select></label><button type="button" id="pause">Pause all</button></div>
<main class="grid">''' + '\n'.join(cards) + '''</main><script>
const videos=[...document.querySelectorAll('video')];
document.querySelectorAll('[data-filter]').forEach(button=>button.addEventListener('click',()=>{
 document.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
 document.querySelectorAll('article').forEach(card=>{card.hidden=button.dataset.filter!=='all'&&card.dataset.mood!==button.dataset.filter;if(card.hidden)card.querySelector('video').pause()});
}));
document.querySelector('#speed').addEventListener('change',event=>videos.forEach(video=>video.playbackRate=Number(event.target.value)));
document.querySelector('#pause').addEventListener('click',()=>videos.forEach(video=>video.pause()));
</script></html>'''
    (out / 'index.html').write_text(page)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('batch', type=Path); parser.add_argument('out', type=Path)
    args = parser.parse_args()
    batch = json.loads(args.batch.read_text())
    records = load_records(batch, args.out)
    for mood in batch['counts']:
        make_preview(records, mood, args.out)
    make_gallery(records, args.out)
    write_json(args.out / 'batch.json', {'schemaVersion': 1, 'family': 'scene',
               'batchId': batch['batchId'], 'counts': batch['counts'], 'runtimeApproved': False,
               'durationMs': 3000, 'audio': False, 'transparentBackground': False, 'scenes': records})
    batch.update(status='rendered_needs_review', sourceGeneration='complete', finishing='complete',
                 gallery='candidates/' + args.out.name + '/index.html',
                 reviewIndex='candidates/' + args.out.name + '/review.json')
    write_json(args.batch, batch)
    lines = ['# More three-second reward scenes', '',
             'Five new triumphant, five new comedic and three dramatic opera full-backdrop moving illustrations. '
             'The earlier batch is retained. Open [the gallery](index.html) for normal, half-speed '
             'or quarter-speed playback and downloads.', '',
             'Every scene has silent 1280 × 720, 24 fps, three-second WebM and MP4 exports, '
             'an opaque PNG poster, opening frame and production metadata. '
             'All remain review candidates outside the app runtime.', '',
             '| Scene | Principal pair | Mood | Downloads |', '| --- | --- | --- | --- |']
    for r in records:
        lines.append('| ' + r['title'] + ' | ' + NAMES[r['actor']] + ' and ' + NAMES[r['reactor']] +
                     ' | ' + r['mood'] + ' | [WebM](' + r['video'] + ') · [MP4](' + r['compatibleVideo'] + ') |')
    lines += ['', 'The costume designer is an anonymous guest wardrobe professional, not a replacement '
              'for Nico or a new speaking member of the canonical cast. The stage-snack scene '
              'explicitly uses the requested thought bubble; its miniature Alex is an imagined inset.', '',
              '[Review details](review.json) record the selected generation tasks, observed actions '
              'and any variations. Complete playback/style acceptance is pending. '
              'The GIF overviews repeat for review; individual delivery clips play once.', '']
    (args.out / 'README.md').write_text('\n'.join(lines))
    print('PASS:', len(records), 'scenes, mood counts, media hashes, cast roles and gallery links checked')


if __name__ == '__main__':
    main()
