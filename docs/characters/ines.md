# Ines

Inspizientin (stage manager) · fictional recurring character for Probe.

| Neutral | Action | Reward |
| --- | --- | --- |
| ![Ines: neutral pose](ines-neutral.png) | ![Ines: action pose](ines-action.png) | ![Ines: reward pose](ines-reward.png) |

## Personality

Attentive, reassuring and exceptionally clear under pressure. Ines keeps track of an extraordinary number of moving parts without making anyone feel like a problem. When a cue lands perfectly, she allows herself one tiny moment of triumph.

## Short biography

Ines spent her early seasons assisting stage management and learning every route between the rehearsal rooms, dressing rooms and stage. She now calls performances and coordinates the flow backstage. She remembers how bewildering a first tannoy call can sound, so her instructions are brisk but kind. Her proudest evenings are the complicated ones that feel effortless to everybody else.

## Voice assignment

```json
{
  "characterId": "ines",
  "speakerAliases": [
    "Ines",
    "Inspizient",
    "Inspizientin",
    "Inspizienz",
    "Stage manager"
  ],
  "voice": {
    "languageCode": "de-DE",
    "name": "de-DE-Chirp3-HD-Erinome"
  }
}
```

Intended delivery: Calm, precise and reassuring; articulate calls clearly without shouting.

German audition line: “Achtung, bitte. In fünf Minuten beginnt die Probe.”

Use the exact voice above for this character's dialogue and spoken rewards. Start with plain-text synthesis at native pace and pitch. The delivery description is creative direction; listening and project-credential checks are pending. [Google voice catalogue](https://docs.cloud.google.com/text-to-speech/docs/list-voices-and-types), checked 2026-12-01. Generator integration is tracked in [#73](https://github.com/tomnewport/probe/issues/73).

## Visual identity

- Sturdy middle-aged woman; medium brown skin, neat short dark undercut swept to one side and gold stud earrings.
- Charcoal headset with boom mic, teal utility jacket, charcoal top, cargo trousers and work boots.
- Signature prop: coral clipboard with cream clip. Keep her expression alert and approachable.

## Poses

The three PNGs above show these poses, from left to right.

| Pose | Action | Expression |
| --- | --- | --- |
| Neutral | Holds the clipboard close at her waist. | Calm readiness. |
| Working | Raises one index finger while listening on the headset. | Precise standby cue. |
| Reward | Makes a small fist pump close to her shoulder. | Brief, proud smile. |

## Reward animation direction

Use a short hand lift and a small head nod, followed by the clipboard settling. Keep the gesture compact and around two seconds: backstage has another cue coming. A still with the quiet approving smile can acknowledge success without motion.

## Drawing and reuse

Use chunky cartoon proportions, block colours, dark outlines and a narrow pale outer rim for light and dark backgrounds. Preserve each PNG's transparency. These are static pose references, not a timed sprite sheet or separate animation layers. Keep headset, hand and clipboard positions consistent when deriving layered artwork.

## Probe context

Ines directly supports [Inspizient call drills (#37)](https://github.com/tomnewport/probe/issues/37), the countdown in [Weg zur Bühne (#49)](https://github.com/tomnewport/probe/issues/49), [called props (#54)](https://github.com/tomnewport/probe/issues/54) and [checkpoint rewards (#57)](https://github.com/tomnewport/probe/issues/57).
