# Three-second reward scene candidates

The [additional scene batch](../scenes-02/README.md) adds five more triumphant, five more comedic and three dramatic opera candidates. The original ten below are retained.

Ten generated full-background scenes, five triumphant and five comedic. Each has exactly two principal characters; each canonical character appears twice. All assets are review candidates outside the app runtime.

Open [the gallery](index.html) for individual playback, mood filtering and slow motion. The [triumphant](triumphant-preview.gif) and [comedic](comedic-preview.gif) GIF overviews loop for review; the individual assets play once.

Each scene has a 1280 × 720, 24 fps, exactly three-second VP9 WebM and H.264 MP4 with no audio, a PNG poster, the composed PNG opening frame and cast/mood/acting metadata. Native source audio is discarded. PNG opening frames use the canonical character references and the user-approved full-theatre visual style. The particle accents on triumphant scenes are a separate flat graphic layer; character body/mouth pixels are not manually deformed.

| Scene | Actor → reactor | Mood | Files |
| --- | --- | --- | --- |
| The perfect entrance | Maestra Vera → Mira | triumphant | [WebM](rehearsal-vera-mira-001.webm) · [MP4](rehearsal-vera-mira-001.mp4) · [metadata](rehearsal-vera-mira-001.json) |
| The cue lands | Alex → Ines | triumphant | [WebM](technical-alex-ines-001.webm) · [MP4](technical-alex-ines-001.mp4) · [metadata](technical-alex-ines-001.json) |
| Found the missing score | Toni → Mira | triumphant | [WebM](dressing-room-toni-mira-001.webm) · [MP4](dressing-room-toni-mira-001.mp4) · [metadata](dressing-room-toni-mira-001.json) |
| The right key | Karl → Maestra Vera | triumphant | [WebM](stage-door-karl-vera-001.webm) · [MP4](stage-door-karl-vera-001.mp4) · [metadata](stage-door-karl-vera-001.json) |
| A rare seal of approval | Frau Klose → Herr Berger | triumphant | [WebM](balcony-klose-berger-001.webm) · [MP4](balcony-klose-berger-001.mp4) · [metadata](balcony-klose-berger-001.json) |
| The magnificent bow | Ben → Frau Klose | comedic | [WebM](performance-ben-frau-klose-002.webm) · [MP4](performance-ben-frau-klose-002.mp4) · [metadata](performance-ben-frau-klose-002.json) |
| A very small staging plan | Nico → Ines | comedic | [WebM](meeting-nico-ines-001.webm) · [MP4](meeting-nico-ines-001.mp4) · [metadata](meeting-nico-ines-001.json) |
| An excellent fit | Ben → Nico | comedic | [WebM](costume-fitting-ben-nico-001.webm) · [MP4](costume-fitting-ben-nico-001.mp4) · [metadata](costume-fitting-ben-nico-001.json) |
| A modest toast | Herr Berger → Karl | comedic | [WebM](dinner-berger-karl-001.webm) · [MP4](dinner-berger-karl-001.mp4) · [metadata](dinner-berger-karl-001.json) |
| A little more reading light | Alex → Toni | comedic | [WebM](prompt-desk-alex-toni-001.webm) · [MP4](prompt-desk-alex-toni-001.mp4) · [metadata](prompt-desk-alex-toni-001.json) |

## Review

All twenty video exports pass duration, dimensions, codec, frame-rate and no-audio checks. Cast balance, mood counts, file hashes and manifest links are cross-checked. The review records sampled-frame inspection; complete user playback/style acceptance remains pending. A successful render does not make an asset approved.

- **Fitting:** Ben opens a surprised O mouth and the crown rises again after slipping. Marked `needs_revision` for the held-mouth policy and final comic hold.
- **Technical cue:** Ines keeps her mouth closed but its contour changes to a frown; review whether the stern reaction reads as the intended triumph.
- **Prompt desk:** Toni uses her hand to shade her eyes rather than the score. The rendered action/foil variation is recorded.
- **Balcony:** the selected take uses a nod and thumbs-up with closed mouths. The rejected open-mouth clapping take is recorded in generation history, not delivered as another scene.

[batch.json](batch.json) indexes the exports; [review.json](review.json) ties the review notes to exact generation task IDs. [The production record](../../reward-scene-batch.json) and [finishing tools](../../tools/finish_scenes.py) preserve the briefs and export recipe.
