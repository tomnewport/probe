# PR #76 test log (sha d4769a7, issue #12)

## Commands
- `npm ci`: pass
- `npm run build` (`tsc --noEmit && vite build`): pass (precache 12 entries)
- `npm test` (vitest): 3 files, 21/21 tests pass (7 in `src/learner/idb.test.ts`)

## Real-browser IndexedDB checks (Chromium via Playwright, `idb.cjs`)
Dev server on the worktree; module loaded with `import('/src/learner/idb.ts')` in page.evaluate.
- Wrote 1 progress, 3 review schedules, 2 attempts (responseMs 1234/4321), 3 settings (false, 0.9, null). `putProgress` returned `updatedAt` stamped; attempt got a UUID id.
- Reloaded page, reopened repository: all records present. Raw IndexedDB: `probe-learner@1`, stores attempts/progress/reviews/settings, indexes attempts[at,itemId], reviews[due]. Every record in every store has string `id` and numeric `updatedAt`. Screenshot: `idb-after-reload.png`.
- `listDueReviews(now)` -> [w2, w1] (soonest first, future w3 excluded). `listAttempts({from,to})` half-open range correct. `getSetting('sound')` -> false; missing key -> undefined.
- Migration: reopened with `[...MIGRATIONS, v2]` where v2 adds a progress index and rewrites settings via cursor. DB -> version 2, new `status` index present, all settings rewritten, progress kept.
- Downgrade: opening with stock MIGRATIONS on the v2 DB rejects with `VersionError` (not silently corrupted).
- Version change across connections: connection A open at v2, B upgrades to v3 in 1ms (onversionchange closes A; no blocked event).
- Console errors: none.

## App regression (`vite preview`, `app.cjs`)
- Phone 390x844 and desktop 1280x800, DPR 2: page renders, SW active, no console errors. `phone.png`, `desktop.png`.
- Offline reload after SW ready: both load from cache ("Offline: running from cache"). `phone-offline.png`, `desktop-offline.png`.

## Notes (non-blocking)
- README: the new "Learner state" section is inserted above the existing line "New versions are not activated automatically...", so that service-worker sentence now reads as part of the Learner state section.
- `npm ci` reports existing audit advisories (unchanged by this PR beyond adding fake-indexeddb as a devDependency).
