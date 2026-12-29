# J23: Marking changes and sorting out editions (Speed drills)

**Learner:** a singer in rehearsal weeks, on a phone, who understands place names in the score but freezes when the conductor changes something or uses another edition. Default settings.

**Promise being tested:** they can turn a spoken change into the right pencil mark and read it back, and when the conductor names a place their score doesn't have, they know what to say.

**Test:** [`e2e/j23-score-replies.spec.ts`](../../e2e/j23-score-replies.spec.ts). Runs at 390×844 and 1280×800. Speech synthesis is replaced by a stub that records what the conductor says; the test works out each answer from that and the score's map, and marks it with taps on the score.

## Steps

| # | The learner… | …and sees | Delivered by |
| --- | --- | --- | --- |
| 1 | Opens Drills and games and taps Play on Mark it in | The instruction is spoken, not written; then the score and eight pencil tools | #45 |
| 2 | Presses Check without marking anything, then Compare | What the conductor said, what is missing, a prompt to read it back, then the model read-back | #45 |
| 3 | Marks the other five instructions by tapping the score | Each one right, then "5 of 6 right" and Play again | #45 |
| 4 | Opens Which edition? and agrees to a place their score doesn't have | Why that doesn't help, what was said and the right reply | #46 |
| 5 | Asks for the text, or gives their own bar number when a shared word or rehearsal mark was named | Each one right, then "5 of 6 right" | #46 |
| 6 | Opens Progress from Course | The Speed chart has series for both drills | #45, #46 |
