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

Audio is not precached. The build writes `content/packs.json` with one audio pack per track, listing the track's audio files (from `content/`, including generated clips, see below), their sizes and whether each is `tts` or `recorded`. In Settings, each pack shows its size and can be downloaded into the `probe-audio` cache, which the service worker serves audio from. Audio files that are referenced but missing are left out of their pack, with a build warning.

The app also requests persistent storage (`navigator.storage.persist()`) and shows the result in Settings.

## Generated audio

German clips are generated with Google Cloud Text-to-Speech in GitHub Actions (`.github/workflows/tts.yml`, code in `src/tts/`), never during `npm run build`. Native-speaker recordings (#64) replace them clip by clip.

- **What gets a clip:** every `audio` record with `source: "tts"` (it speaks its `transcript`, or the text of the conversation node or story using it), and every conversation node prompt and story without an `audioId`. Records whose audio is `recorded` never get one: to replace a generated clip, add the recording as a `recorded` audio record and point the item's `audioId` at it.
- **Voices:** one validated cast mapping, read from the JSON block under "Voice assignment" in each `docs/characters/<characterId>.md` (`characterId`, `speakerAliases`, `voice`). A record's explicit `characterId` (on a conversation node, or on an audio record such as a spoken reward) wins; otherwise the conversation `speaker` is matched against the cast ids and aliases (ignoring case), so `Pförtner` is Karl and `Dirigent` is Maestra Vera. Each character always gets its exact voice; ids, aliases and voices must each be unique, and an unknown `characterId` fails the build. Speakers with no cast match (e.g. `KBB`) keep one of `de-DE-Neural2-G` / `de-DE-Neural2-H`, chosen from the speaker label; narration (stories, vocab) picks one of them from the item id. All voices get plain-text input at native pace and pitch.
- **Format:** Google returns LINEAR16; ffmpeg normalises to −16 LUFS (`loudnorm=I=-16:TP=-2:LRA=11`) and encodes mono MP3, 24 kHz, 48 kbps. Every encoded clip is checked with ffprobe.
- **Reuse:** each clip's key is a hash of the spoken text, the voice name and locale and the synthesis/encoding settings (`SYNTHESIS` in `src/tts/plan.ts`), and the file is `content/tts/<key>.mp3`. Existing files are reused, so unchanged content (or renaming a speaker without changing the voice or text) costs no API calls; a changed text or voice gets a new clip and the old one is removed. `content/tts/manifest.json` lists every clip's target, voice and text for review. `content/tts/` is written only by the workflow, separately from `content/bundle.json`.
- **Build:** the build works out the same keys and attaches each generated clip that exists to its record (`tts.<record id>` for derived ones), so it lands in its track's pack. Clips not generated yet are left out and the app falls back to browser speech.

### Workflow

On every push to `main` (once enabled) and on manual dispatch, `tts.yml` runs one generation at a time. It starts from the latest `main`, adds the pending `tts` branch as a second parent and its clips, runs `npm run tts -- --plan` (no credential, no API calls), installs ffmpeg only if something has to be synthesised, then `npm run tts`. If the audio differs it pushes the `tts` branch (always a fast-forward) and opens the `tts` → `main` PR, or updates the open one; with no audio change it pushes nothing and opens nothing. A failure (e.g. a voice Google refuses, named in the error; no other voice is substituted) stops before the push, leaving the open PR as it was. The audio PR is reviewed and merged by hand.

Manual dispatch with mode `audition` synthesises each cast member's audition line into the `probe-tts-audition` artifact, with measured loudness in the run summary.

**Credentials and settings:**

- `GCP_TTS_KEY` (Actions secret, existing): the Google service-account key JSON, exchanged for an OAuth token in `src/tts/google.ts` (an API key also works). It stays in Actions and is only used when something has to be synthesised.
- The PR is opened with `GITHUB_TOKEN` (`contents: write`, `pull-requests: write`). This needs **Settings → Actions → General → Workflow permissions → "Allow GitHub Actions to create and approve pull requests"**. Pushes and PRs made with `GITHUB_TOKEN` don't trigger other workflows, so PR checks wouldn't run on the audio PR; Probe has no PR checks today. If checks are added, create a GitHub App installation token or a fine-grained token for this repository only (Contents and Pull requests: read and write) and store it as the `TTS_PR_TOKEN` secret; the workflow then uses it for the push and the PR.
- Automatic runs on `main` are off until the repository variable `TTS_AUTO_GENERATE` is `true`, so the cast voices can be auditioned first. Manual `generate` runs work regardless.

**Google's terms:** use of the generated audio, including shipping it in the app, is governed by the Google Cloud terms for Text-to-Speech; see [Text-to-Speech basics](https://docs.cloud.google.com/text-to-speech/docs/basics) and the Google Cloud Terms of Service.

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
