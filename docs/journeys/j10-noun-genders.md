# J10: Noun genders in the Garderobe (bonus round)

**Learner:** a singer a few days in, on a phone, who knows some Ankommen words but keeps mixing up der, die and das. Default settings, nothing started yet, so their current track is Ankommen.

**Promise being tested:** a speed round on the nouns they are learning, which gets faster as it goes, and a wrong gender doesn't just cost points: the noun, with its article, comes back in their reviews.

**Test:** [`e2e/j10-noun-genders.spec.ts`](../../e2e/j10-noun-genders.spec.ts). Runs at 390×844 and 1280×800. It reads `content/bundle.json` to know each noun's article (spellings are unique among the round's nouns), so it doesn't depend on which nouns are picked.

## Steps

| # | The learner… | …and sees | Delivered by |
| --- | --- | --- | --- |
| 1 | Opens Drills and games from Course and taps Play on Der-Die-Das-Garderobe | A noun from their current track (Ankommen) on a card, a countdown, and three rooms: der, die, das | #51 |
| 2 | Puts the first noun in the wrong room | The noun with its article ("It’s der Pförtner."), "Added to your reviews.", and Continue | #51 |
| 3 | Sorts the rest, swiping some cards and tapping rooms for others | Each noun gets less time than the one before; the round ends with the final score | #51 |
| 4 | Goes back to Today, then looks the missed noun up in the Phrasebook | Today's session opens with a warm-up of its two cards; the Phrasebook entry (with its article) says "In review" | #51, with #123 ✅ and #27 ✅ |
