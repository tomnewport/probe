# Common character reaction pilots

The four previously proposed common-reaction pilots are now generated review candidates. Each includes an exactly one-second, silent 512 × 512 VP9 alpha WebM, a transparent PNG poster and metadata. There are 24 frames at 24 fps. They remain outside the app runtime.

Open [the gallery](index.html) to switch between light/dark/checkerboard backgrounds, 64/96/256 px and normal/slow playback. The [animated overview](reactions-preview.gif) and [MP4 overview](reactions-preview.mp4) show large and 64 px composites on light and dark. The GIF repeats for review; that does not change the individual assets' authored playback.

| Character | Intent | Acting | Playback | Files |
| --- | --- | --- | --- | --- |
| Maestra Vera | approval | Approving hop into a thumbs-up; hearts | Once | [WebM](reaction-vera-approval-001.webm) · [poster](reaction-vera-approval-001.png) · [metadata](reaction-vera-approval-001.json) |
| Frau Klose | disapproval | Dry eyebrow and restrained sideways head/body response | Once | [WebM](reaction-klose-disapproval-001.webm) · [poster](reaction-klose-disapproval-001.png) · [metadata](reaction-klose-disapproval-001.json) |
| Ines | time_ticking | Wristband tap cue and foot/weight beats; small clocks | Intended gentle repeat; join pending review | [WebM](reaction-ines-time-ticking-001.webm) · [poster](reaction-ines-time-ticking-001.png) · [metadata](reaction-ines-time-ticking-001.json) |
| Nico | teaching | Small pencil points viewer-upper-left; bulb | Intended gentle repeat; join pending review | [WebM](reaction-nico-teaching-001.webm) · [poster](reaction-nico-teaching-001.png) · [metadata](reaction-nico-teaching-001.json) |

The character references are the same canonical neutral PNGs used by the signature batch. Nico and Ines use composed opening frames to correct an overlarge pencil and an ambiguous wrist gesture. Their rejected first takes remain recorded by task ID; they are not additional delivered reactions.

All four mouths remain closed in the inspected frame sequence. Complete playback at normal and reduced speed, precise mouth-contour acceptance and the two repeat joins remain pending. Klose's rendered response is a sideways tilt/glance rather than the full left-right head shake in the brief; review its strength as disapproval. No candidate is marked runtime-approved.

Finishing removes only the edge-connected pale neutral backdrop, applies whole-frame scale/position, a pale rim and separate flat particles. The matte is constrained to the sampled pale backdrop so it retains Nico's charcoal hair. Character body and mouth pixels are not redrawn or deformed. Native source audio is discarded. Real decoded alpha, bounds, codecs, duration and frame counts pass [format validation](validation.json); that is separate from acting approval.

[Batch index](batch.json) · [Review notes](review.json) · [Generation history](../../reaction-generation-batch.json) · [Finishing recipe](../../tools/finish_reactions.py)
