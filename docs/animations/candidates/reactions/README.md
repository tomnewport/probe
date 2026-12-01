# Full-cast character reactions

Every canonical character now has all four common intents plus a signature: **40 common reactions + 10 signatures = 50 clips**. This expansion adds the 36 missing common reactions and replaces the three flagged signature takes with corrective candidates.

Each export is an exactly one-second, silent 512 × 512 VP9 alpha WebM with 24 frames at 24 fps, a transparent PNG poster and metadata. The files remain review candidates outside the app runtime.

Open [the gallery](index.html) for character/intent filters, 64/96/256 px, light/dark/checker backgrounds, slow playback and optional timing/teaching repeat. Watch [the complete overview](all-reactions-preview.mp4), which repeats each one-second group three times for review.

Intent overviews: [Approval](approval-preview.gif) · [Disapproval](disapproval-preview.gif) · [Time ticking](time-ticking-preview.gif) · [Teaching](teaching-preview.gif) · [Signature](signature-preview.gif)

| Character | Approval | Disapproval | Time ticking | Teaching | Signature |
| --- | --- | --- | --- | --- | --- |
| Frau Klose | [candidate](reaction-frau-klose-approval-001.webm) | [candidate](reaction-klose-disapproval-001.webm) | [candidate](reaction-frau-klose-time-ticking-001.webm) | [candidate](reaction-frau-klose-teaching-001.webm) | [candidate](../signatures/frau-klose-signature.webm) |
| Herr Berger | [candidate](reaction-herr-berger-approval-001.webm) | [candidate](reaction-herr-berger-disapproval-001.webm) | [candidate](reaction-herr-berger-time-ticking-001.webm) | [candidate](reaction-herr-berger-teaching-001.webm) | [candidate](../signatures/herr-berger-signature.webm) |
| Alex | [candidate](reaction-alex-approval-001.webm) | [candidate](reaction-alex-disapproval-001.webm) | [candidate](reaction-alex-time-ticking-001.webm) | [candidate](reaction-alex-teaching-001.webm) | [candidate](../signatures/alex-signature.webm) |
| Maestra Vera | [candidate](reaction-vera-approval-001.webm) | [candidate](reaction-maestra-vera-disapproval-001.webm) | [candidate](reaction-maestra-vera-time-ticking-001.webm) | [candidate](reaction-maestra-vera-teaching-001.webm) | [candidate](../signatures/maestra-vera-signature.webm) |
| Mira | [candidate](reaction-mira-approval-001.webm) | [candidate](reaction-mira-disapproval-001.webm) | [candidate](reaction-mira-time-ticking-001.webm) | [candidate](reaction-mira-teaching-001.webm) | [candidate](../signatures/mira-signature.webm) |
| Ben | [candidate](reaction-ben-approval-001.webm) | [candidate](reaction-ben-disapproval-001.webm) | [candidate](reaction-ben-time-ticking-001.webm) | [candidate](reaction-ben-teaching-001.webm) | [candidate](../signatures/ben-signature.webm) |
| Nico | [candidate](reaction-nico-approval-001.webm) | [candidate](reaction-nico-disapproval-001.webm) | [candidate](reaction-nico-time-ticking-001.webm) | [candidate](reaction-nico-teaching-001.webm) | [candidate](../signatures/nico-signature.webm) |
| Ines | [candidate](reaction-ines-approval-001.webm) | [candidate](reaction-ines-disapproval-001.webm) | [candidate](reaction-ines-time-ticking-001.webm) | [candidate](reaction-ines-teaching-001.webm) | [candidate](../signatures/ines-signature.webm) |
| Karl | [needs revision](reaction-karl-approval-001.webm) | [candidate](reaction-karl-disapproval-001.webm) | [candidate](reaction-karl-time-ticking-001.webm) | [candidate](reaction-karl-teaching-001.webm) | [candidate](../signatures/karl-signature.webm) |
| Toni | [candidate](reaction-toni-approval-001.webm) | [candidate](reaction-toni-disapproval-001.webm) | [candidate](reaction-toni-time-ticking-001.webm) | [candidate](reaction-toni-teaching-001.webm) | [candidate](../signatures/toni-signature.webm) |

## Review

All 50 files pass duration, frame count, codec, no-audio, decoded-alpha, safe-boundary and hash checks. Actual encoded frame sequences were reviewed for the 39 new/updated candidates, with enlarged signature faces and props. Complete user playback, exact mouth-contour acceptance, tone, pointing direction and the twenty repeat joins remain pending.

Ben’s new singing candidate uses the generated opening phrase forward and in reverse to give one open–hold–close cycle and a closed final pose. This is a whole-frame temporal edit; no mouth or body pixels are redrawn. Nico’s corrected signature keeps one pencil. The Berger retake uses a composed face and two restrained claps; inspect its held-mouth policy in playback.

### Flagged candidates

- **Karl / Approval**: The approval motion reads clearly, but the mouth opens briefly. A source retake and temporal-selection attempt did not fully satisfy the held-closed policy. Needs a further mouth correction before runtime approval.

The original four pilots retain their earlier review notes, including Klose’s sideways disapproval variation. Full-scene reward review notes are recorded separately.

The source frames come from canonical references and generated opening poses. Rejected takes and corrective task IDs are recorded in [the full-cast generation history](../../full-cast-reaction-generation-batch.json). Finishing removes the edge-connected pale backdrop, normalizes whole-frame placement, adds a pale rim and separate flat particles, and discards source audio.

[Coverage inventory](coverage.json) · [Common-reaction batch](batch.json) · [All reaction review notes](review.json) · [Format verification](validation.json) · [Finishing recipe](../../tools/finish_reactions.py)
