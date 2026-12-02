#!/usr/bin/env python3
"""Build this batch's review gallery, GIF previews and cross-checked manifests.

Run after finish_scenes.py and after authoring review.json for the exact tasks.
Requires Pillow and ffmpeg/ffprobe. The assets remain outside the app runtime.
"""
import collections
import hashlib
import html
import json
from pathlib import Path
import subprocess

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT/'candidates/scenes'
NAMES = {'frau-klose':'Frau Klose','herr-berger':'Herr Berger','alex':'Alex',
         'maestra-vera':'Maestra Vera','mira':'Mira','ben':'Ben','nico':'Nico',
         'ines':'Ines','karl':'Karl','toni':'Toni'}


def read(path):
    return json.loads(path.read_text())


def write(path, data):
    path.write_text(json.dumps(data, indent=2)+'\n')


def checked_records(batch, reviews):
    records = []
    by_id = {r['id']:r for r in reviews['scenes']}
    for scene in batch['scenes']:
        record = read(OUT/(scene['id']+'.json'))
        reviewed = by_id[scene['id']]
        assert record['sourceTaskId'] == reviewed['sourceTaskId'] == scene['sourceTaskId']
        for field, hash_field in [('video','webmSha256'),('compatibleVideo','mp4Sha256'),
                                  ('poster','posterSha256'),('keyframe','keyframeSha256')]:
            path = OUT/record[field]
            assert hashlib.sha256(path.read_bytes()).hexdigest() == record['hashes'][hash_field], path
        record['observedAction'] = reviewed['observed']
        record['review'].update(method=reviews['method'], castAndSetting='sampled_frame_sequence_reviewed',
                                mouths=reviewed['mouths'], physicalStory=reviewed['story'],
                                userPlaybackAndStyle='pending', notes=reviewed['notes'])
        record['productionStatus'] = 'needs_revision' if reviewed['mouths']=='needs_revision' else 'rendered_needs_review'
        if scene.get('previousRenderTaskIds'):
            record['previousRenderTaskIds'] = scene['previousRenderTaskIds']
        record['runtimeApproved'] = False
        write(OUT/(scene['id']+'.json'), record)
        records.append(record)
    assert len(records) == 10 and len({r['id'] for r in records}) == 10
    assert collections.Counter(r['mood'] for r in records) == {'triumphant':5,'comedic':5}
    cast = collections.Counter(c['characterId'] for r in records for c in r['characters'])
    assert len(cast) == 10 and all(n==2 for n in cast.values()), cast
    assert all(len(r['characters'])==2 and {c['role'] for c in r['characters']}=={'actor','reactor'} for r in records)
    assert all(r['durationMs']==3000 and not r['audio'] and not r['transparentBackground'] for r in records)
    return records


