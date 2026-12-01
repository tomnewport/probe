# Karl

Pförtner (stage-door keeper) · fictional recurring character for Probe.

| Neutral | Action | Reward |
| --- | --- | --- |
| ![Karl: neutral pose](karl-neutral.png) | ![Karl: action pose](karl-action.png) | ![Karl: reward pose](karl-reward.png) |

## Personality

Friendly, discreet and quietly all-knowing. Karl enjoys giving an exact direction and usually knows which follow-up question is coming. His gentle amusement makes the first unfamiliar encounter at the stage door feel manageable.

## Short biography

Karl has worked at the stage door long enough to remember colleagues' first auditions and their children's names. His desk has spare pencils, a map for newcomers and a key ring that seems to grow every season. He enjoys being the first friendly face of the day. When Mira arrives for her first rehearsal, he already has the route to the KBB ready.

## Voice assignment

```json
{
  "characterId": "karl",
  "speakerAliases": [
    "Karl",
    "Pförtner",
    "Pfoertner",
    "Porter",
    "Stage door keeper"
  ],
  "voice": {
    "languageCode": "de-DE",
    "name": "de-DE-Chirp3-HD-Algieba"
  }
}
```

Intended delivery: Welcoming, patient and gently amused, especially when giving directions.

German audition line: “Guten Morgen! Die Probebühne ist gleich links.”

Use the exact voice above for this character's dialogue and spoken rewards. Start with plain-text synthesis at native pace and pitch. The delivery description is creative direction; listening and project-credential checks are pending. [Google voice catalogue](https://docs.cloud.google.com/text-to-speech/docs/list-voices-and-types), checked 2026-12-01. Generator integration is tracked in [#73](https://github.com/tomnewport/probe/issues/73).

## Visual identity

- Short, round older man; fair peach skin, bald head with white side tufts and a broad white moustache.
- Cobalt buttoned cardigan, cream shirt, mustard tie, charcoal trousers and charcoal shoes.
- Signature prop: large mustard-gold ring holding three keys. His half-closed eyes convey amused warmth.

## Poses

The three PNGs above show these poses, from left to right.

| Pose | Action | Expression |
| --- | --- | --- |
| Neutral | Lets the key ring hang at his side. | Friendly, knowing smile. |
| Working | Welcomes a newcomer and indicates the way with an open palm. | Patient encouragement. |
| Reward | Nods as the large key ring swings outwards. | Amused satisfaction. |

## Reward animation direction

A small nod with a delayed key-ring swing makes a two-second reward. Keep the keys attached to his hand and let them settle visibly. He is a useful welcoming character for a first completed lesson or a successful set of directions.

## Drawing and reuse

Use chunky cartoon proportions, block colours, dark outlines and a narrow pale outer rim for light and dark backgrounds. Preserve each PNG's transparency. These are static pose references, not a timed sprite sheet or separate animation layers. Derive a separate key-ring layer for later simple parallax movement.

## Probe context

Karl gives a stable identity to the Pförtner in [the existing content bundle](../../content/bundle.json), [Ankommen (#61)](https://github.com/tomnewport/probe/issues/61) and [Weg zur Bühne (#49)](https://github.com/tomnewport/probe/issues/49). Rewards are proposed in [#57](https://github.com/tomnewport/probe/issues/57) and [#59](https://github.com/tomnewport/probe/issues/59).
