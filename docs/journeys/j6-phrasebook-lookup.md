# J6: Looking a word up mid-rehearsal

**Learner:** a singer in a rehearsal break who has just seen an unfamiliar word on the Dispo, on a phone. Default settings, a fresh device.

**Promise being tested:** a word can be found in the Phrasebook in a few taps, and a long compound can be read part by part, so the learner sees what it is made of.

**Test:** [`e2e/j6-phrasebook-lookup.spec.ts`](../../e2e/j6-phrasebook-lookup.spec.ts). Runs at 390×844 and 1280×800.

## Steps

| # | The learner… | …and sees | Delivered by |
| --- | --- | --- | --- |
| 1 | Opens the Phrasebook and searches for "Klavierhauptprobe" | The entry, with its article and meaning (die Klavierhauptprobe, piano dress rehearsal) | #27 ✅ |
| 2 | Taps the parts of the word in turn | Each part of the compound (Klavier · haupt · probe) has its own thick underline; tapping one shows a small tooltip with its English (piano, main, rehearsal), one at a time | #138 |

Not specified yet: hearing the word, adding it to reviews and seeing it come due.