def gif_preview(records, mood):
    group = [r for r in records if r['mood']==mood]
    tile_w, tile_h, row_h, header = 480, 270, 310, 40
    size = (960, 970)
    font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',16)
    small = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',13)
    sources = {}
    stride = tile_w*tile_h*3
    for r in group:
        raw = subprocess.run(['ffmpeg','-v','error','-i',str(OUT/r['compatibleVideo']),
                              '-vf','fps=8,scale=480:270','-frames:v','24',
                              '-f','rawvideo','-pix_fmt','rgb24','-'],capture_output=True,check=True).stdout
        assert len(raw) == 24*stride
        sources[r['id']] = raw
    frames = []
    for i in range(24):
        frame = Image.new('RGB',size,'#eee9e1');d = ImageDraw.Draw(frame)
        d.text((20,12),'PROBE · '+mood.title()+' reward scenes · 3-second review candidates',font=font,fill='#263238')
        for n,r in enumerate(group):
            x=(n%2)*tile_w;y=header+(n//2)*row_h
            raw=sources[r['id']][i*stride:(i+1)*stride]
            frame.paste(Image.frombytes('RGB',(tile_w,tile_h),raw),(x,y))
            label=r['title']+(' · Needs revision' if r['productionStatus']=='needs_revision' else '')
            d.text((x+12,y+276),label,font=small,fill='#944920' if r['productionStatus']=='needs_revision' else '#263238')
        x,y=500,header+2*row_h+50
        lines=['Five '+mood+' scenes.','Two principal characters per scene.','Every character appears twice in the full set.',
               'Preview loops for review; app clips play once.','All exports are silent.']
        if mood=='triumphant':lines+=['Technical cue: review Ines’s stern reaction.']
        else:lines+=['Fitting: Ben’s mouth needs correction.']
        for line in lines:d.text((x,y),line,font=small,fill='#263238');y+=28
        frames.append(frame)
    palette_canvas=Image.new('RGB',(size[0],size[1]*2))
    palette_canvas.paste(frames[0],(0,0));palette_canvas.paste(frames[-1],(0,size[1]))
    palette=palette_canvas.quantize(colors=128,method=Image.Quantize.MEDIANCUT)
    converted=[f.quantize(palette=palette,dither=Image.Dither.NONE) for f in frames]
    path=OUT/(mood+'-preview.gif')
    converted[0].save(path,save_all=True,append_images=converted[1:],duration=[120,130]*12,
                      loop=0,optimize=True,disposal=1)
    preview=Image.open(path)
    total=0
    for i in range(preview.n_frames):preview.seek(i);total+=preview.info['duration']
    assert total==3000 and preview.info.get('loop')==0
    print(path.name,path.stat().st_size,'bytes',flush=True)


def gallery(records):
    cards=[]
    for r in records:
        cast=NAMES[r['actor']]+' → '+NAMES[r['reactor']]
        note=' '.join(r['review']['notes']) or 'Sampled frame sequence checked; complete playback and style approval pending.'
        status='Needs revision' if r['productionStatus']=='needs_revision' else 'Review candidate'
        cards.append(f'''<article data-mood="{r['mood']}"><h2>{html.escape(r['title'])}</h2><p class="cast">{html.escape(cast)} · {r['mood']}</p><span class="status {'rev' if status=='Needs revision' else ''}">{status}</span><video controls muted playsinline preload="metadata" poster="{r['poster']}"><source src="{r['video']}" type="video/webm"><source src="{r['compatibleVideo']}" type="video/mp4"></video><p>{html.escape(r['observedAction'])}</p><p class="note">{html.escape(note)}</p><nav><a download href="{r['video']}">WebM</a><a download href="{r['compatibleVideo']}">MP4</a><a download href="{r['id']+'.json'}">Metadata</a></nav></article>''')
    page='''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Probe · Reward scene candidates</title><style>
:root{font-family:system-ui,sans-serif;color:#263238;background:#eee9e1;color-scheme:light dark}body{max-width:1440px;margin:auto;padding:30px}h1{margin:0 0 12px}header p{max-width:900px;line-height:1.6}.tools{display:flex;gap:12px;flex-wrap:wrap;margin:24px 0}button,select{font:inherit;padding:8px 14px;border:1px solid #9ca5a5;border-radius:8px;background:#fffdf8;color:#263238}button{cursor:pointer}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:20px}article{background:#fffdf8;border:1px solid #d2d3cb;border-radius:14px;padding:18px}[hidden]{display:none!important}h2{font-size:21px;margin:0 0 8px}.cast,.note{font-size:13px;line-height:1.5}.cast{margin:0 0 10px}.status{display:inline-block;background:#d5eee5;color:#263238;border-radius:16px;font-size:12px;padding:4px 9px}.rev{background:#ffe0c9}video{display:block;width:100%;margin-top:14px;border-radius:8px;background:#17212d}article p{line-height:1.5}nav{display:flex;gap:22px}a{color:#176f69}@media(max-width:400px){body{padding:14px}.grid{grid-template-columns:1fr}}@media(prefers-color-scheme:dark){:root{background:#15212c;color:#fff6e7}article{background:#21313d;border-color:#41515b}a{color:#84e3d3}}
</style><header><h1>Probe · Reward scenes</h1><p>Ten complete three-second scenes: five triumphant and five comedic. Each has two principal characters; the whole cast appears twice. These silent review candidates retain their full backgrounds. The fitting clip needs a mouth correction, and Ines's technical-cue reaction needs attitude/contour review. None is approved for the app runtime.</p><p>Looping overviews: <a href="triumphant-preview.gif">Triumphant GIF</a> · <a href="comedic-preview.gif">Comedic GIF</a></p></header><div class="tools"><button id="play">Play visible scenes once</button><button id="pause">Pause</button><label>Mood <select id="filter"><option value="all">All ten</option><option value="triumphant">Triumphant</option><option value="comedic">Comedic</option></select></label><label>Speed <select id="speed"><option value="1">1×</option><option value="0.5">0.5×</option><option value="0.25">0.25×</option></select></label></div><main class="grid">'''+''.join(cards)+'''</main><script>const cards=[...document.querySelectorAll('article')];const videos=[...document.querySelectorAll('video')];document.getElementById('play').onclick=()=>cards.filter(c=>!c.hidden).forEach(c=>{const v=c.querySelector('video');v.currentTime=0;v.play().catch(()=>{});});document.getElementById('pause').onclick=()=>videos.forEach(v=>v.pause());document.getElementById('filter').onchange=e=>cards.forEach(c=>{c.hidden=e.target.value!=='all'&&c.dataset.mood!==e.target.value;if(c.hidden)c.querySelector('video').pause();});document.getElementById('speed').onchange=e=>videos.forEach(v=>v.playbackRate=Number(e.target.value));</script></html>'''
    (OUT/'index.html').write_text(page)


def main():
    batch=read(ROOT/'reward-scene-batch.json');reviews=read(OUT/'review.json')
    records=checked_records(batch,reviews)
    for mood in ['triumphant','comedic']:gif_preview(records,mood)
    gallery(records)
    index={'schemaVersion':1,'family':'scene','status':'rendered_needs_review','runtimeApproved':False,
           'counts':{'triumphant':5,'comedic':5},'durationMs':3000,'audio':False,
           'transparentBackground':False,'scenes':[{k:r[k] for k in ['id','title','mood','setting','characters','productionStatus','durationMs','video','compatibleVideo','poster','keyframe','review']} for r in records]}
    write(OUT/'batch.json',index)
    for scene in batch['scenes']:
        r=next(r for r in records if r['id']==scene['id'])
        scene.update(family='scene',status=r['productionStatus'],observedAction=r['observedAction'],review=r['review'],
                     delivery={'webm':'candidates/scenes/'+r['video'],'mp4':'candidates/scenes/'+r['compatibleVideo'],
                               'poster':'candidates/scenes/'+r['poster'],'keyframe':'candidates/scenes/'+r['keyframe'],
                               'metadata':'candidates/scenes/'+r['id']+'.json','width':1280,'height':720,'fps':24,'frameCount':72,'durationMs':3000})
    batch.update(status='rendered_needs_review',sourceGeneration='complete',finishing='complete',
                 gallery='candidates/scenes/index.html',reviewIndex='candidates/scenes/review.json',
                 previewGifs=['candidates/scenes/triumphant-preview.gif','candidates/scenes/comedic-preview.gif'])
    write(ROOT/'reward-scene-batch.json',batch)
    plan=read(ROOT/'production-plan.json')
    plan['planStatus']='signature_and_scene_batches_rendered_needs_review'
    old=plan.get('currentPrototype')
    if old and old.get('sceneId')=='performance-ben-frau-klose-001':plan['previousTheatrePrototype']=old
    theatre=next(r for r in records if r['id']=='performance-ben-frau-klose-002')
    plan['currentPrototype']={'sceneId':theatre['id'],'lastRenderTaskId':theatre['sourceTaskId'],
                              'keyframeTaskId':theatre['keyframeTaskId'],'renderedDurationSeconds':3,
                              'productionStatus':theatre['productionStatus'],'mouthReview':theatre['review']['mouths'],
                              'newFrameUserApproved':False,'referenceStyleFrameUserApproved':True,
                              'reviewBasis':reviews['method'],'nextAction':'Complete user playback and style review before runtime approval.'}
    plan['scenePlans']=batch['scenes']
    plan['sceneBatch']={'count':10,'moods':{'triumphant':5,'comedic':5},'durationMs':3000,
                       'manifest':'reward-scene-batch.json','gallery':'candidates/scenes/index.html','runtimeIntegrated':False}
    plan['productionOrder']=['Review the signature and ten full-scene candidates; resolve recorded mouth/attitude defects.',
                             'Make and review the four common-reaction pilots.',
                             'Consider extending common intents across the full cast after approval.']
    write(ROOT/'production-plan.json',plan)
    lines=['# Three-second reward scene candidates','',
           'Ten generated full-background scenes, five triumphant and five comedic. Each has exactly two principal characters; each canonical character appears twice. All assets are review candidates outside the app runtime.','',
           'Open [the gallery](index.html) for individual playback, mood filtering and slow motion. The [triumphant](triumphant-preview.gif) and [comedic](comedic-preview.gif) GIF overviews loop for review; the individual assets play once.','',
           'Each scene has a 1280 × 720, 24 fps, exactly three-second VP9 WebM and H.264 MP4 with no audio, a PNG poster, the composed PNG opening frame and cast/mood/acting metadata. Native source audio is discarded. PNG opening frames use the canonical character references and the user-approved full-theatre visual style. The particle accents on triumphant scenes are a separate flat graphic layer; character body/mouth pixels are not manually deformed.','',
           '| Scene | Actor → reactor | Mood | Files |','| --- | --- | --- | --- |']
    for r in records:lines.append('| '+r['title']+' | '+NAMES[r['actor']]+' → '+NAMES[r['reactor']]+' | '+r['mood']+' | [WebM]('+r['video']+') · [MP4]('+r['compatibleVideo']+') · [metadata]('+r['id']+'.json) |')
    lines+=['','## Review','',
            'All twenty video exports pass duration, dimensions, codec, frame-rate and no-audio checks. Cast balance, mood counts, file hashes and manifest links are cross-checked. The review records sampled-frame inspection; complete user playback/style acceptance remains pending. A successful render does not make an asset approved.','',
            '- **Fitting:** Ben opens a surprised O mouth and the crown rises again after slipping. Marked `needs_revision` for the held-mouth policy and final comic hold.',
            '- **Technical cue:** Ines keeps her mouth closed but its contour changes to a frown; review whether the stern reaction reads as the intended triumph.',
            '- **Prompt desk:** Toni uses her hand to shade her eyes rather than the score. The rendered action/foil variation is recorded.',
            '- **Balcony:** the selected take uses a nod and thumbs-up with closed mouths. The rejected open-mouth clapping take is recorded in generation history, not delivered as another scene.','',
            '[batch.json](batch.json) indexes the exports; [review.json](review.json) ties the review notes to exact generation task IDs. [The production record](../../reward-scene-batch.json) and [finishing tools](../../tools/finish_scenes.py) preserve the briefs and export recipe.','']
    (OUT/'README.md').write_text('\n'.join(lines))
    print('PASS: 10 scenes, 5/5 moods, 2 cast per scene, 2 appearances each; gallery and manifests built',flush=True)


if __name__=='__main__':main()
