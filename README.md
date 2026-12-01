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

## Score excerpts

Score drills use pre-engraved excerpts: an SVG plus a JSON map of where each bar, beat, rehearsal mark and marking is, so phones only display an image and hit-test taps. Nothing is engraved on the device.

- Each excerpt lives in `content/scores/<name>/`: the source `excerpt.mei` (MEI 5), and the generated `excerpt.svg` and `map.json`, which are checked in. Its record in the bundle's `scores` points at the SVG and map and records the excerpt's `source` and `rights` (only public-domain or original material).
- `npm run engrave` engraves every excerpt (`scripts/engrave.ts`, `src/score/engrave.ts`); `npm run build` runs it before `vite build`. A test fails if the checked-in output differs from a fresh engraving, and the build fails if a referenced SVG or map is missing or invalid. Both files are precached.
- The map's shape is `ScoreMap` in `src/score/map.ts`. Boxes are `[x, y, width, height]` in the SVG's `viewBox` units. Bars tile the page: each system's bars run barline to barline, with the first bar reaching the left page edge (margin, staff label and clef) and the last reaching the right edge, and vertically halfway to the next system, so lyrics count and every tap lands in exactly one bar, and beats tile their bar from each beat's first note; a beat inside a long note is placed proportionally. An incomplete first bar is an Auftakt and its beats are numbered from the end of the bar (beat 4 in 4/4). Markings are `tempo`, `dir`, `dynam`, `fermata`, `hairpin` and `breath` elements, with their MEI text. `words` lists the sung text word by word (syllables joined by their `wordpos`, punctuation dropped), with the bars each word is sung in.
- Measures, rehearsal marks (`reh`) and markings need an `xml:id` in the MEI: the map and SVG use it, so later content can refer to it. One meter per excerpt for now.

**Why Verovio, not LilyPond:** Verovio is an npm package (WebAssembly), so it runs in Node with `npm ci`, locally and in CI, with no system install. It reads MEI (and MusicXML) and keeps each element's `xml:id` in the SVG, and it reports bounding boxes and a timemap, which is what the bar/beat map is built from. LilyPond needs a native binary and its SVG doesn't carry element ids or musical timing, so the map would have to be reconstructed. The Verovio version is pinned exactly, because a new version can change the engraving.

## Find the place

`renderFindThePlaceDrill()` in `src/speed/find-the-place.ts` is a Speed drill on a score excerpt: the learner hears where the conductor wants to start and taps that bar. Each instruction plays first; the excerpt appears when it has finished, and the timer starts then. If the instruction can't be heard (no speech synthesis, an error or a timeout), it is shown in writing before the excerpt appears. "Listen again" replays it without resetting the timer. A tap anywhere in the bar's map box counts (`barAt()`; on a shared barline the first bar wins). Each bar also has a keyboard-focusable target. A correct tap moves on; after a wrong one the instruction is shown in writing and the right bar is highlighted until Continue. Each answer is stored as an attempt that records what was asked: `itemId` is the score's id and the asked bar's id (`score.abendlied#m7`), `exerciseType` names the anchor kind (`find-the-place:bar`, `:rehearsal`, `:auftakt` or `:word`), and `answer` is the tapped bar's number, with the response time.

- `buildPlaceQuestions()` derives the instructions from the map, in German, with four kinds of anchor: bar number (`Takt 5`), rehearsal mark (`Buchstabe A`, `Ziffer 12`, up to three bars after or two before it: `Zwei Takte nach Buchstabe A`, never counting into an Auftakt), the Auftakt (`Vom Auftakt`), and a word of the text (`Bei „Licht“`, only for words sung in one bar that occur once). `pickPlaceQuestions()` takes the kinds in turn so a drill mixes them.
- Instructions have no recorded or pre-generated clips yet (#73), so they are spoken with the browser's German speech synthesis (`speakInstruction()`); the `playInstruction` option is where clips will plug in.
- The SVG is inlined and drawn in `currentColor`, so it follows dark mode, and is labelled `Score: <title>`. `loadExcerpt()` fetches the SVG and map from the precached content folder. The drill is not yet mounted in a route or on the Today screen.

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

The bottom tab bar (a left rail on wide screens) has four tabs: Today, Syllabus, Phrasebook and Progress. Settings opens from the header. Screens are `section[data-screen]` elements in `index.html`; `src/shell/` shows the right one for the URL.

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
