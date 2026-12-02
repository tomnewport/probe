# Probe animation production plan

Status: ten signature candidates, twenty-three full-scene reward candidates and all forty common character reactions are rendered for review. Every character has approval, disapproval, timing, teaching and a signature. Complete playback/style approval remains pending.

## Two asset families

| Family | Purpose | Appearance | Length | Background |
| --- | --- | --- | --- | --- |
| Scene | Celebration or reward at a checkpoint | A small, complete illustrated story: two main characters, a clear setting and supporting extras where useful | 3 seconds | Full scene retained |
| Reaction | A small cue within the app | Almost chibi: large head, tiny body, simple shapes and at most one identifying prop | About 1 second | Real transparency, readable on light and dark backgrounds |

Brief the motion as a **moving illustration**. Each scene has one physical action, one clear reaction and a short hold. Select the movements that tell that story: a bow, hand gesture, glance, eyebrow lift or head tilt. Avoid continuous generic facial performance. Supporting spectators provide context with restrained movement.

## Physical energy and particle effects

Characters should be dynamic where their personality and the cue suit it: a little jump, two-step dance, spring onto tiptoes, body lean, prop flourish or expressive landing. Use anticipation, a readable main action and a settle as one coordinated motion phrase. The held mouth follows the moving head; it does not make the body, eyes or eyebrows static.

Keep the contrast between personalities. Herr Berger can dance and Ben can make a grand physical gesture; Frau Klose's small, dry response remains her contribution to the joke. Supporting spectators stay less active than the principal pair.

| Particle motif | Meaning | Examples |
| --- | --- | --- |
| Music notes (🎵) | Singing or a musical cue | Mira or Ben's held note; Vera's baton gesture |
| Lightning (⚡) | Technical action or a burst of energy | Alex flips a switch and the indicator lights |
| Light bulb (💡) | Teaching, a useful idea or a discovery | Nico points above-left or makes a pencil flourish |
| Heart (❤️) | Warm approval or celebration | Vera's approving hop; Herr Berger's delighted dance |
| Clock (⏱️), small sparkles (✨) | Timing or a small prop accent | Ines's time cue; a brief glint on Karl's keys |

Particles are optional. Use one short burst of roughly two to five small symbols when it helps; a restrained character may need just one glint or none. Particles emerge near the relevant hand, prop or head, travel up/out and fade within about 300–800 ms. Keep them away from faces, the important hand action and app content, inside the export bounds. Preserve alpha for reaction assets.

Use the emoji above as motif references. Finish with a consistent set of flat illustrated symbols in the cast palette. The production pipeline can composite these as a separate graphic layer so their shapes and timing stay consistent; the character's body performance is still generated from its references. The [finishing script](tools/finish_signatures.py) now applies the particle layer and transparency to the generated signature performances. It changes whole-frame scale and position only; it does not animate or redraw character body or mouth pixels.

## Mouth acting is authored per character

Silent audio is not a mouth-motion instruction. A character can appear to speak in a muted clip. Define the mouth before making the reference frame, and keep that policy through generation and review.

| Mouth mode | Shape and motion | Use |
| --- | --- | --- |
| `held_closed` | One drawn closed-mouth shape, held for the entire asset. The mouth follows the head, with no independent lip, jaw, smile-width, teeth or tongue changes. | Default for scenes, approval, disapproval, timing, teaching and non-vocal signature moves |
| `sustained_vowel` | Open once into one specified vowel shape, hold that shape for one sung note, then close once. No sequence of syllables, repeated opening/closing or speech articulation. | Explicitly authored singing signatures only |

The shape is specific, not merely "closed": Ben's closed, self-satisfied smile; Frau Klose's small asymmetric, unimpressed smirk; Ines's calm neutral line. Eyes, eyebrows, hands, head and posture carry changes in attitude while that mouth shape holds.

These modes are **creative directions and acceptance criteria**, not native Runway parameters or a mechanism for freezing pixels. A successful API task is not an approved animation. Inspect the actual video for mouth motion before accepting it. Audio defaults to off; a character's assigned TTS voice does not imply that a visual reaction speaks.

## Current theatre scene

The theatre-and-audience reference frame is approved. Keep the full setting: Ben on the raised wooden stage at right; Frau Klose in the foreground audience at left; supporting spectators in the stalls and balconies.

The earlier speaking-looking render remains archived as **needs revision**. The new `performance-ben-frau-klose-002` take is included in the [ten-scene batch](candidates/scenes/README.md): it uses a fresh composed opening still, retains the full theatre/audience, and shows closed mouths in the inspected frame sequence. Complete user playback/style acceptance remains pending.

| Participant | Physical acting | Mouth plan |
| --- | --- | --- |
| Ben, actor | One self-satisfied bow, then a proud settle | Fixed closed smile from start to finish |
| Frau Klose, reactor and comic foil | A delayed eyebrow lift or tiny head tilt | Fixed small asymmetric closed smirk from start to finish |
| Background audience | Watch Ben; minimal incidental movement | Fixed neutral closed mouths |

