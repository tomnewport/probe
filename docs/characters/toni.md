# Toni

Souffleuse (prompter) · fictional recurring character for Probe.

| Neutral | Action | Reward |
| --- | --- | --- |
| ![Toni: neutral pose](toni-neutral.png) | ![Toni: action pose](toni-action.png) | ![Toni: reward pose](toni-reward.png) |

## Personality

Quick, tactful and quietly mischievous. Toni notices the fraction of a second before somebody needs help, and offers it without making a scene. Her approving wink says that finding the word together counts as a success.

## Short biography

Toni trained as a pianist and discovered that she loved the close attention of prompting: text, breath, timing and a colleague's glance. She now supports rehearsals and performances, learning the cast's rhythms as carefully as the score. She and Mira have developed a useful shorthand of raised eyebrows and tiny nods. Off duty, she is much less discreet about a good joke.

## Voice assignment

```json
{
  "characterId": "toni",
  "speakerAliases": [
    "Toni",
    "Souffleur",
    "Souffleuse",
    "Prompter"
  ],
  "voice": {
    "languageCode": "de-DE",
    "name": "de-DE-Chirp3-HD-Leda"
  }
}
```

Intended delivery: Light, discreet and encouraging; intimate conversational volume, without whispering.

German audition line: “Ich bin da. Wir nehmen die Stelle noch einmal.”

Use the exact voice above for this character's dialogue and spoken rewards. Start with plain-text synthesis at native pace and pitch. The delivery description is creative direction; listening and project-credential checks are pending. [Google voice catalogue](https://docs.cloud.google.com/text-to-speech/docs/list-voices-and-types), checked 2026-12-01. Generator integration is tracked in [#73](https://github.com/tomnewport/probe/issues/73).

## Visual identity

- Short young adult woman; light brown skin, short wavy dark brown hair and oversized coral round glasses.
- Plum top, teal trousers and cream shoes with charcoal trim.
- Signature prop: large open mustard-edged vocal score with cream pages. Her face can peek above its top edge.

## Poses

The three PNGs above show these poses, from left to right.

| Pose | Action | Expression |
| --- | --- | --- |
| Neutral | Holds the open score at chest height. | Friendly attention. |
| Working | Peeks over the raised score and indicates a place on the page. | Conspiratorial concentration. |
| Reward | Lowers the score slightly and lifts her shoulders. | Small approving wink. |

## Reward animation direction

Raise or lower the score slightly, then let her head peek over it for a wink. Keep the movement around two seconds and preserve her glasses as the identifying detail. The reward should encourage another attempt as warmly as a first-time answer.

## Drawing and reuse

Use chunky cartoon proportions, block colours, dark outlines and a narrow pale outer rim for light and dark backgrounds. Preserve each PNG's transparency. These are static pose references, not a timed sprite sheet or separate animation layers. Keep the score, head and glasses readable as separate forms for later parallax work; leave page details simple.

## Probe context

Toni grows from [Souffleur (#52)](https://github.com/tomnewport/probe/issues/52), the minigame about completing a rehearsal line, and the rehearsal setting in [#62](https://github.com/tomnewport/probe/issues/62). She can celebrate [lesson checkpoints (#57)](https://github.com/tomnewport/probe/issues/57) and [module completion (#59)](https://github.com/tomnewport/probe/issues/59).
