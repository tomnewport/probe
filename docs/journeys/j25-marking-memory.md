# J25: Markierungs-Memory (bonus round)

**Learner:** a singer who has some rehearsal German and wants to connect what the conductor says with what is printed in the score, on a phone. Default settings.

**Promise being tested:** the learner can pair engraved score markings with spoken German instructions, at their own pace or against the clock, and sees what every pair means at the end.

**Test:** [`e2e/j25-marking-memory.spec.ts`](../../e2e/j25-marking-memory.spec.ts). Runs at 390×844 and 1280×800. It stubs speech synthesis to know which instruction each card says, and reads the pairs from `content/bundle.json` and the scores' maps.

## Steps

| # | The learner… | …and sees | Delivered by |
| --- | --- | --- | --- |
| 1 | Opens Speed, taps Play on Markierungs-Memory and picks No time limit | Six marking cards and six instruction cards, face down, all on one screen | #55 |
| 2 | Turns over a marking and an instruction | The marking as engraved in its score, and the instruction spoken but not written; a miss turns back over | #55 |
| 3 | Finds every pair | Each pair stays up with its words and meaning, then a list of every pair, then the final score | #55 |
| 4 | Plays again against the clock and runs out of time | A countdown, then "Time’s up" and the list of every pair | #55 |
