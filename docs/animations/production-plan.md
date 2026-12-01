# Probe animation production plan

Status: production brief and proposed asset list. Character identities come from [the existing references](../characters/). The matching [production manifest](production-plan.json) records cast, intent, acting and review state. It is not loaded by the app and does not generate media by itself.

## Two asset families

| Family | Purpose | Appearance | Length | Background |
| --- | --- | --- | --- | --- |
| Scene | Celebration or reward at a checkpoint | A small, complete illustrated story: two main characters, a clear setting and supporting extras where useful | 3 seconds | Full scene retained |
| Reaction | A small cue within the app | Almost chibi: large head, tiny body, simple shapes and at most one identifying prop | About 1 second | Real transparency, readable on light and dark backgrounds |

Brief the motion as a **moving illustration**. Each scene has one physical action, one clear reaction and a short hold. Select the movements that tell that story: a bow, hand gesture, glance, eyebrow lift or head tilt. Avoid continuous generic facial performance. Supporting spectators provide context with restrained movement.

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

The latest video render is **needs revision** because the user still sees speech-like mouth movement. Keep it out of the approved production set.

| Participant | Physical acting | Mouth plan |
| --- | --- | --- |
| Ben, actor | One self-satisfied bow, then a proud settle | Fixed closed smile from start to finish |
| Frau Klose, reactor and comic foil | A delayed eyebrow lift or tiny head tilt | Fixed small asymmetric closed smirk from start to finish |
| Background audience | Watch Ben; minimal incidental movement | Fixed neutral closed mouths |

For the next attempt, use the approved still as the image-to-video source and author only the required physical motion. The current speaking-looking take should not supply the motion reference. This changes the generation starting point; it is not another promise that adding "no dialogue" will solve the problem.

Suggested three-second beat: establish the two attitudes; Ben bows; Frau Klose reacts; hold the contrast briefly. Keep the camera fixed. Review the mouth contour throughout all of these beats.

## Scene shortlist

All are three-second proposals with full backgrounds, silent audio and held closed mouths. The arrow names actor then reactor; background extras are recorded separately.

| Setting | Actor → reactor | Mood | One action and reaction |
| --- | --- | --- | --- |
| Performance | Ben → Frau Klose | Comedic | Ben's magnificent bow earns a dry, barely impressed reaction. |
| Rehearsal | Maestra Vera → Mira | Triumphant | Mira catches a precise cue; the pair exchange satisfied looks. |
| Technical rehearsal | Alex → Ines | Triumphant | Alex restores the spotlight; Ines gives a discreet fist pump. |
| Meeting | Nico → Ines | Comedic | Nico unrolls an enormous staging plan; Ines checks her watch. |
| Costume fitting | Ben → Nico | Comedic | Ben's crown slips over his eyes; Nico considers it thoughtfully. |
| Dressing room | Toni → Mira | Triumphant | Toni produces the missing score; Mira relaxes with relief. |
| Dinner afterwards | Herr Berger → Ben | Comedic | Berger raises a toast; seated Ben attempts a grand bow. |
| Stage door | Karl → Mira | Triumphant | Karl produces the right key; Mira gives a relieved thumbs-up. |

## Transparent reaction pilots

Use the existing hair, glasses, colours and identifying props to keep the simplified characters recognisable. Judge the designs at roughly 64–96 pixels tall. Hold a stable expression and animate one readable gesture.

| Intent | First pilot | Gesture | Playback |
| --- | --- | --- | --- |
| `approval` | Maestra Vera | Small nod and restrained thumbs-up | Play once, settle |
| `disapproval` | Frau Klose | Raised eyebrow and one gentle head shake | Play once, settle |
| `time_ticking` | Ines | Glance at wrist, two small taps | Gentle repeat |
| `teaching` | Nico | Point or tap twice with the pencil toward the **viewer's upper-left** | Gentle repeat |

Teaching has explicit screen coordinates: character anchored low on the right; tip of the gesture points into empty space above-left, where app content can sit. It is not "the character's left". The pencil/hand must remain inside the asset, including at full extension. Mouth stays held closed.

## A signature reaction for every character

`signature` is a fifth reaction intent. The first production set therefore proposes four common-reaction pilots plus ten character signatures. Extending all four common intents across every character can follow style approval; it is not an automatic batch-generation request.

| Character | Signature move | Mouth plan |
| --- | --- | --- |
| Frau Klose | Raise opera glasses, inspect, lower with a critical eyebrow | Held asymmetric closed smile |
| Herr Berger | Two delighted claps, programme tucked under an arm | Held warm closed smile |
| Alex | Flip a large stage-control switch; a small indicator lights | Held deadpan closed smile |
| Maestra Vera | A clear baton upbeat and decisive cut-off | Held focused closed smile |
| Mira | Lift the chest and sustain one high operatic note | Open once, hold one rounded vowel, close once |
| Ben | Settle the stance and sustain one resonant bass note | Open once, hold one rounded vowel, close once |
| Nico | One exuberant flourish with the oversized pencil | Held curious closed smile |
| Ines | Listen at the headset, then give a precise standby finger cue | Held neutral closed mouth |
| Karl | Swing the key ring once and give a welcoming nod | Held friendly closed smile |
| Toni | Peek over the score and turn one page | Held small closed smile |

Singing is intentional mouth acting, not a conversational exception for the other clips. A visual signature can suggest a loud note without an audio track. Any eventual sung sound is a separately authored asset; no synthetic speech generation is requested by this plan.

## Generation and acceptance

1. Write the physical beat and each participant's mouth shape, permitted mouth motion and hold interval.
2. Make a reference frame with those expressions already correct. Approve identity, composition and setting there.
3. Generate the small set of authored movements from that still. A reference frame's approval does not approve the resulting motion.
4. Watch the complete rendered clip at normal and reduced speed. Check the main characters and any background faces. Reject speech-like articulation, repeated jaw openings, changing smile width or teeth appearing in a `held_closed` asset. For singing, verify one open–hold–close cycle and no syllables.
5. Check that the action/reaction reads, the signature move is recognisable, and teaching points to the viewer's upper-left. Check transparent reactions on light and dark backgrounds and at their intended small size.
6. Export the accepted WebM, poster and metadata. Record the actual encoded duration and whether it is a loop. Only an asset whose motion and format reviews pass can become `approved` for app use.

Use `proposed`, `rendered_needs_review`, `needs_revision` and `approved` as distinct production states. Do not infer approval from a successful render, an approved still or metadata that requests a held mouth.

## App build hand-off

Scenes record the two main character IDs, actor/reactor roles, setting, `comedic` or `triumphant`, duration and full-background delivery. Background extras are not additional principal cast members. Reactions record one character, intent, transparency, loop behaviour and any gesture direction. Both carry their mouth plan and motion-review state.

The authored manifest in this directory describes the proposed production work; an approved-asset manifest with actual media paths is a later integration step. A build should only select approved exports, retain a static reduced-motion fallback and keep progress/navigation usable while a reward plays.

[Checkpoint implementation issue #109](https://github.com/tomnewport/probe/issues/109) currently describes CSS motion of the reference stills and optional spoken rewards. That is separate from this new asset programme: the scene rewards have full backgrounds, the tiny reactions are transparent generated assets, and their mouth acting is explicitly authored. Keep optional learning/dialogue speech separate from these silent visual reactions.