The new take uses a composed opening still based on the canonical cast and the user-approved theatre style. It starts with closed mouth contours and authors the bow and small foil reaction from that image. The speaking-looking video was not used as a motion reference. The new still and motion are candidates, not an extension of the earlier style-frame approval.

Three-second beat: establish the two attitudes; Ben bows; Frau Klose reacts; hold the contrast briefly. The camera stays fixed. Check the mouth contour throughout complete playback before approval.

## Full-scene reward batch

The [scene gallery](candidates/scenes/index.html) and [production record](reward-scene-batch.json) contain ten generated three-second candidates, five per mood. Each has two principal cast members with actor/reactor roles; each canonical character appears twice. Every scene retains its setting, and the theatre/audience scenes have supporting spectators.

| Mood | Five scenes |
| --- | --- |
| Triumphant | Perfect rehearsal entrance; technical cue lands; missing score found; right stage-door key; rare audience approval. |
| Comedic | Magnificent bow with a dry foil; enormous staging plan; crown fitting; huge-versus-tiny toast; excessive prompt-desk light. |

Deliveries include silent WebM and MP4, a PNG poster, the composed opening frame and per-scene cast/mood/acting metadata. These are review candidates outside the app runtime. The fitting needs a held-mouth/final-beat correction; the technical cue needs review of Ines's stern expression and changing closed-mouth contour. The selected balcony take uses an approving nod and thumbs-up with closed mouths.

## Additional full-scene rewards and operatic set pieces

The [additional gallery](candidates/scenes-02/index.html) and [production record](reward-scene-batch-02.json) add thirteen three-second full-background candidates to the original ten: five triumphant, five comedic and three dramatic opera scenes. The new comedy includes the horned-helmet reveal and Mira's facepalm, Ines's imagined stage-snack accident in a thought bubble, and Ben's relaxed changing-room moment while Nico averts their eyes. The costume designer is an anonymous guest wardrobe professional, not a replacement for a canonical cast member.

| Opera | Probe cast in costume | Dramatic beat |
| --- | --- | --- |
| Die Zauberflöte | Mira as Queen of the Night; Toni as Pamina | An immense commanding point and starry-cape flourish; Pamina clutches her heart. |
| Die Walküre | Ben as Wotan; Ines as Brünnhilde | A spear flourish summons a ring of theatrical fire around the sleeping Valkyrie's rock. |
| Lohengrin | Nico as Lohengrin; Frau Klose as Elsa | A swan-drawn boat, a grand cape billow and an extravagant swoon. |

These are newly designed house-cast stage pastiches. The opera situations are checked against the linked official synopses in each scene's metadata; no production recording or music is used. The silent exports retain the full backdrop at 1280 × 720, 24 fps and exactly three seconds, with WebM, MP4, poster, opening frame and metadata. Each scene has two principal characters and an authored held-closed mouth plan. Five triumphant clips have small separately composited particle accents.

The selected triangle and two opera performances replace earlier takes with acting or mouth defects. The curtain-call export finishes with a whole-frame hold after 2.25 seconds, avoiding an unwanted mouth opening in the unused source tail. [Review notes](candidates/scenes-02/review.json) identify the exact tasks, observed actions and remaining prop/acting variations. Sampled visual review and export checks are separate from complete user playback/style acceptance; all thirteen remain outside the app runtime.

## Transparent reaction pilots

Use the existing hair, glasses, colours and identifying props to keep the simplified characters recognisable. Judge the designs at roughly 64–96 pixels tall. Hold a stable expression and animate one readable gesture.

| Intent | First pilot | Gesture and effect | Playback |
| --- | --- | --- | --- |
| `approval` | Maestra Vera | Small approving hop into a thumbs-up; a brief heart burst | Play once, settle |
| `disapproval` | Frau Klose | Raised eyebrow, gentle head shake and tiny body rock; no particles needed | Play once, settle |
| `time_ticking` | Ines | Lively foot tap and two wrist taps; two tiny clock particles | Gentle repeat |
| `teaching` | Nico | Small bounce into two pencil taps toward the **viewer's upper-left**; one light bulb near the head | Gentle repeat |

Teaching has explicit screen coordinates: character anchored low on the right; tip of the gesture points into empty space above-left, where app content can sit. It is not "the character's left". The pencil/hand must remain inside the asset, including at full extension. Mouth stays held closed.

## A signature reaction for every character

`signature` is a fifth reaction intent. The user explicitly requested the remaining full-cast reactions on 1 December 2026. The current set contains ten signatures and forty common reactions, with a complete 10 × 5 coverage inventory.

