# J11: Souffleur after the first grammar lesson (bonus round)

**Learner:** a singer who has opened Probe before but hasn't done a grammar lesson yet, on a phone. Default settings.

**Promise being tested:** the Souffleur bonus round only prompts grammar the learner has been taught. Once they have learned the Sie-imperative, Toni the prompter runs rehearsal lines from it with one form missing, four forms to choose from and a timer, and prompts the whole line when they get it wrong.

**Test:** [`e2e/j11-souffleur.spec.ts`](../../e2e/j11-souffleur.spec.ts). Runs at 390×844 and 1280×800. It reads `content/bundle.json` to know the taught pattern's sentences, so it can pick the right form without depending on which lines the round draws.

## Steps

| # | The learner… | …and sees | Delivered by |
| --- | --- | --- | --- |
| 1 | Opens Speed and taps Play on Souffleur before any grammar lesson | Toni and a note that the lines come from grammar they have learned, with a link to the Grammatik lessons | #52 |
| 2 | Follows the link and does the first Grammatik lesson ("Instructions with Sie") | The lesson's examples and variations, ending on "Lesson complete" | #52, with #30 ✅ and #119 ✅ |
| 3 | Goes back to Souffleur | Toni, a rehearsal line from the Sie-imperative lesson with a gap, four forms and a countdown | #52 |
| 4 | Picks a wrong form | Toni prompts the whole line, the right form is marked, and Continue | #52 |
| 5 | Picks the right form for every other line | Each right form fills the gap and scores; the round ends with the final score and Play again | #52 |
