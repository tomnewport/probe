# J9: Reading the markings in a score

**Learner:** a singer with a German score in front of them, who wants to know what its markings mean and how a conductor will say them. Default settings, a fresh device.

**Promise being tested:** the markings in an engraved excerpt can be tapped, each opens a vocab card (meaning, how it is said in rehearsal, audio), and the card can go into the learner's typed reviews.

**Test:** [`e2e/j9-score-markings.spec.ts`](../../e2e/j9-score-markings.spec.ts). Runs at 390×844 and 1280×800.

## Steps

| # | The learner… | …and sees | Delivered by |
| --- | --- | --- | --- |
| 1 | Opens "Markings in the score" in Course (Probe track) | The lesson offered to start (not "Coming soon"), then the Abendlied excerpt, with its German markings (Ruhig, zurückhaltend, the fermata) boxed, haloed and tappable, and no Done button yet | #44, #158 |
| 2 | Taps "zurückhaltend" | A card over the score beside it: the meaning, "In rehearsal" with how a conductor says it (*Hier bitte etwas zurückhalten*), and speaker buttons for the word and the phrase, which play automatically (the playing one pulses) | #44 |
| 3 | Taps Add to review, opens the other two markings (Done appears once all are seen), taps Done, then goes to Today | The button reads "In review", the lesson completes, and Today's session opens with a warm-up of the marking's two cards | #44 |
