# Probe

Offline-first PWA for singers learning German. Base scaffold only.

- Vite + TypeScript, `vite-plugin-pwa` (Workbox) for the service worker and manifest
- Icons generated at build time from `public/icon.svg`
- Deployed to GitHub Pages by `.github/workflows/deploy.yml` on every push to `main`

```sh
npm install
npm run dev       # local dev (service worker disabled)
BASE_PATH=/probe/ npm run build && BASE_PATH=/probe/ npm run preview   # test SW/offline
npm test          # unit tests (Vitest)
```

## Content

All course content lives in `content/bundle.json`, shaped by the schema in `src/content/schema.ts` (tracks, lessons, vocab items, grammar patterns, conversation nodes, stories, score excerpts and audio clips). `npm run build` validates it and fails on invalid content, including duplicate ids and references that don't resolve.

- Every record has an `id` that is unique across the bundle. Never change or reuse an id once published: learner progress refers to it.
- `version` is the content version. Increase it whenever published content changes.

## Learner state

Progress, review schedules, attempts (with response times) and settings are stored in IndexedDB. UI code uses the `LearnerRepository` interface in `src/learner/repository.ts`, never IndexedDB directly; `openLearnerRepository()` in `src/learner/idb.ts` returns the IndexedDB implementation.

- Every record has an `id` and an `updatedAt` (epoch ms, set on every write) so a later sync or import can merge record by record.
- Schema changes are append-only migrations in `MIGRATIONS` (`src/learner/idb.ts`); the database version is the number of migrations.

### Review scheduling

`src/learner/scheduler.ts` schedules reviews with SM-2 (not FSRS: attempts are only right or wrong, and there is no history to fit FSRS to yet). A correct answer gives intervals of 1 day, 6 days, then the previous interval times the card's ease; a wrong one makes the card due again straight away and lowers its ease (once per forgetting: missing it again while it is relearning doesn't lower it further). Each card (e.g. `<item id>:de-en`) has its own `ReviewSchedule`.

