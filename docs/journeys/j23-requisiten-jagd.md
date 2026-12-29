# J23: Popping the called prop (bonus round)

**Learner:** a singer about to start staging rehearsals, on a phone, who wants the names of the things they will be handed.

**Promise being tested:** the Inspizientin calls for a prop, the learner pops that one and no other, and every prop that was called comes back in their reviews with its article.

**Test:** [`e2e/j23-requisiten-jagd.spec.ts`](../../e2e/j23-requisiten-jagd.spec.ts). Runs at 390×844 and 1280×800. It reads the call on screen and `content/bundle.json`, so it doesn't depend on which props are called.

## Steps

| # | The learner… | …and sees | Delivered by |
| --- | --- | --- | --- |
| 1 | Taps Play on Requisiten-Jagd in Drills and games | Four packs: Requisite, Kostüm, Maske, Ring | #54 |
| 2 | Picks Requisite and pops the prop Ines calls for | Six props in bubbles; the popped one named with its article ("Richtig: der Degen."), and "Added to your reviews." | #54 |
| 3 | Pops a different prop on the next call | Both props named with their articles, and Continue | #54 |
| 4 | Pops the rest | The round ends after eight calls with the final score | #54 |
| 5 | Looks the popped prop up in the Phrasebook | Its entry says "In review" | #54, with #27 ✅ |