| Character | Signature motion phrase | Effect | Mouth plan |
| --- | --- | --- | --- |
| Frau Klose | Raise opera glasses with a small shoulder sway, inspect, lower with a critical eyebrow | One subtle glint, if useful | Held asymmetric closed smile |
| Herr Berger | A delighted two-step shuffle with two claps, programme tucked under an arm | Small heart burst | Held warm closed smile |
| Alex | Flip a large stage-control switch and spring up slightly as the indicator lights | Lightning burst | Held deadpan closed smile |
| Maestra Vera | A buoyant conductor bounce, baton upbeat and decisive cut-off | Music-note burst | Held focused closed smile |
| Mira | Bounce onto tiptoes, lift the chest and sustain one high operatic note | Rising music notes | Open once, hold one rounded vowel, close once |
| Ben | Plant the feet with a small body bounce, puff the chest and sustain one resonant bass note | Broad, rising music notes | Open once, hold one rounded vowel, close once |
| Nico | One small joyful leap with an exuberant oversized-pencil flourish | One light bulb and a few sparkles | Held curious closed smile |
| Ines | Brisk weight shift, listen at the headset, then give a precise standby finger cue | No extra effect needed | Held neutral closed mouth |
| Karl | A welcoming bounce and one key-ring swing | Two small key glints | Held friendly closed smile |
| Toni | Pop up over the score and turn one page | One small light bulb | Held small closed smile |

Singing is intentional mouth acting, not a conversational exception for the other clips. A visual signature can suggest a loud note without an audio track. Any eventual sung sound is a separately authored asset; no synthetic speech generation is requested by this plan.

## Generation and acceptance

1. Write the physical beat and each participant's mouth shape, permitted mouth motion and hold interval.
2. Make a reference frame with those expressions already correct. Approve identity, composition and setting there.
3. Generate the small set of authored movements from that still. A reference frame's approval does not approve the resulting motion.
4. Watch the complete rendered clip at normal and reduced speed. Check the main characters and any background faces. Reject speech-like articulation, repeated jaw openings, changing smile width or teeth appearing in a `held_closed` asset. For singing, verify one open–hold–close cycle and no syllables.
5. Check that the action/reaction reads, dynamic motion has clear anticipation and settling, the signature move is recognisable, and teaching points to the viewer's upper-left. Check transparent reactions on light and dark backgrounds and at their intended small size. Particle effects must be legible, contained and clear of faces, important gestures and app content.
6. Export the accepted WebM, poster and metadata. Record the actual encoded duration and whether it is a loop. Only an asset whose motion and format reviews pass can become `approved` for app use.

Use `proposed`, `generating`, `finishing`, `rendered_needs_review`, `needs_revision` and `approved` as distinct production states. Do not infer approval from a successful render, an approved still or metadata that requests a held mouth.

## Rendered signature batch

All ten signature candidates have one-second silent alpha WebMs, transparent posters and metadata. The [signature gallery](candidates/reactions/index.html?intent=signature) uses the current media, including corrective Berger, Ben and Nico takes. Ben’s whole-frame forward/return edit completes one singing cycle and ends closed; Nico keeps one pencil. See the [current review notes](candidates/reactions/README.md) for any remaining flags. Mira’s wider-vowel note remains in her metadata. Complete user playback/style acceptance remains pending.

## Rendered full-scene set

All ten full-scene candidates are 1280 × 720, 24 fps, exactly three seconds, opaque and silent. The [gallery](candidates/scenes/index.html) supports mood filtering and slow playback; [triumphant](candidates/scenes/triumphant-preview.gif) and [comedic](candidates/scenes/comedic-preview.gif) GIF overviews provide inline review. GIFs loop for review; individual assets play once.

Generation starts from composed closed-mouth frames derived from the character references. The triumphant clips receive small separately composited particle accents. Native source audio is discarded; body and mouth pixels are not manually deformed. Format/hash checks are separate from sampled visual inspection and user acceptance. Per-scene metadata and [review notes](candidates/scenes/review.json) identify the exact source tasks and all recorded limitations.

## Rendered full-cast reaction set

The [unified gallery](candidates/reactions/index.html) now covers all ten characters and five intents: forty common reactions and ten signatures. It supports character/intent filters, 64/96/256 px, light/dark/checker backgrounds, slow playback and optional repeat. [Coverage](candidates/reactions/coverage.json) and [generation history](full-cast-reaction-generation-batch.json) tie every selected clip to its character, intent, source and review state.

This adds the thirty-six missing common reactions and corrective takes for the three previously flagged signatures. All fifty files pass duration, no-audio, decoded-alpha, codec, frame-count and boundary checks. Actual frame sequences are reviewed separately from user acceptance. The twenty timing/teaching repeats, exact held-mouth contours, gesture tone/direction and style still require playback approval. No reaction is runtime-approved.

## App build hand-off

Scenes record the two main character IDs, actor/reactor roles, setting, `comedic` or `triumphant`, duration and full-background delivery. Background extras are not additional principal cast members. Reactions record one character, intent, transparency, loop behaviour and any gesture direction. Both carry their mouth plan, body-energy direction, optional particle cue and motion-review state.

The authored manifest in this directory describes the proposed production work; an approved-asset manifest with actual media paths is a later integration step. A build should only select approved exports, retain a static reduced-motion fallback and keep progress/navigation usable while a reward plays.

[App integration](app-integration.md) sets out where the scenes and reactions appear, their web formats and how they are delivered. [`runtime-selection.json`](runtime-selection.json) lists the assets the app may use. The work is tracked in #116 (web copies and on-demand delivery), #117 (reactions in exercises) and [#109](https://github.com/tomnewport/probe/issues/109) (the checkpoint reward, now a scene with the CSS-animated still as fallback). Keep optional learning/dialogue speech separate from these silent visual assets.