- `recordReview(repo, cardId, attempt)` stores an attempt (with its `cardId`, linking it to the card's schedule) and reschedules the card from the attempt's time. First-exposure multiple choice (`exerciseType: 'first-exposure'`) is recognition, not recall, so it is stored but doesn't schedule anything.
- `dueCount(repo, now)` is the number of reviews due at `now`, for the Today screen. Items not yet introduced aren't counted.

## Offline

The service worker precaches the app shell plus `content/bundle.json` and `content/packs.json`, so after the first load the app works in airplane mode.

Audio is not precached. The build writes `content/packs.json` with one audio pack per track, listing the track's audio files (from `content/`) and their sizes. In Settings, each pack shows its size and can be downloaded into the `probe-audio` cache, which the service worker serves audio from. Audio files that are referenced but missing are left out of their pack, with a build warning.

The app also requests persistent storage (`navigator.storage.persist()`) and shows the result in Settings.

## App shell

The bottom tab bar (a left rail on wide screens) has four tabs: Today, Syllabus, Phrasebook and Progress. Settings opens from the header, and Speed (the minigames, `#/speed`) from Today. Like Settings, Speed is not a tab: it is pushed on top, so back returns to Today. Screens are `section[data-screen]` elements in `index.html`; `src/shell/` shows the right one for the URL.

- Routes are in the URL hash (`#/syllabus`, `#/settings`; Today has none), so deep links load the precached `index.html` and work offline and on GitHub Pages. Only the first segment picks the screen, leaving room for nested routes such as `#/syllabus/<lesson id>`.
- Back button, Android style: switching tabs replaces the history entry, so back from any tab goes to Today and back from Today leaves the app. Settings is pushed on top. A deep link gets Today inserted underneath it.
- On a change of screen, focus moves to the screen's `h1` and the document title updates.
- Links within a screen to its nested routes push history entries, so back steps out one level. Choosing a tab first pops them; choosing the current tab again returns to its top level.

## Syllabus

`src/syllabus/` renders the Syllabus screen from `content/bundle.json` and the learner's progress records (keyed by lesson id), so new tracks need no UI change. `#/syllabus` lists every track with lessons done / total and the overall percentage (completed lessons over all lessons); `#/syllabus/<track id>` lists a track's lessons; `#/syllabus/<lesson id>` opens a lesson, records it as started and marks a lesson active.

New versions are not activated automatically: the app shows a "Reload" prompt so a drill isn't interrupted. Lesson screens call `setLessonActive(true)` / `setLessonActive(false)` (`src/shell/lesson.ts`) and the prompt is held back while a lesson is active.

## Today

`src/today/` renders the Today screen each time it is shown: progress on today's goal, then one card each for the next Learn lesson, a Speed drill and the reviews due. `planToday()` (`src/today/plan.ts`) works the plan out from the content bundle, the progress records and `dueCount()`, taking the time as an argument.

- Until rotating goals (#21) exist, the goal is fixed: one Learn lesson (a lesson whose `completedAt` falls on today, local time) plus clearing the reviews due. The Speed drill joins it once drills exist (#35).
- The Learn card offers the first lesson in course order (track order, then lesson order) that isn't completed, and starts or continues it in one tap through `#/syllabus/<lesson id>`.
- Speed drills and review sessions aren't built yet, so those cards say so instead of offering a start; the review count is real.
- Once the goal is reached, a Bonus game card offers a minigame picked at random, kept for the rest of the day. The Speed drill card links to the Speed screen, where any game can be played.

## Typed answers

Learn mode's typed answers use `renderTypedAnswer()` in `src/learn/typed-answer.ts`. The field has autocomplete, autocorrect, autocapitalize and spellcheck off, has no Submit button (the answer is accepted on the keystroke that makes it correct), and offers "I don't know" to reveal the answer. Tolerance rules are a pluggable `Matcher` returning `correct`, `almost` or `wrong`; only `correct` accepts while typing, and Enter commits the field and reports the matcher's verdict (`almost` or `wrong`), showing the answer. The default is the shared grading rules below.

### Grading rules

Vocab, grammar and story short answers are all graded by `gradeTypedAnswer()` in `src/learn/grading.ts` (decided in #2), the typed-answer field's default matcher:

- **Correct:** an accepted answer, ignoring case and surrounding whitespace, with `ae`/`oe`/`ue` accepted for `ä`/`ö`/`ü` and `ss` for `ß`.
- **Almost:** one edit (Levenshtein distance 1, after the normalisation above) from an accepted answer of 5 or more letters, not counting a leading article. The spelling is shown and the card is requeued, as for a wrong answer.
- **Wrong:** everything else. A mistake in or next to an article anywhere in the answer (`der`/`die`/`das`, and the case and number forms `den`/`dem`/`des` and `ein`/`eine`/`einen`/`einem`/`einer`/`eines`) is always wrong, even when it is one edit away.

## Flashcards

`renderFlashcardLesson()` in `src/learn/flashcards.ts` runs a typed-flashcard lesson for a list of vocab items, built on the typed-answer field. Each item is asked DE→EN (any listed English meaning is accepted) and EN→DE (nouns must include their article, e.g. `der Pförtner`); all DE→EN cards come first. A correct answer moves on; after a wrong answer, "almost" or "I don't know", the correct answer is shown until Continue (or Enter) and the card is requeued `REQUEUE_GAP` (3) cards later. The lesson ends only when every card has been answered correctly. It is not yet mounted in a lesson route.

Items the learner hasn't seen are introduced first: the lesson starts with one "New word" card per unseen item, showing the German, playing its audio and asking for the English meaning from up to `INTRO_OPTIONS` (4) options (wrong options are other lesson items' meanings, then the optional `distractors`). Each of these is asked once, right or wrong; after a wrong choice the answer is shown until Continue. From then on the item is only asked as typed cards. Whether an item is seen comes from the `isSeen` option (default: nothing seen); `seenItemIds(attempts)` treats any item with a recorded attempt as seen, so recording the first-exposure answer from `onAnswer` (its card has `kind: 'intro'`) marks the item seen. Audio is played by the `playAudio` option: `createAudioPlayer()` in `src/learn/first-exposure.ts` plays the item's clip (from the downloaded audio pack when offline) and falls back to the browser's German speech synthesis when the item has no clip or it can't be played; the default uses speech synthesis only.

## Pattern variations

`renderPatternLesson()` in `src/learn/pattern-variation.ts` runs a grammar lesson for one `GrammarPattern`. It opens on the pattern's title, explanation and its examples (German with English); "Start variations" replaces them with the variation prompts, one at a time in the typed-answer field (German). Any of a variation's listed `answers` is accepted. Each variation has an `id`, unique within its pattern and never changed once published; its card id is `<pattern id>:<variation id>`, so review history stays with the right variation when variations are added, removed or reordered. A correct answer moves on; after a wrong answer, "almost" or "I don't know", the answer is shown until Continue (or Enter) and the prompt comes back `REQUEUE_GAP` (3) prompts later, using the flashcards' `FlashcardQueue`. The lesson ends only when every variation has been answered correctly. Content validation requires each grammar pattern to have 2–4 examples and 6–10 variations (`PATTERN_EXAMPLES`, `PATTERN_VARIATIONS` in `src/content/schema.ts`). It is not yet mounted in a lesson route.

## Minigames

Speed-mode bonus games live in `src/minigames/`. A game implements the `Minigame` interface (`minigame.ts`): an `id` (used in `#/speed/<id>`; never change it once published), a `title`, a `description`, and `start(ctx)`, which renders into `ctx.root` and returns an optional session whose `stop()` is called if the learner leaves mid-game. The context gives the game the shared content bundle (`ctx.content`, the same `content/bundle.json` the lessons use, so games need no content of their own), a `random` source, `addScore(points)` (negative to take points away) and `end()`.

- Register a game by adding it to `MINIGAMES` in `registry.ts`. `pickRandomGame()` picks the bonus game.
- `runMinigame()` (`runner.ts`) runs a round: it shows the score, and when the game calls `end()` it calls the reward hook (`onReward`, given to `mountSpeed()`) once with `{ gameId, score, endedAt }`, then shows the final score with Play again. Leaving mid-game stops the round without a reward. A round marks the lesson active, so the reload prompt waits.
- `pickDistractors(answer, candidates, count)` (`distractors.ts`) picks decoys for multiple-choice games: the candidates closest to the answer by Levenshtein distance, after the typed-answer normalisation. The answer itself (in any spelling the grading rules accept) and repeated texts are never offered; ties are broken at random. Pass `text` to compare records (e.g. `(item) => item.de`).

### Weg zur Bühne

The first game (`src/minigames/weg-zur-buehne/`). The Inspizient calls you somewhere in the house (`Frau Neumann, bitte in die Maske!`), which starts a `SECONDS` (30) countdown, and the Pförtner's directions are spoken (browser speech synthesis, as for words without a clip) and shown. Drag along the corridors of the floor plan (or use the arrow keys on the map) and tap the correct door. The correct door scores `ARRIVAL_POINTS` (10) plus a point per second left; a wrong door or running out of time costs one of `LIVES` (3). Tapping a phrase shows its English and costs `TRANSLATION_COST` (2) points the first time. A round plays up to `ROUTES_PER_LEVEL` (3) routes from each level, level 1 first; level 2 gives stage directions "von der Bühne aus gesehen" (the audience is at the bottom of the plan, so the stage's left is the plan's right).

- The floor plan and routes are in `house.ts`, not the content bundle: the schema has no record kind for maps yet. Their German needs a native-speaker check.

