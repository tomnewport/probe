# J1: A new singer's first session and next day (MVP)

**Learner:** a singer about to start at a German house, on an Android phone, who has never opened Probe. Default settings (30 minutes a day), no audio packs downloaded.

**Promise being tested:** open the app, learn something in one tap, see that it counted, get some speed practice, and come back tomorrow to reviews that keep it. All of it offline once loaded.

**Test:** [`e2e/j1-first-week.spec.ts`](../../e2e/j1-first-week.spec.ts). Runs at 390×844 and 1280×800. The clock is fixed so "tomorrow" can be tested; answers are found the way a learner would, by choosing an option or "I don't know" and remembering what is revealed, so the test doesn't depend on particular content.

## Steps

| # | The learner… | …and sees | Delivered by |
| --- | --- | --- | --- |
| 1 | Opens the app for the first time | Today: the day's count of activities (0 of 8, sized from 30 minutes a day) and one Continue button for the first lesson (Ankommen · "At the stage door"), then the next few steps of the session. Three tabs: Today, Course, Phrasebook. No errors. | #14, #20, #21 ✅; one-button Today (redesign proposal A) |
| 2 | Taps Continue | A short scene first (Karl greets Mira at the stage door: tap through the lines, English on request, or skip it), then the lesson's exercises, not a placeholder: a "New word" card for each unseen word, then typed cards | #119 ✅ turned on by #133 ✅; scene #110 |
| 3 | Works through every card, including some wrong answers | Wrong answers show the right one and come back later; the lesson ends when every card is right. The lesson's host character reacts now and then, low on the right above the answer (teaching on a "New word" card), never covering the input | #23, #24, #26 ✅ wired by #119 ✅; reactions #117 |
| 4 | Finishes the lesson | The checkpoint: "Lesson complete", a character reward scene in a full-width 16:9 card, one result line, Back to Today, and a link to the session's next step ("Next: Listening drill", #253) | #57 ✅ wired by #119 ✅; reward #109 |
| 5 | Goes back to Today, taps Continue and plays the drill to the end | The drill ends with a result and Continue to the next lesson ("Signing in"); Progress (from Course) has Speed data | #35, #43 ✅ wired by #120 ✅ |
| 6 | Continues to the next lesson, then leaves with ✕ | The conversation lesson starts in the session screen: no tab bar, a ✕ and the ⋯ menu (a vocabulary lesson also shows "1 of 10" and a segment per word, checked in step 2). ✕ goes to Today, which counts 2 of 8 and whose Continue offers "Signing in"; Course shows 1 of 8 Ankommen lessons done (the story lesson counts now it has a player, #32) | #119 ✅ turned on by #133 ✅ |
| 7 | Loses signal and reopens the app | Today and the lesson they were on still load and work from the cache | #13, #14 ✅ |
| 8 | Comes back the next day | The session opens with a warm-up of the reviews due; Continue starts them in one tap, and the warm-up counts as one of the day's activities | #25 ✅ wired by #123 ✅ (the Reviews screen, `#/reviews`) |
| 9 | Keeps going through Ankommen | Every lesson can be completed or is skipped over, so Today never gets stuck on a lesson it can't play (kept for any lesson type that has no player; every type has one since score lessons in #158) | #124 ✅ |
| 10 | Opens Ankommen's listening lesson ("Listening: first day") from the Syllabus | The story reader: the story text, where tapping any word shows its English and a play button reads each sentence (#241); short questions answered by typing (graded like flashcards); in-depth questions answered in a full sentence and compared with 2+ model answers, which the learner self-grades (no automatic grammar feedback); then the checkpoint | **#32** |
| 11 | Looks at the second day's steps | Every other day a minigame fills the first Speed step; the day's count stays the same | #226 |

Step 9 is checked by unit tests in #124 rather than in this test, because reaching the 8th lesson through the UI would make the test long and slow. For the same reason step 10 opens the story lesson directly from its Course address rather than working through the seven lessons before it.

## Walked against `main` on 2 Dec 2026 (2f9b44d)

- Steps 1 and 7 pass.
- Step 2: the lesson screen says "The exercises for this lesson aren't available yet." (#119)
- Step 6: Today's Speed card says "Speed drills are coming."; the Speed screen has only Weg zur Bühne. (#120)
- Step 8: Today's Reviews card will say "Review sessions are coming." once anything is due. No issue covered this. Filed #123.
- Step 9: with #119 as written, the story lesson `ankommen.hoeren` shows "coming soon" and can never be completed, so Today's Learn card and the checkpoint would offer it forever and Ankommen could never reach 100%. Filed #124.
- Not a gap but worth knowing: on a first visit with no reviews due, "Clear due reviews" already counts as done, so the goal reads "1 of 8 done" before the learner has done anything.
- Styling (#121) isn't checked by this journey; the tester's screenshots cover it.
- The test's lesson driver (`playLesson`) was checked against the real flashcard renderer (first-exposure and typed cards, with "I don't know" and requeues) in a throwaway harness, so step 3 should pass once #119 mounts it. The Speed drill driver (`playDrill`) plays whichever drill Today's Speed card offers, by choosing the first option; step 6 runs since #120.
