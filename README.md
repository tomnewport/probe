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

## Offline

The service worker precaches the app shell plus `content/bundle.json` and `content/packs.json`, so after the first load the app works in airplane mode.

Audio is not precached. The build writes `content/packs.json` with one audio pack per track, listing the track's audio files (from `content/`) and their sizes. In Settings, each pack shows its size and can be downloaded into the `probe-audio` cache, which the service worker serves audio from. Audio files that are referenced but missing are left out of their pack, with a build warning.

The app also requests persistent storage (`navigator.storage.persist()`) and shows the result in Settings.

New versions are not activated automatically: the app shows a "Reload" prompt so a drill isn't interrupted.

## Typed answers

Learn mode's typed answers use `renderTypedAnswer()` in `src/learn/typed-answer.ts`. The field has autocomplete, autocorrect, autocapitalize and spellcheck off, has no Submit button (the answer is accepted on the keystroke that makes it correct), and offers "I don't know" to reveal the answer. Tolerance rules are a pluggable `Matcher` returning `correct`, `almost` or `wrong`; only `correct` accepts while typing, and Enter commits the field and reports the matcher's verdict (`almost` or `wrong`), showing the answer. The default, `exactMatch`, only ignores surrounding whitespace.

## Flashcards

`renderFlashcardLesson()` in `src/learn/flashcards.ts` runs a typed-flashcard lesson for a list of vocab items, built on the typed-answer field. Each item is asked DE→EN (any listed English meaning is accepted) and EN→DE (nouns must include their article, e.g. `der Pförtner`); all DE→EN cards come first. A correct answer moves on; after a wrong answer, "almost" or "I don't know", the correct answer is shown until Continue (or Enter) and the card is requeued `REQUEUE_GAP` (3) cards later. The lesson ends only when every card has been answered correctly. It is not yet mounted in a lesson route.

Items the learner hasn't seen are introduced first: the lesson starts with one "New word" card per unseen item, showing the German, playing its audio and asking for the English meaning from up to `INTRO_OPTIONS` (4) options (wrong options are other lesson items' meanings, then the optional `distractors`). Each of these is asked once, right or wrong; after a wrong choice the answer is shown until Continue. From then on the item is only asked as typed cards. Whether an item is seen comes from the `isSeen` option (default: nothing seen); `seenItemIds(attempts)` treats any item with a recorded attempt as seen, so recording the first-exposure answer from `onAnswer` (its card has `kind: 'intro'`) marks the item seen. Audio is played by the `playAudio` option: `createAudioPlayer()` in `src/learn/first-exposure.ts` plays the item's clip (from the downloaded audio pack when offline) and falls back to the browser's German speech synthesis when the item has no clip or it can't be played; the default uses speech synthesis only.
