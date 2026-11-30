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

New versions are not activated automatically: the app shows a "Reload" prompt so a drill isn't interrupted.
