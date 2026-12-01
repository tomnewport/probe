# Maestra Vera

Conductor · fictional recurring character for Probe.

| Neutral | Action | Reward |
| --- | --- | --- |
| ![Maestra Vera: neutral pose](maestra-vera-neutral.png) | ![Maestra Vera: action pose](maestra-vera-action.png) | ![Maestra Vera: reward pose](maestra-vera-reward.png) |

## Personality

Precise, energetic and warmly demanding. Vera hears everything but prefers a useful instruction to a long lecture. Her gestures can become gloriously grand; her pleasure when everybody finds the same place is entirely sincere.

## Short biography

Vera began as a rehearsal pianist, became an assistant conductor and learned the house from both sides of the piano. She now conducts repertory performances and musical rehearsals, carrying an unusually clear memory of what a singer needs to hear. She believes that a confident entrance starts with a clear cue, and treats a successful restart as a small collective triumph.

## Voice assignment

```json
{
  "characterId": "maestra-vera",
  "speakerAliases": [
    "Maestra Vera",
    "Vera",
    "Dirigent",
    "Dirigentin",
    "Conductor"
  ],
  "voice": {
    "languageCode": "de-DE",
    "name": "de-DE-Chirp3-HD-Kore"
  }
}
```

Intended delivery: Focused, assured and concise; warm approval after a precise instruction.

German audition line: “Sehr gut. Noch einmal ab Takt zwölf, bitte.”

Use the exact voice above for this character's dialogue and spoken rewards. Start with plain-text synthesis at native pace and pitch. The delivery description is creative direction; listening and project-credential checks are pending. [Google voice catalogue](https://docs.cloud.google.com/text-to-speech/docs/list-voices-and-types), checked 2026-12-01. Generator integration is tracked in [#73](https://github.com/tomnewport/probe/issues/73).

## Visual identity

- Slender silhouette; pale skin, dramatic swept-up silver quiff and gold stud earrings.
- Cobalt tailcoat and cropped trousers, cream buttoned shirt, coral socks and charcoal dress shoes.
- Signature prop: slim cream baton with a dark outline. Preserve the exaggerated hair silhouette.

## Poses

The three PNGs above show these poses, from left to right.

| Pose | Action | Expression |
| --- | --- | --- |
| Neutral | Stands poised with the baton lowered. | Calm expectation. |
| Working | Raises the baton and opens her other palm. | Focused musical cue. |
| Reward | Gives a compact, triumphant finishing gesture. | Beaming approval. |

## Reward animation direction

Use a small upward body motion, a leading baton gesture and coat tails that follow a fraction later. Keep the whole reward around two seconds. Her gesture can also mark the moment the learner successfully follows an instruction or finds a bar number.

## Drawing and reuse

Use chunky cartoon proportions, block colours, dark outlines and a narrow pale outer rim for light and dark backgrounds. Preserve each PNG's transparency. These are static pose references, not a timed sprite sheet or separate animation layers. Later layers should separate baton/hand, body, head and coat tails; keep the baton readable on both themes.

## Probe context

Vera comes from conductor instructions in [the rehearsal track (#62)](https://github.com/tomnewport/probe/issues/62) and [the score drills (#43–46)](https://github.com/tomnewport/probe/issues/43). Her finishing gesture suits [lesson checkpoints (#57)](https://github.com/tomnewport/probe/issues/57).
