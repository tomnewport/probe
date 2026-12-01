# Herr Berger

Audience regular · fictional recurring character for Probe.

| Neutral | Action | Reward |
| --- | --- | --- |
| ![Herr Berger: neutral pose](herr-berger-neutral.png) | ![Herr Berger: action pose](herr-berger-action.png) | ![Herr Berger: reward pose](herr-berger-reward.png) |

## Personality

Open-hearted, curious and delighted to be here. He listens with his whole body and applauds with even more of it. His enthusiasm complements Frau Klose's understatement; he is perfectly happy with both responses.

## Short biography

After retiring from driving trams, Herr Berger finally had evenings free for the opera. A first visit became a season ticket, then a friendship with the formidable regular in the next seat. He now reads every programme from cover to cover, remembers the chorus members and treats an evening in the theatre as an occasion worth dressing for.

## Voice assignment

```json
{
  "characterId": "herr-berger",
  "speakerAliases": [
    "Herr Berger"
  ],
  "voice": {
    "languageCode": "de-DE",
    "name": "de-DE-Chirp3-HD-Achird"
  }
}
```

Intended delivery: Friendly, open and enthusiastic, with clear words rather than breathless speed.

German audition line: “Bravo! Das hat sich gelohnt!”

Use the exact voice above for this character's dialogue and spoken rewards. Start with plain-text synthesis at native pace and pitch. The delivery description is creative direction; listening and project-credential checks are pending. [Google voice catalogue](https://docs.cloud.google.com/text-to-speech/docs/list-voices-and-types), checked 2026-12-01. Generator integration is tracked in [#73](https://github.com/tomnewport/probe/issues/73).

## Visual identity

- Tall, narrow silhouette; warm peach skin, bald head with fluffy grey side tufts and a large curled grey moustache.
- Cobalt suit and waistcoat, cream shirt, mustard bow tie and charcoal shoes.
- Signature prop: closed coral programme. Keep the programme with him when his hands are free to clap.

## Poses

The three PNGs above show these poses, from left to right.

| Pose | Action | Expression |
| --- | --- | --- |
| Neutral | Holds his programme against his chest. | Expectant smile. |
| Listening | Leans forward and cups a hand to his ear. | Eager attention. |
| Reward | Claps with the programme tucked under his arm. | Uncontained delight. |

## Reward animation direction

Give his shoulders a small upward bounce, then let the programme follow a moment later. A brief clap or two over two to three seconds is enough. Pairing him with Frau Klose makes the same success earn two very different celebrations.

## Drawing and reuse

Use chunky cartoon proportions, block colours, dark outlines and a narrow pale outer rim for light and dark backgrounds. Preserve each PNG's transparency. These are static pose references, not a timed sprite sheet or separate animation layers. Keep the neutral and reward identities identical; the final applauding pose also works as a still.

## Probe context

Audience celebrations fit [checkpoints (#57)](https://github.com/tomnewport/probe/issues/57), [module pictures (#59)](https://github.com/tomnewport/probe/issues/59) and the planned Vorstellung track in [#60](https://github.com/tomnewport/probe/issues/60).
