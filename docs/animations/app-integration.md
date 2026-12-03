# Character animations in the app

How the generated reward scenes and character reactions ([production plan](production-plan.md)) reach the app. This is the design; the work is tracked in #116 (web copies and delivery), #117 (reactions in exercises) and #109 (checkpoint reward).

## Review of the candidates (1 December 2026)

Reviewed from posters, contact sheets and decoded frames, not from full playback on a phone.

- **Style and fit.** All 60 clips share one flat, outlined style that matches the [cast sheets](../characters/). Colours, props and silhouettes carry each character, and the reactions stay readable at 64 px on light and dark backgrounds. The scenes keep both principals recognisable and the opera-house settings are coherent.
- **Excluded for now** (in [`runtime-selection.json`](runtime-selection.json)):
  - Karl approval: the mouth opens briefly (already flagged in production review).
  - The costume-fitting scene: open mouth and the crown rises again (already flagged).
  - Ines signature: off-model. The face and hair shape differ from her sheet, and the frown reads as cross rather than as her signature cue.
- **Worth a look, kept in:** the technical-cue scene shows Ines frowning in a "triumphant" scene. Herr Berger and Karl are both bald, moustached men in blue suits; at reaction size only their props tell them apart, so they shouldn't host the same lesson.
- **Not yet playback-approved.** Every clip is `rendered_needs_review`. The selection file is provisional: everything not excluded is usable until Tom's playback review says otherwise. To withdraw an asset, move it to `excluded` and run `npm run media`.

## Where each family appears

| Family | Where | Trigger | Fallback |
| --- | --- | --- | --- |
| Reward scene (3 s, two characters, full background) | Checkpoint after a lesson (#109) | Every checkpoint. `triumphant` after a good lesson, `comedic` otherwise; prefer the track's cast. | Precached fallback scene, then the #108 reward still with CSS motion, then today's checkpoint |
| Reaction (1 s, one character, transparent) | Low right of the exercise screen (#117) | Occasional: approval after recovering from a miss or every third correct; disapproval only on a second miss; time ticking near the end of a Speed timer; teaching on first exposure or a hint; signature once a day on goal completion | Nothing shown |

Each lesson has one host character, so the learner sees a consistent face during a lesson and only that character's five reactions need fetching. Nothing animated ever delays input or the next button. A tap skips the reward. `prefers-reduced-motion` shows the poster frame. A "Character reactions" toggle sits next to sound and haptics.

Dialogue scenes with speech (#110) are separate: the animated assets are silent, and speech stays with the TTS voices (#73).

## Formats

The files in `candidates/` are review masters and are never served.

| Family | Master | Web copy | Measured size |
| --- | --- | --- | --- |
| Reaction | 512 px VP9-alpha WebM, 24 frames | WebP sprite sheet: 12 frames at 12 fps, 192 px per frame, 4×3 grid; plus a WebP poster | 50–75 KB per sheet (median 59 KB); 2.9 MB for all 48 |
| Scene | 1280×720 MP4 and WebM | 960×540 silent H.264 MP4 with `+faststart`; plus a WebP poster | About 150–250 KB each; 1.6 MB for all 9 |

Why sprite sheets rather than the WebMs: Safari doesn't render VP9 alpha, so on an iPhone the transparent WebMs would not be transparent. HEVC-with-alpha would work in Safari but needs Apple tooling to encode and a second format for everything else. A WebP sprite sheet works in every target browser, keeps alpha, and lets CSS `steps()` play it once, loop it or hold frame 0, without video autoplay rules. Halving to 12 fps looked acceptable in the contact sheets; check it in playback.

Scenes stay 16:9 in a full-width card. The app is portrait-only, so on a 390 px-wide phone a scene is about 220 px tall. Cropping to square would cut one of the two characters, because they stand at the left and right.

## Delivery

Tom's proposal: don't download the videos for offline use by default; let the lesson fetch them in the background; fall back to a single bundled one offline. That's adopted, with these specifics:

1. **Host on the existing GitHub Pages deploy, not raw GitHub.** Web copies are committed in `public/media/` with content-hashed names and deploy with the app, so they are same-origin and never stale. raw.githubusercontent.com is rate-limited, cross-origin (opaque responses in the service worker) and not meant as a CDN. Pages limits (1 GB site, about 100 GB a month soft bandwidth) are far above this: under 5 MB in total.
2. **Not precached.** The install stays as it is. A runtime cache `probe-media` (cache-first, range requests on for Safari video, about 100 entries) keeps each asset after its first fetch, so a learner who has used the app online for a while has most of it offline anyway.
3. **Prefetch at lesson start.** Once the first exercise has rendered, the lesson fetches its host's reactions and the two checkpoint scenes it has already picked (one per mood, since the mood is only known at the end; #109), at low priority and two at a time: about 0.7 MB the first time and nothing once cached. It skips this offline and when Save-Data is on.
4. **Offline fallback.** One scene (`fallbackScene`, currently the balcony scene with Frau Klose and Herr Berger) is precached, about 200 KB. Uncached reactions are simply not shown; the #108 stills cover the checkpoint if even the fallback fails.

Not planned: a "download all characters" option in Settings like the audio packs. At under 5 MB it could be added later if offline-first learners miss the animations.

## Repository weight

The candidates add about 58 MB of binary review media to `main`, and every regeneration adds more history. Future candidate batches should keep previews (GIFs, overview MP4s) on their art branch or in a release, and land only the selected masters on `main`.
