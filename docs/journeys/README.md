# User journeys

The backlog is split into components, so each issue can be built and tested on its own. A journey checks the other direction: that a learner can actually get from opening the app to the thing it promises, through the screens the components make. Each journey has a spec in this folder and an end-to-end test in `e2e/` that walks it in a real browser against the production build.

- **Spec** (`docs/journeys/<id>.md`): who the learner is, where they start, and numbered steps written as what they do and what they see. Each step names the issues that deliver it.
- **Test** (`e2e/<id>.spec.ts`): one Playwright test per step, run in order on one page, at phone and desktop sizes. A step that isn't buildable yet is `test.fixme` with the issue that will make it pass in its title. That issue's builder turns it into a normal `test` as part of its acceptance criteria.
- **Gaps:** a step with no open issue behind it is a backlog gap. File an issue for it and put its number on the step.

Run them with `npm run e2e` (builds, serves `dist/` with `vite preview` and runs Playwright's Chromium). `npm run e2e -- --trace on` records a trace for debugging.

## Journeys

| Id | Journey | Status |
| --- | --- | --- |
| [J1](j1-first-week.md) | **MVP.** A new singer's first session and next day: Today's one Continue button through a lesson, the checkpoint and a Speed drill, offline, and the next day's reviews | Spec and test. Step 9 is checked by unit tests (#124) |
| J2 | Moving phones: export progress, import it on a new device, carry on where they left off | Stub |
| J3 | Before a rehearsal: download a track's audio pack on Wi-Fi, then practise it in airplane mode with audio | Stub |
| [J4](j4-module-picture.md) | Finishing Ankommen: the last lesson, an unlocked module picture, the next track offered, and the picture collection offline | Spec and test |
| [J5](j5-course-week.md) | A course week with days skipped: the 5-day plan in Course alternating lessons and listening drills, retros of days practised, and re-planning with no penalty | Spec and test. Reviews building up over the week not yet covered |
| [J6](j6-phrasebook-lookup.md) | Looking a word up mid-rehearsal: Phrasebook search and a compound's word breakdown; then hear it, add it to reviews, see it come due | Spec and test for search and word breakdowns. Hearing, adding to reviews and coming due not yet covered |
| J7 | Score drill: Find the place on an excerpt, at phone size, with keyboard only | Stub |
| J8 | An app update arrives mid-lesson: the reload prompt waits until the lesson ends | Stub |
| [J9](j9-score-markings.md) | Reading the markings in a score: tap a marking, see what it means and how a conductor says it, add it to reviews | Spec and test |
| [J10](j10-noun-genders.md) | Bonus round: sorting nouns into der/die/das rooms against the clock, with mistakes going to reviews | Spec and test |
| [J11](j11-souffleur.md) | Bonus round: Souffleur prompts lines from the grammar already learned, after the first Grammatik lesson | Spec and test |
| [J12](j12-todays-video.md) | Today's video: one cast video a day on the Videos screen and as a session bonus, two timed questions, a like for both right, liked videos replayed offline, a new one the next day | Spec and test |
| [J13](j13-feedback.md) | Sending feedback from a lesson: general and on-screen feedback, the public preview, and the pre-filled GitHub issue, offline too | Spec and test |
| [J14](j14-translation-alternatives.md) | Reviewing phrases offline with accepted translations in both directions | Spec and test |
| [J15](j15-typed-punctuation.md) | Typing optional punctuation and using Probe's keyboard on a phone in reviews | Spec and test |
| [J17](j17-grammar-feedback.md) | Grammar feedback on a typed conversation reply, offline, apart from the self-grade | Spec and test |
| [J18](j18-lesson-video.md) | A character video in a lesson: watch, answer two untimed questions, see the right answers, and come back offline to a replay without the questions | Spec and test |
| [J19](j19-compound-practice.md) | Exploring the parts of a compound after a missed vocabulary answer | Spec and test |
| [J20](j20-word-information.md) | Learning a theatre term with an explanation and reopening it in offline reviews | Spec and test |
| [J21](j21-inspizient-calls.md) | Catching my call: Ines's tannoy calls over backstage noise at a chosen level, tapping only for my own name or group, with mistakes explained | Spec and test |
| [J22](j22-evening-star.md) | Playing the Evening Star score offline and reading its dynamics | Spec and test |
| [J23](j23-takt-schlange.md) | Bonus round: Takt-Schlange counts through Wagner-sized bar numbers, past the ones that sound alike | Spec and test |
| [J24](j24-requisiten-jagd.md) | Bonus round: popping only the prop the Inspizientin calls for, with every called prop joining reviews with its article | Spec and test |
| [J25](j25-marking-memory.md) | Bonus round: Markierungs-Memory pairs engraved score markings with spoken instructions, at the learner's own pace or against the clock | Spec and test |
| [J26](j26-score-replies.md) | Acting on the conductor's changes: pencilling cuts, breaths and fermatas into the score, and replying when the edition differs | Spec and test |
