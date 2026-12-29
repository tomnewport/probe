# J23: Counting Wagner bars with Takt-Schlange (bonus round)

**Learner:** a singer about to rehearse Wagner, on a phone, who hesitates over long bar numbers and mixes up siebzehn and siebzig. Default settings.

**Promise being tested:** a short arcade round in which the only way forward is to read the right German number, and a wrong one is explained.

**Test:** [`e2e/j23-takt-schlange.spec.ts`](../../e2e/j23-takt-schlange.spec.ts). Runs at 390×844 and 1280×800, on a paused clock, so it moves the snake one step at a time and steers it by reading the board.

## Steps

| # | The learner… | …and sees | Delivered by |
| --- | --- | --- | --- |
| 1 | Opens Drills and games from Course, taps Play on Takt-Schlange and picks Wagner | "Next bar: Takt" with a four-digit bar, and a board with that bar and four decoys written out in German, all four-digit and none overlapping | #53 |
| 2 | Steers into a decoy | What it was, the right number in words, one life fewer, and Continue | #53 |
| 3 | Steers to each next bar in turn, by arrow keys or a swipe | The snake grows and the score rises with each; the round ends with the final score after 12 bars | #53 |
