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
npm run e2e       # user-journey tests (Playwright, against the production build)
```

## User journeys

The backlog is split into components; journeys check that a learner can get through the app they make. Each journey has a spec in `docs/journeys/` (steps, and the issues that deliver each) and a Playwright test in `e2e/` that walks it at phone and desktop sizes, against the production build so the service worker and offline mode are real. A step not buildable yet is `test.fixme` with its issue number in the title; that issue's builder turns it on. J1 (`docs/journeys/j1-first-week.md`) is the MVP journey. `npm run e2e` needs Playwright's Chromium (`npx playwright install chromium` on a fresh machine).

## Content

All course content lives in `content/bundle.json`, shaped by the schema in `src/content/schema.ts` (tracks, lessons, vocab items, grammar patterns, conversation nodes, stories, score excerpts, spoken lines and audio clips). `npm run build` validates it and fails on invalid content, including duplicate ids and references that don't resolve.

- Every record has an `id` that is unique across the bundle. Never change or reuse an id once published: learner progress refers to it.
- `version` is the content version. Increase it whenever published content changes.
- A lesson's optional `nativeCheck` notes whether a native speaker has checked its German: `pending`, or `checked` with `by` and `date` (`YYYY-MM-DD`).
- **Cast:** the named characters are defined only by their sheets in `docs/characters/<characterId>.md`. The build reads each sheet's name (`# ` heading), role (the opening line, before ` · ` and without its bracketed gloss), pose images (`<characterId>-<pose>.png`) and the JSON `voice assignment` block (`characterId`, `speakerAliases`, `voice`), and emits the validated list as `content/cast.json`. It fails on a malformed block, a duplicate `characterId` or an alias claimed by two characters (compared ignoring case). Dialogue names its speaker with `speaker` (matched against cast ids and aliases) and may add an explicit `characterId`; an unknown `characterId` fails the build, and a `speaker` with no match (e.g. `KBB`) is a build warning, is shown as authored and keeps a fallback voice. `resolveSpeaker()` in `src/content/cast.ts` is the one mapping, used by the UI (`speakerLabel()`, e.g. "Karl · Pförtner") and the TTS generator.

## Character videos in lessons

A lesson can place videos from the cast's square video feed among its steps (#136): `videos` lists `{ "postId", "placement" }`, where `postId` is a post's stable id from `docs/feed/posts-001-020.json` and `placement` is `before` (after the lesson's scene, before its exercises) or `after` (once the exercises are done, before the checkpoint). The build fails if a post id is unknown or its video isn't published in `docs/feed/media-manifest.json` (`checkLessonVideos()` in `src/video-feed/output-plugin.ts`); the post's dialogue, caption and questions are never copied into the bundle.

- The step (`renderVideoStep()` in `src/learn/video-step.ts`) uses the feed's player under the lesson policy: no answer clock, controls kept for replays, the two questions one at a time, then feedback that shows the right answer to any missed question, and Continue.
- Each answer is an attempt with `exerciseType: 'video-lesson-listening'` on `<post id>#q<n>`. It is recognition, not recall: it is never scheduled for review, and it never likes or defers the post in the feed. It counts towards the checkpoint with the lesson's other answers.
- Coming back to an unfinished lesson, a video whose questions were already answered replays without them. Repeating a completed lesson asks them again.
- The video downloads for offline use when first played, like the feed's. Offline and not downloaded, the step says so and offers Retry video and Skip video.

## Score excerpts

Score drills use pre-engraved excerpts: an SVG plus a JSON map of where each bar, beat, rehearsal mark and marking is, so phones only display an image and hit-test taps. Nothing is engraved on the device.

- Each excerpt lives in `content/scores/<name>/`: the source `excerpt.mei` (MEI 5), and the generated `excerpt.svg` and `map.json`, which are checked in. Its record in the bundle's `scores` points at the SVG and map and records the excerpt's `source` and `rights` (only public-domain or original material).
- `npm run engrave` engraves every excerpt (`scripts/engrave.ts`, `src/score/engrave.ts`); `npm run build` runs it before `vite build`. A test fails if the checked-in output differs from a fresh engraving, and the build fails if a referenced SVG or map is missing or invalid. Both files are precached.
- The map's shape is `ScoreMap` in `src/score/map.ts`. Boxes are `[x, y, width, height]` in the SVG's `viewBox` units. Bars tile the page: each system's bars run barline to barline, with the first bar reaching the left page edge (margin, staff label and clef) and the last reaching the right edge, and vertically halfway to the next system, so lyrics count and every tap lands in exactly one bar, and beats tile their bar from each beat's first note; a beat inside a long note is placed proportionally. An incomplete first bar is an Auftakt and its beats are numbered from the end of the bar (beat 4 in 4/4). Markings are `tempo`, `dir`, `dynam`, `fermata`, `hairpin` and `breath` elements, with their MEI text. `words` lists the sung text word by word (syllables joined by their `wordpos`, punctuation dropped), with the bars each word is sung in, the box of each syllable's note (`notes`) and whether punctuation ends a phrase there (`phraseEnd`). Each bar also has the box of its staff lines (`staff`).
- Measures, rehearsal marks (`reh`) and markings need an `xml:id` in the MEI: the map and SVG use it, so later content can refer to it. One meter per excerpt for now.

**Why Verovio, not LilyPond:** Verovio is an npm package (WebAssembly), so it runs in Node with `npm ci`, locally and in CI, with no system install. It reads MEI (and MusicXML) and keeps each element's `xml:id` in the SVG, and it reports bounding boxes and a timemap, which is what the bar/beat map is built from. LilyPond needs a native binary and its SVG doesn't carry element ids or musical timing, so the map would have to be reconstructed. The Verovio version is pinned exactly, because a new version can change the engraving.

## Find the place

`renderFindThePlaceDrill()` in `src/speed/find-the-place.ts` is a Speed drill on a score excerpt: the learner hears where the conductor wants to start and taps that bar. Each instruction plays first; the excerpt appears when it has finished, and the timer starts then. If the instruction can't be heard (no speech synthesis, an error or a timeout), it is shown in writing before the excerpt appears. "Listen again" replays it without resetting the timer (a replay that is cut off doesn't write it out). A tap anywhere in the bar's map box counts (`barAt()`; on a shared barline the first bar wins). Each bar also has a keyboard-focusable target. A correct tap moves on; after a wrong one the instruction is shown in writing and the right bar is highlighted until Continue. Each answer is stored as an attempt that records what was asked: `itemId` is the score's id and the asked bar's id (`score.abendlied#m7`), `exerciseType` names the anchor kind (`find-the-place:bar`, `:rehearsal`, `:auftakt` or `:word`), and `answer` is the tapped bar's number, with the response time.

- `buildPlaceQuestions()` derives the instructions from the map, in German, with four kinds of anchor: bar number (`Takt 5`), rehearsal mark (`Buchstabe A`, `Ziffer 12`, up to three bars after or two before it: `Zwei Takte nach Buchstabe A`, never counting into an Auftakt), the Auftakt (`Vom Auftakt`), and a word of the text (`Bei „Licht“`, only for words that are sung in a single bar, by any staff or verse). `pickPlaceQuestions()` takes the kinds in turn so a drill mixes them.
- Instructions have no recorded or pre-generated clips yet (#73), so they are spoken with the browser's German speech synthesis (`speakInstruction()`); the `playInstruction` option is where clips will plug in, and `stopInstruction` stops one still playing when the drill is destroyed.
- The SVG is inlined and drawn in `currentColor`, so it follows dark mode, and is labelled `Score: <title>`. `loadExcerpt()` fetches the SVG and map from the precached content folder. The drill is played from the Speed screen and Today (see Speed drills).

## Mark it in

`renderMarkItInDrill()` in `src/speed/mark-it-in.ts` (`#/speed/mark-it-in`, #45): the conductor gives a change, and the learner pencils it into an excerpt with Strich, Atem, Fermate, p, f, cresc., dim. or radieren, then presses Check. Journey: [J26](docs/journeys/j26-score-replies.md).

- **Marks belong to bars and words, not pixels** (`src/speed/marks.ts`): a cut has a first and a last bar (tapped in either order), a dynamic a bar, and a breath or fermata a word. A tap is hit-tested against the map; each word's area runs from its note to the next one's (`wordRegions()`), using the `notes` box the map keeps for each syllable. `checkMarks()` compares the page with what was asked: anything missing, not asked for or wrongly rubbed out makes it wrong.
- **Instructions** are derived from the map (`pickMarkQuestions()`): one each of a cut, a breath, a fermata, a dynamic and a mark to rub out, then one with two changes. Cuts are said `bis einschließlich Takt 5`, so the last bar is never in doubt. Breaths go after a noun or the end of a phrase (the word's `phraseEnd`), and bars with a printed dynamic or fermata aren't given another. An excerpt that can't give a kind gets more of the others.
- **Read-back:** after Check, right or wrong, the learner reads the change back out loud, then Compare shows and speaks a model (`Also: Strich von Takt 3 bis einschließlich Takt 4.`). It isn't graded.
- One attempt per instruction, `mark-it-in:<kind>` (`strich`, `atem`, `fermate`, `dynamik`, `radieren`, `zwei`), on the first bar it names, timed from the score appearing to Check.
- Excerpts are assumed to be one vocal line. The German is generated from templates and needs a native-speaker check.

## Which edition?

`renderWhichEditionDrill()` in `src/speed/which-edition.ts` (`#/speed/which-edition`, #46): the conductor names a bar or rehearsal mark that isn't in the learner's excerpt, and the learner picks one of four German replies. Journey: [J26](docs/journeys/j26-score-replies.md).

- **`ask`:** the conductor gives only the missing place (`Wir fangen bei Takt 131 an.`), so the right reply asks for the text. Agreeing, guessing a bar, or only saying the bar doesn't exist is wrong, and the drill says why.
- **`reconcile`:** the conductor adds a word or rehearsal mark both editions have (`…, bei „Licht“`), so the right reply gives the learner's own bar number.
- Half the questions are of each kind, and each has its own conductor's numbering. Attempts are `which-edition:ask` and `which-edition:reconcile`, on the bar meant. The German needs a native-speaker check.

Both drills play the conductor through `conductorTurn()` (`src/speed/conductor-turn.ts`): spoken first (speech synthesis, until there are clips), written out only if it can't be heard, with the timer starting when the score appears.

## Tap a marking

A `score` lesson (`probe.partitur.zeichen`, "Markings in the score", in the Probe track; also Wagner's "Evening Star: Read the dynamics") shows an engraved excerpt whose German markings can be tapped (`renderScoreMarkings()` in `src/learn/score-markings.ts`). Each marking is boxed and haloed (pulsing until opened, then ticked). Tapping one opens a card that floats over the score beside it (or directly under the score when that would cover another marking): the word and its meaning, the form as printed when it differs, "In rehearsal" with how a conductor says it, and "Add to review", which adds the word's typed flashcards to the review deck like the Phrasebook does. The word and then the rehearsal phrase play automatically (clip, or speech synthesis); each has a speaker button that replays it and pulses while it plays, and tapping another marking, × or Escape stops the audio. Done appears only once every marking has been opened.

- A score record lists its tappable markings in `markings`: each `markingId` (from the map) with a `vocabId` (the word) and a `usageId` (a vocab phrase). Markings not listed, such as Italian dynamics, aren't tappable. Validation fails on an unknown vocab id or a repeated marking, and the build fails if a `markingId` isn't in the excerpt's map.
- Each marking button covers its map box (at least 44 px for touch), is outlined, and is named `Marking: <text>` for keyboard and screen-reader use.

## Learner state

Progress, review schedules, attempts (with response times) and settings are stored in IndexedDB. UI code uses the `LearnerRepository` interface in `src/learner/repository.ts`, never IndexedDB directly; `openLearnerRepository()` in `src/learner/idb.ts` returns the IndexedDB implementation.

- Every record has an `id` and an `updatedAt` (epoch ms, set on every write) so a later sync or import can merge record by record.
- Schema changes are append-only migrations in `MIGRATIONS` (`src/learner/idb.ts`); the database version is the number of migrations.

### Export and import

Settings → Your progress exports every learner record to a JSON file (`probe-progress-<date>.json`) and imports one, e.g. when changing phones before sync exists. The file format is in `src/learner/backup.ts`: `format: "probe-progress"`, a format `version` (increase it, and keep reading older versions, whenever the file's shape changes), `exportedAt` and the records of each store.

- Import validates the whole file first (`parseBackup`) and writes nothing until the learner confirms: **Merge** keeps the more recent copy of each record by `updatedAt` (this device's on a tie) plus records found on only one side; **Replace** deletes this device's records first.
- Imported records keep their `updatedAt`. `LearnerRepository.importRecords` writes them in one transaction, so a failed import changes nothing.

### Review scheduling

`src/learner/scheduler.ts` schedules reviews with SM-2 (not FSRS: attempts are only right or wrong, and there is no history to fit FSRS to yet). A correct answer gives intervals of 1 day, 6 days, then the previous interval times the card's ease; a wrong one makes the card due again straight away and lowers its ease (once per forgetting: missing it again while it is relearning doesn't lower it further). Each card (e.g. `<item id>:de-en`) has its own `ReviewSchedule`.

- `recordReview(repo, cardId, attempt)` stores an attempt (with its `cardId`, linking it to the card's schedule) and reschedules the card from the attempt's time. First-exposure multiple choice (`exerciseType: 'first-exposure'`) is recognition, not recall, so it is stored but doesn't schedule anything.
- `dueCount(repo, now)` is the number of reviews due at `now`, for the Today screen. Items not yet introduced aren't counted.
- **Review sessions** (`src/reviews/`): Today's Reviews card starts one at `#/reviews` when anything is due. `pickReviewCards()` takes the due cards most overdue first, at most `REVIEW_SESSION_CAP` (20) a session, so the rest stay due. Each is asked with the lesson's flashcard renderer as its lesson asks it: a vocab card in its direction (`:de-en` / `:en-de`), a grammar variation (`<pattern id>:<variation id>`) in the typed-answer field, and a conversation prompt (its node id) on its own, self-graded. Every answer goes through `recordReview` as it is given, a missed card comes back later in the session, and the end screen shows how many were reviewed and today's goal.

## Offline

### Video feed

Today’s **Video card** (#161, `src/today/video-card.ts`) comes straight after the Learn card: one square cast video a day, fronted by the post’s own `@username` and avatar, with its German caption. Watch it, then answer its two English comprehension questions one at a time. Both answers correct likes the post (“Liked!”); otherwise it is deferred and the card says “No like this time. This post will return later.” for the rest of the day. The day’s post is picked from those not liked and not cooling down, seeded by the date, and kept once picked (`video-feed.today` in learner settings), so it is the same all day and after a reload. With nothing left, the card says “You’re all caught up” with the liked count. It doesn’t count towards the daily goal. **Liked videos** (`#/videos`, `src/video-feed/videos.ts`) replays the liked posts without questions; the old `#/speed/video-feed` route redirects there. The feed’s rules (reserve, timed answers, attempts, like or defer) live once in `src/video-feed/play.ts`.

- Initial defaults: **8 seconds per question**, starting after playback and once the choices render; **10 minutes before a missed post returns**, measured from the completed pair (`ANSWER_MS`, `COOLDOWN_MS` in `play.ts`). Starting a post also reserves it for ten minutes, so leaving/reloading mid-video or mid-question cannot immediately retry it. Pausing an unfinished clip is allowed; the answer timer pauses while the app is in the background. Feedback never identifies the right answer, even between questions; a timeout counts as wrong and still moves to the second question.
- `src/video-feed/output-plugin.ts` joins `docs/feed/posts-001-020.json` to **only the entries in `docs/feed/media-manifest.json`**. The first ten rendered clips ship unchanged, including their assigned voices; queued audio-only posts never produce cards. Stable IDs and authored questions are reused. The build rejects duplicate/missing IDs, invalid question pairs/answer keys, nonsquare metadata and missing/changed-size video files. To publish more posts, add finished clips and their metadata to the ready-media manifest; no UI change is needed.
- `npm run feed-posters` extracts 480 px preview frames with ffmpeg (≤60 KB each) into `public/feed-posters/`; commit them when adding/changing a video. These are lazy-loaded and cached on demand too. Normal builds require no ffmpeg.
- Only the selected post owns a video source. Switching posts, scrolling the active liked post out of view, navigating away or finishing stops playback and destroys timers/listeners. Clips have native, keyboard-accessible controls; usernames, German captions and questions stay outside the square frame.
- Metadata (`content/video-feed.json`) is precached. Content-hashed MP4s under `feed-videos/` are **excluded from the app-shell precache**. Watching a post first downloads a full copy into `probe-feed-videos` and then plays it from there, so the service worker serves every byte range of that playback from the cache, online and offline. (Chromium fails a video load whose byte ranges switch from network responses to cached ones partway through, so the copy is never saved while the network copy is still playing.) If saving fails, the video still plays from the network. The UI confirms **Available offline** after saving, and reports missing downloads and playback errors. Offline storage remains subject to browser eviction. The app does not download the future 100-video library at installation.
- Per-post likes and retry timestamps live in learner settings (`video-feed.post.<stable id>`); every question is an append-only `video-feed-listening` attempt (`<post id>#q1` / `#q2`) with the chosen answer or `timeout`, correctness and response time. These records survive reloads and participate in existing progress export/import. They do not schedule typed-vocabulary reviews. Supported browsers use Web Locks so simultaneous tabs can’t like a post twice.
- `src/video-feed/model.ts` and `renderVideoPost()` in `src/video-feed/player.ts` are shared building blocks for lesson integration (#136). Explicit `feed`, `lesson` (untimed, replayable) and `collection` policies keep feed likes/cooldowns outside the player. Authored lesson placements are tracked separately in #136.

Focused checks: `npm test -- src/video-feed src/today/video-card.test.ts src/offline/precache.test.ts`; browser journey on phone and desktop: `npm run e2e -- e2e/j12-todays-video.spec.ts` ([J12](docs/journeys/j12-todays-video.md)).

The service worker precaches the app shell plus `content/bundle.json` and `content/packs.json`, so after the first load the app works in airplane mode.

Audio is not precached. The build writes `content/packs.json` with one audio pack per track, listing the track's audio files (from `content/`, including generated clips, see below), their sizes and whether each is `tts` or `recorded`. In Settings, each pack shows its size and can be downloaded into the `probe-audio` cache, which the service worker serves audio from. Audio files that are referenced but missing are left out of their pack, with a build warning.

The app also requests persistent storage (`navigator.storage.persist()`) and shows the result in Settings.

## Character images

The pose PNGs in `docs/characters/` are the art reference and are never served (about 11 MB). The app uses web-sized copies in `public/characters/`, which are committed:

- `npm run characters` (`scripts/characters.mjs`, `src/characters/generate.ts`) regenerates them with `sharp`, a devDependency. Run it after adding or changing a pose and commit the output; `npm run build` only copies the committed files and doesn't need `sharp`.
- Each pose is a transparent WebP 480 px tall at `characters/<characterId>-<pose>.webp`, and each character has a square 128 px head-and-shoulders avatar, cropped from the `neutral` pose, at `characters/<characterId>-avatar.webp`. The pale outer rim and transparency are kept, so they work on light and dark backgrounds.
- Budgets: each pose ≤ 60 KB and each avatar ≤ 15 KB (1 KB = 1000 bytes). The script lowers the WebP quality until an image fits, and fails if it can't. `src/characters/budget.test.ts` checks every committed image against the cast, the budgets, its size and its transparency.
- `content/cast.json` lists each character's `images`: the `avatar` and one entry per pose, each with `src` (relative to the app base) and `alt` (e.g. "Karl, reward pose"; the avatar's alt is the name).
- Caching: character images are not precached. The service worker caches each one in the `probe-images` cache (cache first, no expiry) the first time it is shown, so it works offline from then on. Each `src` in `content/cast.json` ends in `?v=<content hash>`, so after an image is regenerated the next app update points at a new URL and the new image is fetched; the old copy is never served again. `characterImg()` in `src/characters/image.ts` returns the `<img>` at once, loads it lazily and removes it if it is missing or uncached offline, so a picture never holds up an exercise or reward: the text and audio carry on.

## Character scenes

A lesson, a grammar pattern or a conversation prompt may carry a `scene`: one or two cast characters (`characterId`, each in a `neutral`, `action` or `reward` pose) and 1–4 lines (`characterId`, `de`, `en`, optional `audioId`), each spoken by one of the scene's characters. The build fails on a character not in the cast or a pose its sheet doesn't have. Scene lines have no ids: a line's generated clip is `tts.<owner id>.scene.<line number>`, in its character's voice, and its audio goes into the pack of the track the scene belongs to.

`renderScene()` (`src/learn/scene.ts`) shows the scene before the exercise it introduces: the lesson's own scene, then a grammar pattern's, before the exercises; a conversation prompt's before that prompt is asked. Each character's pose image (`characterImg()`, so a missing image never holds it up) stands under a full-width speech bubble whose tail points at the speaker, with the name as in dialogue ("Karl · Pförtner"). The bubble has a speaker icon to replay the line and a small DE/EN switch to read it in English (each line starts in German). The learner taps (or presses Next) to advance, or the small Skip above the bubble to skip the scene. Lines play through the lesson's audio player (the clip, else browser German speech) and are silent when Sound is off in Settings. Each line is announced through a live region, and the short entrance is skipped under `prefers-reduced-motion`. A scene saves no attempt; a lesson without one plays exactly as before. The example is Karl greeting Mira at the stage door before Ankommen's first lesson (its German is pending a native check, #6).

## Character animations

The animated character reactions and reward scenes ([design](docs/animations/app-integration.md)) have review masters in `docs/animations/candidates/` (VP9-alpha WebM reactions, 1280×720 scenes). They are never served. The app uses web copies in `public/media/`, which are committed and deploy with the app (same origin, so no raw.githubusercontent.com):

- `npm run media` (`scripts/media.mjs`, `src/media/generate.ts`) rebuilds them with ffmpeg (with `libvpx-vp9` and `libx264`) and `sharp`. It reads [`docs/animations/runtime-selection.json`](docs/animations/runtime-selection.json) and writes, for each selected reaction, a transparent WebP sprite sheet of 12 frames (every other frame of the 24 fps master, so 12 fps; 192 px per frame in a 4×3 grid, decoded with `-c:v libvpx-vp9` so alpha survives) and a frame-0 WebP poster; for each selected scene, a silent 960×540 H.264 MP4 with `+faststart` and a frame-0 WebP poster. Every filename carries a content hash (`media/<id>.<hash>.webp`), and stale files are removed. Commit the output. `npm run build` only copies the committed files and doesn't need ffmpeg.
- **Manifest:** the script also writes `src/media/manifest.json`, which is bundled with the app (so it is precached and always there offline). Each entry has `id`, `family` (`reaction` or `scene`), `characterId` (reactions) or `characterIds` (scenes), `intent` or `mood`, `loop`, `frameCount`, `fps`, the sprite layout or the video size, `src`, `poster` and `alt`, taken from each master's metadata (`<master>.json` next to it). The build (`src/media/vite-plugin.ts`) fails if a selected id has no metadata, names a character who isn't in the cast (`docs/characters`), or if the manifest or `public/media/` don't match the selection.
- **Budgets:** sprite sheet ≤ 90 KB, reaction poster ≤ 15 KB, scene MP4 ≤ 300 KB, scene poster ≤ 60 KB (1 KB = 1000 bytes). The script lowers the WebP quality or raises the H.264 CRF until a file fits, and fails if it can't. `src/media/budget.test.ts` checks every committed file: budget, size, transparency, silent faststart MP4, content hash, and that one lesson's first prefetch stays within 650 KB (about 0.6 MB measured), or 700 KB with posters.
- **Caching:** nothing in `public/media/` is precached, except the fallback scene (`fallbackScene` in the selection) and its poster. Everything else goes into the `probe-media` runtime cache (cache first, range requests on for Safari video, only `200` responses, about 100 entries). `src/media/media.ts` has the runtime side:
  - `lessonMedia(lesson)` picks the lesson's host character (from the track's cast when it has one, otherwise anyone; not the previous host when there's a choice) and a checkpoint scene for each mood (preferably with a cast member; not the scene the previous checkpoint played) when the lesson starts, and returns the host's reactions and those scenes. The lesson session keeps the picks (`session.media`) for the reactions (#117) and the checkpoint (#109).
  - `prefetchMedia(ids)` warms the cache with each asset and its poster once the lesson's first exercise is on screen: low priority, two requests at a time, skipped offline or with Save-Data on, already cached files skipped, failures silent. That's at most about 0.7 MB the first time and nothing once cached.
  - `resolveMedia(id)` looks only in the cache, never the network: it returns the asset if it is cached or the device is online; otherwise `null` for a reaction and the fallback scene for a scene. Callers never wait on it to show an exercise or the checkpoint. `poster` is `null` when offline and the poster isn't cached (use frame 0 of the sprite sheet, or nothing).
  - **Scene video never goes through the service worker's range handling.** A cached scene (in `probe-media`, or the precached fallback, whose precache route can't answer `Range` requests) comes back as a `blob:` URL of the cached copy. Safari plays it, because it only plays video answered with byte ranges. An uncached scene (online) comes back as its network URL plus `?stream`, which no service worker route matches. So a prefetch that finishes mid-play can't switch the load from network ranges to cache-built ones, which Chromium rejects (#142). The caller calls `release()` when the element is done with `src` to free the blob URL.
- **Reactions in exercises (#117):** each lesson's host character reacts low on the right, just above the answer input, on vocab and grammar cards (typed, first-exposure and grammar variations), and in the timed Speed games. `src/media/reaction-rules.ts` (`decideReaction`) is the one pure function that decides when: `approval` on a correct answer straight after a miss and otherwise every third correct answer; `disapproval` only on the second miss of a card; `time_ticking` looping while a game's per-item countdown is in its last 30%, stopped when the learner answers; `teaching` looping on a first-exposure card (or a hint) until the next card; `signature` once a day at the checkpoint when the day's goal is complete (the day is stored as the `reactionSignatureDay` setting). The host (`createReactionHost`) turns up at most once per lesson or Speed round, and only with `APPEAR_CHANCE` (35%) each time a reaction is due, so some lessons have none; it slides in, plays its clip once (never looping, so `teaching` and `time_ticking` play once too) and slides out. The daily `signature` at the checkpoint is exempt. `src/media/character-reaction.ts` has the `renderCharacterReaction` component (the sprite sheet stepped with CSS `steps()`, 96 px tall, `aria-hidden`, the poster frame under `prefers-reduced-motion`, and a `reactionend` event when a once-only clip ends) and `createReactionHost`, which plays the decisions in a slot that takes no space, so nothing moves and the input, feedback and Continue are never covered. Nothing waits for an asset: an uncached reaction offline is simply not shown. A Speed game round gets its own host (`speedReactionHost`), and a game reports its countdown through `ctx.timer(used | null)`. Settings has a Character reactions toggle (the `reactions` setting, default on).
- **Changing the selection:** edit `docs/animations/runtime-selection.json` (move an id to `excluded` to withdraw it, or add a reaction or scene whose master and metadata are in `docs/animations/candidates/`; `fallbackScene` must be a selected scene), run `npm run media`, run `npm test`, and commit the selection, `public/media/` and `src/media/manifest.json` together.

## Generated audio

German clips are generated with Google Cloud Text-to-Speech in GitHub Actions (`.github/workflows/tts.yml`, code in `src/tts/`), never during `npm run build`. Native-speaker recordings (#64) replace them clip by clip.

- **What gets a clip:** every `audio` record with `source: "tts"` (it speaks its `transcript`, or the text of the conversation node, spoken line, story or vocab item using it), every conversation node prompt, spoken line, story and vocab item without an `audioId`, and every conversation model answer (`tts.<conversation id>.answer.<n>`, counted from 1; the app looks it up by that id, falling back to speech). Spoken lines (`lines`) are things cast characters say outside a lesson, such as a minigame's calls and directions (`de`, `en`, `speaker`). Vocab is spoken as the listening drill shows it (`germanForm`: nouns with their article). Records whose audio is `recorded` never get one: to replace a generated clip, add the recording as a `recorded` audio record and point the item's `audioId` at it.
- **Voices:** one validated cast mapping, read from the JSON block under "Voice assignment" in each `docs/characters/<characterId>.md` (`characterId`, `speakerAliases`, `voice`). A record's explicit `characterId` (on a conversation node or spoken line, or on an audio record such as a spoken reward) wins; otherwise the conversation's or line's `speaker` is matched against the cast ids and aliases (ignoring case and extra whitespace), so `Pförtner` is Karl and `Dirigent` is Maestra Vera. Each character always gets its exact voice; ids, aliases and voices must each be unique, no cast member may take the narration, learner or role voices, and an unknown `characterId` fails the build. Model answers are spoken by the learner (`LEARNER_VOICE` in `src/tts/plan.ts`, `de-DE-Chirp3-HD-Despina`), so the two sides of a conversation never share a voice. Recurring roles with no character sheet have a role voice that fits them (`ROLE_VOICES`: `KBB` and `Gewandmeisterin` female, `Maskenbildner` and `Kantine` male). Other speakers with no cast match keep one of `de-DE-Neural2-G` / `de-DE-Neural2-H`, chosen from the speaker label; narration (stories, vocab) picks one of them from the item id. All voices get plain-text input at native pace and pitch.
- **Format:** Google returns LINEAR16; ffmpeg normalises to −16 LUFS (`loudnorm=I=-16:TP=-2:LRA=11`) and encodes mono MP3, 24 kHz, 48 kbps. Every encoded clip is checked with ffprobe.
- **Reuse:** each clip's key is a hash of the spoken text, the voice name and locale and the synthesis/encoding settings (`SYNTHESIS` in `src/tts/plan.ts`), and the file is `content/tts/<key>.mp3`. Existing files are reused, so unchanged content (or renaming a speaker without changing the voice or text) costs no API calls; a changed text or voice gets a new clip and the old one is removed. `content/tts/manifest.json` lists every clip's target, voice and text for review. `content/tts/` is written only by the workflow, separately from `content/bundle.json`.
- **Build:** the build works out the same keys and attaches each generated clip that exists to its record (`tts.<record id>` for derived ones), so it lands in its track's pack. Spoken lines belong to no track: their clips are emitted with the build but in no pack, and the audio cache keeps each one once it has played (the player's `onPlayed` hook calls `keepInAudioCache()`, which fetches the clip again without a `Range` header and stores the full `200` response, because `<audio>` requests ranges and the service worker doesn't cache `206` responses). Clips not generated yet are left out and the app falls back to browser speech.

### Workflow

On every push to `main` (once enabled) and on manual dispatch, `tts.yml` runs one generation at a time. It starts from the latest `main`, adds the pending `tts` branch as a second parent and its clips, runs `npm run tts -- --plan` (no credential, no API calls), installs ffmpeg only if something has to be synthesised, then `npm run tts`. If the audio differs it pushes the `tts` branch (always a fast-forward) and opens the `tts` → `main` PR, or updates the open one. If the branch already has the desired audio, a rerun can open a missing PR from that branch when it still differs from `main`. A synthesis failure stops before the push and reports the affected voice. If opening the PR fails after the push, the job reports a link for opening it manually. The audio PR is reviewed and merged by hand.

Manual dispatch with mode `audition` synthesises each cast member's audition line, and a line for the learner and each role voice, into the `probe-tts-audition` artifact, with measured loudness in the run summary.

**Credentials and settings:**

- `GCP_TTS_KEY` (Actions secret, existing): the Google service-account key JSON, exchanged for an OAuth token in `src/tts/google.ts` (an API key also works). It stays in Actions and is only used when something has to be synthesised.
- The PR is opened with `GITHUB_TOKEN` (`contents: write`, `pull-requests: write`). This needs **Settings → Actions → General → Workflow permissions → "Allow GitHub Actions to create and approve pull requests"**. Pushes and PRs made with `GITHUB_TOKEN` don't trigger other workflows, so PR checks wouldn't run on the audio PR; Probe has no PR checks today. If checks are added, create a GitHub App installation token or a fine-grained token for this repository only (Contents and Pull requests: read and write) and store it as the `TTS_PR_TOKEN` secret; the workflow then uses it for the push and the PR.
- `GITHUB_TOKEN` can't push changes to `.github/workflows`. Every `tts` commit carries `main`'s whole tree, so if a workflow file changes on `main` while the `tts` branch exists, the run stops with an error before pushing. Merge or close the audio PR and delete the `tts` branch, then rerun; or give `TTS_PR_TOKEN` Workflows: read and write as well.
- Automatic runs on `main` are off until the repository variable `TTS_AUTO_GENERATE` is `true`, so the cast voices can be auditioned first. Manual `generate` runs work regardless.

**Google's terms:** use of the generated audio, including shipping it in the app, is governed by the Google Cloud terms for Text-to-Speech; see [Text-to-Speech basics](https://docs.cloud.google.com/text-to-speech/docs/basics) and the Google Cloud Terms of Service.

## App shell

The bottom tab bar (a left rail on wide screens) has four tabs: Today, Syllabus, Phrasebook and Progress. Settings opens from the header, and Speed (the Speed drills and minigames, `#/speed`) from Today. Like Settings, Speed is not a tab: it is pushed on top, so back returns to Today. Screens are `section[data-screen]` elements in `index.html`; `src/shell/` shows the right one for the URL.

- Routes are in the URL hash (`#/syllabus`, `#/settings`; Today has none), so deep links load the precached `index.html` and work offline and on GitHub Pages. Only the first segment picks the screen, leaving room for nested routes such as `#/syllabus/<lesson id>`.
- Back button, Android style: switching tabs replaces the history entry, so back from any tab goes to Today and back from Today leaves the app. Settings is pushed on top. A deep link gets Today inserted underneath it.
- On a change of screen, focus moves to the screen's `h1` and the document title updates.
- Links within a screen to its nested routes push history entries, so back steps out one level. Choosing a tab first pops them; choosing the current tab again returns to its top level.

## Syllabus

`src/syllabus/` renders the Syllabus screen from `content/bundle.json` and the learner's progress records (keyed by lesson id), so new tracks need no UI change. `#/syllabus` lists every track with lessons done / total and the overall percentage (completed lessons over all playable lessons); `#/syllabus/<track id>` lists a track's lessons; `#/syllabus/<lesson id>` opens a lesson, records it as started and marks a lesson active.

- **Playable lessons:** `isPlayable()` (`src/learn/playable.ts`) is the one place that says which lesson types have a player (every type so far: vocab, grammar, conversation, story and, since #158, score). Lessons of a type without one are listed as "Coming soon" (opening one says so), are left out of the done / total counts and percentages (so finishing every playable lesson in a track shows 100%, with "N more lessons coming soon" beside it), are skipped by the next lesson on Today and the checkpoint, and are never counted by a daily goal.

### Playing a lesson

Opening a lesson runs its exercises on the lesson screen (`playLesson()` in `src/learn/lesson-player.ts`), with the renderers below. `lessonFlow()` picks them from the lesson's type:

- `vocab`: first-exposure cards for items not seen yet (`seenItemIds()` over the stored attempts), then typed flashcards both ways, with the bundle's vocab as extra wrong options.
- `grammar`: the pattern-variation lesson for the lesson's pattern.
- `conversation`: the conversation tree from the lesson's first node, with self-grading, speaker names from `content/cast.json` and recorded replies where the browser can record.
- `story`: the story reader (`renderStoryLesson()` in `src/learn/story.ts`, #32): the story text with tap-to-translate words and a play button for each sentence (#241; clips `tts.<story id>.sentence.<n>`, browser speech until they're generated), short questions graded by `gradeTypedAnswer()` and in-depth questions self-graded against 2+ model answers.
- `score`: the excerpt with tappable markings (see Tap a marking).

A lesson whose records are missing says its exercises aren't available.

Every answer is saved straight away through `recordReview()`, one write after another, so reviews come due later and leaving mid-lesson (back, a tab, reload) loses nothing; the lesson stays `started`, and reopening it starts again from the beginning. Attempts are stored as `first-exposure`, `flashcard-de-en`, `flashcard-en-de` (on `<item id>:<direction>`), `pattern-variation` (on `<pattern id>:<variation id>`) and `conversation` (on the node id; Missed is wrong, Understood and Natural are right). When the last exercise is done, the lesson is marked `completed` (keeping the first `completedAt`) and the checkpoint replaces the exercises, with that lesson's answers, today's goal and the next lesson; the lesson is no longer active, so the reload prompt can show.

New versions are not activated automatically: the app shows a "Reload" prompt so a drill isn't interrupted. Lesson screens call `setLessonActive(true)` / `setLessonActive(false)` (`src/shell/lesson.ts`) and the prompt is held back while a lesson is active.

## Today

`src/today/` renders the Today screen each time it is shown: progress on today's goal and tomorrow's, then one card each for the next Learn lesson, a Speed drill and the reviews due. `planToday()` (`src/today/plan.ts`) works the plan out from the content bundle, the progress records, `dueCount()`, the daily minutes and today's listening answers, taking the time as an argument.

- The goal rotates daily (`src/today/goals.ts`): days alternate, by local calendar date, between a number of Learn lessons and a number of listening drills, so tomorrow's goal (shown under today's) is the alternative. On a lessons day, if a started track's remaining lessons fit in the day and fill at least half of it, the goal is "Finish <track>" instead. A lessons goal never asks for more lessons than the course has left to play, and "Finish <track>" counts only the track's playable lessons. Clearing the reviews due is part of every day's goal. The goal is fixed from progress at the start of the day, so it doesn't change while the learner works through it.
- Goals are sized to the daily minutes setting (`dailyMinutes`, chosen in Settings: 15, 30, 45 or 60; default 30, the low end of the 30–60 min/day target), at `LESSON_MINUTES` (4) per lesson and `LISTENING_DRILL_MINUTES` (3) per drill, at least one. A lesson counts when its `completedAt` falls on today (local time); a listening drill is every `LISTENING_DRILL_ANSWERS` (10) listening answers (attempts with `exerciseType: 'listening'`) today.
- The Learn card offers the first playable lesson in course order (track order, then lesson order) that isn't completed, and starts or continues it in one tap through `#/syllabus/<lesson id>`.
- The Speed drill card offers one Speed drill, picked at random from those the bundle can play and kept for the rest of the day (seeded by the date, like the bonus game), playable in one tap, plus All drills (the Speed screen). The Reviews card shows how many reviews are due and, when any are, starts a review session (`#/reviews`) in one tap.
- **Game days (#226):** every other day (`isGameDay()` in `src/today/session.ts`) a minigame takes the first Speed step instead of a drill, rotating through the games. Finishing its round fills the step once, whatever the score; leaving early doesn't. The day's size doesn't change.
- Once the goal is reached, a Bonus step offers a minigame, a different one from the day's game, kept for the rest of the day.

## Typed answers

Learn mode's typed answers use `renderTypedAnswer()` in `src/learn/typed-answer.ts`. The field has autocomplete, autocorrect, autocapitalize and spellcheck off, has no Submit button (the answer is accepted on the keystroke that makes it correct), and offers "I don't know" to reveal the answer. A field holding only `.`, `!`, `?` or spaces is cleared as it is typed (text being edited is never rewritten), so the final punctuation of an answer that was already accepted doesn't spill into the next card's field. Tolerance rules are a pluggable `Matcher` returning `correct`, `almost` or `wrong`; only `correct` accepts while typing, and Enter commits the field and reports the matcher's verdict (`almost` or `wrong`), showing the answer. Probe uses the device keyboard by default. On touch devices (`pointer: coarse`), learners can choose **Probe keyboard** under **Settings → Keyboard** (`createOnScreenKeyboard()` in `src/learn/onscreen-keyboard.ts`; in this mode the field gets `inputmode="none"`). It sits near the bottom of the screen (raised by a tenth of the screen) whenever an answer field is showing, focused or not (when a flashcard is scored it gives way to the feedback and Continue); a key types into that field and focuses it. Its layout follows the answer's language: English QWERTY or German QWERTZ (with `ä`, `ö`, `ü` and `ß`). Keys light up when pressed, type at the caret and fire the same `input` event as typing. It has no Enter key, so a half-typed answer can't be committed by accident: with Probe's keyboard a wrong answer ends with "I don't know". On German answers it highlights letters from the model answer that the learner has yet to type; Settings lets the learner turn those hints off. With a mouse or trackpad the physical keyboard is used. A correct answer turns the field green with a tick and a short rising chime. In a grammar lesson, correct variations advance after `answerTiming.correctPauseMs` (450 ms). A wrong or almost answer plays a soft falling chime (`src/feedback/cues.ts`, following the Sound toggle). After a right answer, the header's segment for the question just finished swells: it pulses and a rounded bulge runs along it (the session bar listens for cues with `onCue()`). The checkpoint after a lesson and the end of a review session burst a little confetti (`celebrate()` in `src/feedback/celebration.ts`; none under reduced motion), and reviews end with a short fanfare. The default matcher uses the shared grading rules below.

**My answer should be accepted (#269).** After an answer that wasn't accepted, a link under the feedback opens the feedback flow at its preview, filled in with what the learner typed and the answer the app expected. This is the only place a report quotes a typed answer; nothing is sent unless the learner submits the GitHub draft.

### Grading rules

Vocab, grammar and story short answers are all graded by `gradeTypedAnswer()` in `src/learn/grading.ts` (decided in #2), the typed-answer field's default matcher:

- **Correct:** an accepted answer, ignoring case, surrounding whitespace, final `.`, `?` or `!`, and an commas anywhere except between digits. English contractions match their full forms (`I'm`, `I am`). Straight and curly apostrophes compare alike. The grader accepts `ae`/`oe`/`ue` for `ä`/`ö`/`ü` and `ss` for `ß`.
- **Almost:** one edit (Levenshtein distance 1, after the normalisation above) from an accepted answer of 5 or more letters, not counting a leading article. The spelling is shown and the card is requeued, as for a wrong answer.
- **Wrong:** everything else. A mistake in or next to an article anywhere in the answer (`der`/`die`/`das`, and the case and number forms `den`/`dem`/`des` and `ein`/`eine`/`einen`/`einem`/`einer`/`eines`) is always wrong, even when it is one edit away.

## Flashcards

`renderFlashcardLesson()` in `src/learn/flashcards.ts` runs a typed-flashcard lesson for a list of vocab items, built on the typed-answer field. Each item is asked DE→EN (any listed English meaning is accepted) and EN→DE (nouns must include their article, e.g. `der Pförtner`, so their prompt has one too: `the stage door keeper`); all DE→EN cards come first. After a wrong answer, "almost" or "I don't know", the correct answer is shown until Continue (or Enter) and the card is requeued `REQUEUE_GAP` (3) cards later. Compounds with annotated parts reveal tappable word parts with the correction after a miss, in lessons and reviews. Correct answers stay on screen until Continue or Enter. When an accepted spelling differs from the model answer, the model spelling is shown too. The lesson ends only when every card has been answered correctly.

For phrase cards (#170), put reviewed rephrasings in `alternatives.en` and `alternatives.de` in `content/bundle.json`. `en[0]` and `de` still supply the prompts and revealed answers, and the existing English meanings also count. Lessons and reviews use the alternatives offline. First exposure and listening choices exclude items that share an accepted answer in either language.

Use optional `wordInfo` for terms where the English gloss needs context. It has a short English `explanation` and an optional `fact` for an example, usage note or sourced detail. The card appears before the learner's first multiple-choice question for that term. Later vocabulary answers offer the info button after scoring, and the Phrasebook offers it on the entry. The information travels with the course content and works offline.

For new batches, use the lesson context and notes to propose up to ten alternatives per direction. Check each for the same meaning, register and musical or staging references before adding it. The content validator catches duplicates and prefixes that would advance the card before the learner finished typing. Keep the viewpoint of `links hinten` open as explained in its phrase note.

Items the learner hasn't seen are introduced first: the lesson starts with one "New word" card per unseen item, showing the German, playing its audio and asking for the English meaning from up to `INTRO_OPTIONS` (4) options. A vocabulary item's optional `decoys` bank supplies eight reviewed English near misses. First exposure and the listening drill draw three each time. Write decoys that change a detail such as the number of bars, the direction from a rehearsal mark or the cue itself. The build rejects duplicate decoys and any that match an accepted English answer. For items without a bank, wrong options come from other lesson items' meanings, then the optional `distractors`. Each of these is asked once, right or wrong; after a wrong choice the answer is shown until Continue. From then on the item is only asked as typed cards. Whether an item is seen comes from the `isSeen` option (default: nothing seen); `seenItemIds(attempts)` treats any item with a recorded attempt as seen, so recording the first-exposure answer from `onAnswer` (its card has `kind: 'intro'`) marks the item seen. Audio is played by the `playAudio` option: `createAudioPlayer()` in `src/learn/first-exposure.ts` plays the item's clip (from the downloaded audio pack when offline) and falls back to the browser's German speech synthesis when the item has no clip or it can't be played; the default uses speech synthesis only.

## Pattern variations

`renderPatternLesson()` in `src/learn/pattern-variation.ts` runs a grammar lesson for one `GrammarPattern`. It opens on the pattern's title, explanation and its examples (German with English); "Start variations" replaces them with the variation prompts, one at a time in the typed-answer field (German). Any of a variation's listed `answers` is accepted. Each variation has an `id`, unique within its pattern and never changed once published; its card id is `<pattern id>:<variation id>`, so review history stays with the right variation when variations are added, removed or reordered. A correct answer moves on; after a wrong answer, "almost" or "I don't know", the answer is shown until Continue (or Enter) and the prompt comes back `REQUEUE_GAP` (3) prompts later, using the flashcards' `FlashcardQueue`. The lesson ends only when every variation has been answered correctly. Content validation requires each grammar pattern to have 2–4 examples and 6–10 variations (`PATTERN_EXAMPLES`, `PATTERN_VARIATIONS` in `src/content/schema.ts`).

## Minigames

Speed-mode bonus games live in `src/minigames/`. A game implements the `Minigame` interface (`minigame.ts`): an `id` (used in `#/speed/<id>`; never change it once published), a `title`, a `description`, and `start(ctx)`, which renders into `ctx.root` and returns an optional session whose `stop()` is called if the learner leaves mid-game. The context gives the game the shared content bundle (`ctx.content`, the same `content/bundle.json` the lessons use, so games need no content of their own), a `random` source, `addScore(points)` (negative to take points away) and `end()`. Optional members give a game more when it needs them: `ctx.repo` (learner storage: `addAttempt`, plus `getSetting`/`setSetting` and `listProgress` for games that keep a collection or read which lessons are done), `ctx.base` (the app base URL) and `ctx.cast` (the cast from `content/cast.json`, for character pictures with their content-hashed URLs).

- Register a game by adding it to `MINIGAMES` in `registry.ts`. `pickRandomGame()` picks the bonus game.
- `runMinigame()` (`runner.ts`) runs a round: it shows the score, and when the game calls `end()` it calls the reward hook (`onReward`, given to `mountSpeed()`) once with `{ gameId, score, endedAt }`, then shows "Game over" and the final score, with Continue and a quiet Play again. Leaving mid-game stops the round without a reward. A round marks the lesson active, so the reload prompt waits.
- `pickDistractors(answer, candidates, count)` (`distractors.ts`) picks decoys for multiple-choice games: the candidates closest to the answer by Levenshtein distance, after the typed-answer normalisation. The answer itself (in any spelling the grading rules accept) and repeated texts are never offered; ties are broken at random. Pass `text` to compare records (e.g. `(item) => item.de`).

### Weg zur Bühne

The first game (`src/minigames/weg-zur-buehne/`). The Inspizient calls you somewhere in the house (`Frau Neumann, bitte in die Maske!`), which starts a `SECONDS` (30) countdown, and the Pförtner's directions are played one after another and shown. Each is a spoken line in `content/bundle.json` (`lines`, ids `weg-zur-buehne.call.*` and `weg-zur-buehne.direction.*`) with its own `tts` audio record, so the TTS workflow generates the calls in the Inspizient's voice (Ines) and the directions in the Pförtner's (Karl). They play through the app's audio player, which falls back to browser speech synthesis until a clip has been generated or when it can't be played. Drag along the corridors of the floor plan (or use the arrow keys on the map) and tap the correct door. Doors have letters rather than room names, so the directions are what tells them apart (#292); a wrong door says which room it was. The correct door scores `ARRIVAL_POINTS` (10) plus a point per second left; a wrong door or running out of time costs one of `LIVES` (3). Tapping a phrase shows its English and costs `TRANSLATION_COST` (2) points the first time. A round plays up to `ROUTES_PER_LEVEL` (3) routes from each level, level 1 first; level 2 gives stage directions "von der Bühne aus gesehen" (the audience is at the bottom of the plan, so the stage's left is the plan's right).

- The floor plan and routes are in `house.ts`, not the content bundle: the schema has no record kind for maps yet. Routes refer to their call and directions by spoken-line id; a route whose lines are missing from the bundle is left out. The German needs a native-speaker check.

### Dispo-Uhr

`dispoUhr` (`src/minigames/dispo-uhr/`, route `#/speed/dispo-uhr`): calls from a Tagesplan fall down the screen one at a time, a time and what it is for (a rehearsal or appointment from the content's vocab, `CALL_VOCAB_IDS`), and the learner taps the words of the time in the order they are said (`Viertel vor elf`) before the slip lands (`SLIP_MS`, 15 s). A call answered in time scores `SLIP_POINTS` (10) plus one per full second left, and the time is played. A wrong word or a slip that lands misses the call: it is replayed slowly as the lesson (the answer's words light up in order, `LESSON_WORD_MS` apart, with the slip falling again in step with them, and the time is played at `SLOW_RATE`), then Listen again or Continue. Under reduced motion the slip stays put and a bar fills instead.

- `clock.ts` reads times aloud: the everyday way on a 12-hour clock (`zehn Uhr`, `Viertel nach zehn`, `halb elf`, `Viertel vor elf`; 18:00 is `sechs Uhr`) and the 24-hour way (`achtzehn Uhr dreißig`). A round has three levels of `SLIPS_PER_LEVEL` (4) calls between 09:00 and 22:00, each level's calls in the order of the day: full hours, then quarters and halves (both everyday), then the 24-hour clock. Each call's tiles are its words plus two decoys (the hour either side, the other preposition, another minute), never ones that would make another correct reading of the time.
- Times are put together in code, so they have no clips: they are played through the shared audio player (`createAudioPlayer`), which falls back to German speech synthesis, at normal speed or slowly.

### Souffleur

`souffleur` (`src/minigames/souffleur/`, route `#/speed/souffleur`): Toni, the prompter, holds the score while a singer runs a rehearsal line with one word gapped, and the learner picks the right form from four before the singer dries (`LINE_MS`, 10 s, shown as a `role="timer"` countdown and a bar). A right form scores `LINE_POINTS` (10) plus one per full second left, fills the gap and moves on. A wrong form, or running out of time, is a miss: Toni prompts the whole line with the right form marked, then Continue. A round is `LINES_PER_ROUND` (8) lines.

- `lines.ts` builds the lines from the grammar patterns of the grammar lessons the learner has completed (read with `listProgress`), so it needs no content of its own. With nothing taught yet it links to the Grammatik lessons instead. The gap is the word that carries the pattern (the verb of a Sie-imperative, the ending of a polite Könnten/Würden/Hätte, the article or contraction after a preposition, or the verb after `ich`), and the other three options are other forms of the same word, so only grammar tells them apart.
- Toni's poses (`neutral`, `action`, `reward`) come from `ctx.cast`; all three are fetched when a round starts so they are cached for offline play.

### Der-Die-Das-Garderobe

`derDieDas` (`src/minigames/der-die-das/`, route `#/speed/der-die-das`, #51): nouns come one at a time on a card, and the learner swipes each into its room (sideways for der or das, down for die; `swipeRoom()`) or taps the room, before its time runs out. The first noun gets `START_MS` (6 s) and each one after gets `SPEEDUP` (0.9) of the one before, down to `MIN_MS` (2 s) (`timeLimit()`). A round asks up to `NOUNS_PER_ROUND` (20) nouns. A right room scores `SORT_POINTS` (10) plus one per full second left. A wrong room or running out of time shows the noun with its article (`It’s der Pförtner.`) and adds it to review with the phrasebook's `addToReview()` (both flashcard cards, due straight away; a card already in the deck keeps its schedule), then waits for Continue. Journey: [J10](docs/journeys/j10-noun-genders.md).

- The nouns are the vocab nouns of the learner's **current tracks** (`currentTrackIds()` in `nouns.ts`): the tracks with a lesson started or completed that aren't finished; before any is started (or once those are finished) the track of the next lesson; once the course is done, all of them. If those tracks have no nouns (a grammar track), the whole course's nouns are used. Nouns spelled the same are asked once.

### Takt-Schlange

`taktSchlange` (`src/minigames/takt-schlange/`, route `#/speed/takt-schlange`, #53): the prompt gives the next bar in figures (`Next bar: Takt 17`) and the learner steers a snake to it among numbers written out in German, by swiping on the board, with the arrow keys or with the four arrow buttons. Each bar is spoken as it is eaten (German speech synthesis, as numbers have no clips) and grows the snake by one; Listen says the target beforehand. A bar scores `BAR_POINTS` (10) plus up to `QUICK_POINTS` (10), one less per second taken. Eating a decoy or biting itself costs one of `LIVES` (3), shows and says the right number, and waits for Continue. The board's edges join up. The snake waits for a steer to set off, and pauses with Pause or when the app is hidden.

- `bars.ts` plans a round: `PASSAGES` (3) runs of `BARS_PER_PASSAGE` (4) consecutive bars, each through a number that is easy to mishear, with the snake faster in each (`STEP_MS`). `decoysFor()` puts four decoys beside a target: up to two sound-alikes (`soundAlikes()`: 17/70, 24/42, 61/71; for a number with none, the closest-spelt one) and the rest neighbours within ±3.
- **Packs:** the learner picks bars up to 999, or Wagner, whose bars all have four digits and run through those named in `wagner.takte.phrasen`. Wagner is offered only if the bundle has them, and moves more slowly.
- `snake.ts` is the board without DOM or clock. Each number gets a 3 by 3 block of cells to itself, broken where it is spoken (`tausend / vierhundert / siebzehn`), so four-digit numbers fit on a phone. Journey: [J23](docs/journeys/j23-takt-schlange.md).

### Markierungs-Memory

`markierungsMemory` (`src/minigames/markierungs-memory/`, route `#/speed/markierungs-memory`, #55): a memory game that pairs a marking cut from an engraved score with what a conductor says for it. The learner turns over one marking and one instruction card; the backs say which is which. An instruction is spoken, and written only once paired or with **Show the words** on. A miss turns back over `MISS_MS` after the instruction has been heard, or at the next card. A pair scores `PAIR_POINTS` (10), less one for each miss since the last pair, down to `MIN_PAIR_POINTS` (5). **Against the clock** gives `TIME_LIMIT_MS` (90 s) and adds a point per second left. The round ends on a list of every pair with its meaning. Journey: [J25](docs/journeys/j25-marking-memory.md).

- The pairs (`pairs.ts`) are the scores' `markings` in the bundle, the same links as Tap a marking: the marking and its `usageId` phrase, with that phrase's clip. Adding a marking there adds it to the game. A round deals up to `PAIRS_PER_ROUND` (6), and no two share a word, a phrase or a printed text. There are six linked markings today, so every round uses all of them.
- `cutMarking()` cuts a marking out of its excerpt's precached SVG, so the game works offline.

### Requisiten-Jagd

`requisitenJagd` (`src/minigames/requisiten-jagd/`, route `#/speed/requisiten-jagd`, #54): the learner picks a pack (Requisite, Kostüm, Maske or Ring), then Ines, the Inspizientin, calls for one prop at a time (`Wo ist der Degen?`) and the learner pops the bubble carrying it from among `BUBBLES` (6) of the same pack. Bubbles show a picture and the English; the German, with its article, is in the call, and replaces the English once the call is settled. The first call gets `START_MS` (8 s) and each one after `SPEEDUP` (0.92) of the one before, down to `MIN_MS` (4 s). The called prop scores `POP_POINTS` (10) plus one per full second left; popping another prop or running out of time misses the call. Every called prop, popped or missed, joins review through the phrasebook's `addToReview()`. A round is up to `CALLS_PER_ROUND` (8) calls. Under reduced motion the bubbles stay put. Journey: [J24](docs/journeys/j24-requisiten-jagd.md).

- `props.ts` lists each pack's nouns by vocab id. To add a prop, it needs a vocab noun, a spoken line `requisiten-jagd.call.<key>` (speaker `Inspizient`, so the TTS workflow generates it in Ines's voice) and a drawing in `icons.ts`. A prop without its noun or line is left out. These lines are kept out of the listening drill (`listeningPool()`), where they would all be the same question.

## Phrasebook

`src/phrasebook/` renders the Phrasebook screen: every vocab item in `content/bundle.json` (words, set phrases, roles, departments), nouns shown with their article, in German alphabetical order.

- Search matches German (with article and plural) and any English meaning, ignoring case and whitespace. It is umlaut-insensitive: `Pförtner`, `Pfoertner` and `Pfortner` all match, as does `ss` for `ß` (`searchForms()` in `src/phrasebook/search.ts`).
- Entries whose `audioId` names a clip in the bundle have a Play button, using the flashcards' audio player (the downloaded pack when offline, speech synthesis if the clip can't be played).
- **Word breakdowns** (#138): a compound vocab item lists its `parts` in the bundle, each spelled as it appears in the word with its English (`Probe` *rehearsal* + `bühne` *stage*); a linking letter stays on the part before it (`Bühnen` + `eingang`), and validation fails if the parts don't join to exactly the word. `renderGermanWord()` (`src/learn/word-breakdown.ts`) shows such a word with a thick underline under each part; tapping a part shows a small tooltip with its English (one at a time; tap again, elsewhere or Escape to hide). The Phrasebook and score marking cards show the parts. Vocab lessons and reviews reveal them once the answer has been scored. Journey: [J6](docs/journeys/j6-phrasebook-lookup.md).
- "Add to review" (`addToReview()` in `src/phrasebook/deck.ts`) adds the item's flashcard cards (`<item id>:de-en` and `<item id>:en-de`) to the review deck, due straight away, so they count in the Today screen's reviews due. Cards already in the deck keep their schedule, and the entry shows "In review".

## Conversation trees

`renderConversation()` in `src/learn/conversation.ts` runs a Speed-mode conversation over `ConversationNode`s, starting at a given node. Each prompt shows the speaker (with the `cast` option, a mapped speaker reads e.g. "Karl · Pförtner") and German text in a speech bubble with a speaker icon to replay it, and plays its audio (`createPromptPlayer()` plays the clip to the end, falling back to speech synthesis). A quiet English button shows the line's translation. Under it, the turn's `task` sets the learner's situation and what to say, in English ("Your edition has no letter C or bar 112. Ask whether that's figure 17, or which page it's on."); every node in the bundle has one (`src/content/conversation-tasks.test.ts`), and without one it reads "Reply to Alex in German". and the header counts replies out of the most still to come on any branch. The learner replies in their own words, typed (Send or Enter with the device keyboard, Send with Probe’s keyboard) or spoken. When a `Recorder` is passed (e.g. `createMediaRecorder()`), the device keyboard mode has Record and Stop buttons. Probe’s keyboard has a full-width Hold to talk bar with a waveform that follows the microphone level (`Recorder.level()`). Letting go never sends the reply: with a `transcriber` (`createSpeechTranscriber()`), online, and once the one-time privacy note (`CONVERSATION_SPEECH_NOTICE`, `speechNotice`) is acknowledged, what was said is added to the field to check and correct, then Send sends the text with the recording; otherwise, or if the words couldn't be made out, the recording is kept and Send with an empty field sends it alone. The reply is timed from the end of the prompt audio's first playing (from when the prompt was shown, if they reply before it ends) to when it is sent. Their reply is then shown (and its recording played back) with the translation and the model answers, each with a speaker icon to hear it (`playPrompt` with its text), and they grade it Missed, Understood or Natural; `onAnswer` gets the node, reply, grade and response time. If the prompt has authored `replies`, the learner chooses which one to continue with and the tree follows its `next`; a prompt without replies ends the conversation. Content validation requires each conversation node to have at least 2 model answers (`MODEL_ANSWERS` in `src/content/schema.ts`).

## Speaking prompts

`renderSpeakingPrompt()` in `src/learn/speaking-prompt.ts` is the offline speaking flow: the learner records their answer (Record, then Stop, with a `Recorder` such as `createMediaRecorder()`), then plays back their recording next to the model answer's text and Play model (`createPromptPlayer()` plays the model's clip from the downloaded audio pack, falling back to speech synthesis), and grades themselves Wrong or Good enough; `onAnswer` gets the item, grade and recording. It makes no network requests, so it works in airplane mode. Where the browser can't record or the microphone can't be used, the learner says the answer aloud and compares without a recording. `dispose()` releases the microphone and the recording. It is not yet mounted in a lesson route.

### Online transcription and similarity score

Online, with a `transcriber` (`createSpeechTranscriber()` in `src/learn/speech-recognition.ts`: the browser's speech recognition, Web Speech API, `de-DE`), what the learner says is transcribed while it is recorded (or without a recording where the browser can recognise but not record). The prompt then shows "You said:" against the closest model answer (the model answer or one of the item's `alternatives`), with the words that differ highlighted in both, the match as a percentage, and the grade it proposes; the proposed grade is outlined and one tap on either grade accepts or overrides it. `onAnswer` also gets the `score` (`transcript`, `closest`, `similarity`, `proposed`).

- **Score** (`src/learn/similarity.ts`): both texts are normalised (Unicode NFC, lower case, punctuation and symbols removed, whitespace collapsed; umlauts and ß kept), then `similarity = 1 − levenshtein(a, b) / max(length(a), length(b))`, counted in characters (two empty texts score 1). The closest model answer is the one with the highest similarity. A similarity of **0.8 or more** (`GOOD_ENOUGH_SIMILARITY`) proposes Good enough, below that Wrong. Differences are highlighted word by word, from a word-level Levenshtein alignment of the normalised words.
- **Fallback:** with no connection (`navigator.onLine`), without speech recognition (e.g. Firefox), or if recognition can't start, it is the offline flow above. If recognition fails partway (e.g. the connection drops) or hears nothing, the learner is told so and grades themselves.
- **Privacy:** Chrome sends the audio to Google and Safari to Apple to recognise it. Before the first use online, a short note says so, and Record appears once it is dismissed ("Got it"). `loadSpeechNotice(repo)` keeps the dismissal in learner settings (`speech-recognition.notice-seen`), so it is shown once.
- Recognition quality on Android Chrome is still to be checked (spike #9).

## Listening drill

`renderListeningDrill()` in `src/speed/listening-drill.ts` runs a timed Speed-mode listening drill for a list of vocab items (typically set phrases). Each phrase is played but not shown, and the learner picks its meaning from `LISTENING_OPTIONS` (4) English options. The timer starts when the audio has finished, not when it starts; "Listen again" replays it and the timer keeps running. Answering before the audio ends counts as 0 ms. A correct choice moves straight on; after a wrong one the meaning and the German are shown until Continue. Each phrase is asked once, and the streak (correct answers in a row) and average response time (over every answer in the drill) are shown throughout.

- `buildListeningQuestions()` draws from the same decoy banks as first exposure. For an item without a bank, it uses other drill items' and the optional `distractors`' first English meanings. These come from items of the same part of speech first and exclude synonyms that share an accepted answer. It throws if fewer than four distinct meanings are available.
- Each answer is stored through the `repo` option as an attempt with `exerciseType: 'listening'` and its `responseMs`. It doesn't schedule reviews. Like any attempt, it marks the item as seen for flashcards (`seenItemIds`).
- The timer needs to know when the audio ends: `createAudioPlayer()` (and `speakGerman()`) return a promise that resolves when the word has finished playing, or when a newer word stops it.

It is played from the Speed screen and Today (see Speed drills).

## Speed drills

`src/speed/drills.ts` lists the Speed drills (`SPEED_DRILLS`): the listening drill (`#/speed/listening`), Find the place (`#/speed/find-the-place`), Inspizient calls (`#/speed/inspizient`), Mark it in (`#/speed/mark-it-in`) and Which edition? (`#/speed/which-edition`). The Speed screen lists them above the minigames (they share the `#/speed/<id>` routes, so ids must be unique across both), and Today's Speed card offers one a day. A drill is listed only when the bundle can play it (`available()`).

- **Listening drill:** `LISTENING_DRILL_PHRASES` (10, one drill towards Today's listening goal) phrases picked at random from the bundle's vocab phrases and spoken lines (`lines`, e.g. the Inspizient's calls), with the rest of that pool as wrong options. Each plays its clip from `audio` (served from the downloaded audio pack offline; clips in no pack are kept in the audio cache once played) and falls back to speech synthesis.
- **Find the place:** an engraved excerpt from `scores`, loaded from the precached content folder.
- **Inspizient calls:** Ines's tannoy calls over backstage noise; tap only for your own (see Inspizient calls).
- Answers are stored as attempts through the learner repository (`listening`, `find-the-place:<kind>`, `inspizient-call`, `inspizient-call:other`, `mark-it-in:<kind>`, `which-edition:<kind>`), so they show on Progress. A drill marks the lesson active while it runs and is stopped if the learner leaves. When it ends, its result stays under the session header (`setLessonEnded()`: the bar full, no count) until the learner leaves: "Drill complete", one result line (`drillResultText()`: "4 of 10 right · 2.2 s average"), the misses with a speaker icon each and every phrase under "Show all" (`renderDrillReview()` in `src/speed/drill-review.ts`), then one Continue to the session's next step (or Back to Speed outside a session) and a quiet Play again (`sessionNext()` in `src/today/session-view.ts`). Games and the reviews summary end the same way; the lesson checkpoint leads back to Today first.

## Inspizient calls

`inspizientDrill` (`#/speed/inspizient`, #37, `src/speed/inspizient-drill.ts`): Ines, the Inspizientin, calls people over the tannoy with backstage noise underneath, and the learner taps **That’s me!** only when the call is for them. Journey: [J21](docs/journeys/j21-inspizient-calls.md).

- **Roles and calls** (`src/speed/inspizient-calls.ts`): each round gives the learner one role, shown with the German to listen for: Frau Neumann, a soloist (`Frau Neumann`, `alle Solistinnen und Solisten`, `alle Mitwirkenden`), or a member of the ladies’ or men’s chorus (`die Damen` / `die Herren des Chores`, `der gesamte Chor`, `alle Mitwirkenden`). The calls are spoken lines in the bundle with `characterId: "ines"`, so the TTS workflow voices them in her voice: Weg zur Bühne’s six `Frau Neumann` calls and the `inspizient.call.*` lines, which include near misses (`Frau Naumann`, `Herr Neumann`, the other half of the chorus, the Kinderchor). Which groups each call is for is in `INSPIZIENT_CALLS`, since the schema has no field for it. A round is `CALLS_PER_ROUND` (12) calls, up to `CALLS_FOR_YOU` (5) of them the learner’s, each at most once.
- **Answering:** a call can be answered while it plays and for `CALL_WINDOW_MS` (3 s) after it ends; no tap lets it pass. Tapping your own call is right (timed from the end of the call, 0 if during it), and the next call follows after `NEXT_CALL_MS`. Letting someone else’s pass is right. A missed call or a tap on someone else’s shows the German and its meaning until Continue. A call that can’t be played (no clip, no speech) is shown in writing; one whose end is never reported counts as ended after 10 s. The result gives right answers, your calls caught with their average time, and wrong taps, then every call for review.
- **Attempts:** one per call on its line id, `answer` `tap` or `pass`: `inspizient-call` for the learner’s calls and `inspizient-call:other` for the others. The latter’s time is only the wait, so the Progress speed chart leaves it out.
- **Backstage noise** (`src/speed/backstage-noise.ts`): up to three muffled German conversations at once (`backstageVoices()` picks nine of the course's conversation clips, none in the Inspizient's voice), an orchestra tuning and running scales, and murmur and rumble (#252). All but the voices are generated with Web Audio on the device; a clip that can't be loaded is left out, and with none the murmur is louder. It is played separately from the call, so the clean voice is never altered. The levels are Off, Light, Busy (default) and Loud, chosen on the start screen and changeable mid-round; the choice is kept for later rounds until the app is closed. Loud is roughly as loud as a −16 LUFS clip; speech synthesis has no fixed loudness, so with no clip the balance is approximate. The noise pauses while a mistake is shown and stops when the round ends or is left. Without Web Audio the drill plays without noise.

## Ankommen track

The `ankommen` track covers a guest singer's first day: the stage door (Pförtner), reading the Dispo and dealing with the KBB, in person and on the phone. Its lessons, in order: stage-door words, the stage-door conversation, Dispo words, KBB words, two KBB conversations (at the office, on the phone), first-day phrases, and two listening items.

- Words and phrases are `vocab` items; phrases have `partOfSpeech: 'phrase'`, ids starting `phrase.`, and no final punctuation in German or English. Learners can include optional sentence punctuation in their answers.
- No accepted answer of an item may be a prefix of another (e.g. *guest* and *guest artist*): typed answers are accepted on the matching keystroke, so the longer form could never be typed in full. Only final punctuation may be added (grammar answers list `…Moment!` and `…Moment`), since the typed-answer field clears punctuation typed after an accepted answer. A test checks this across the whole bundle.
- Each conversation lesson lists every node of one tree, root first; replies branch to the other nodes.
- Listening items are `story` records with TTS audio whose transcript is the story text. The audio files aren't generated yet (#73), so the build warns that they are missing.
- No native speaker has checked this track yet, so each lesson's `nativeCheck` is `pending`.

## Probe track

The `probe` track follows Ankommen and covers musical and staging rehearsals. Its lessons, in order: the rehearsal stages, who runs the rehearsal, the conductor's words and phrases, the director's words and phrases, finding the place in the score, marking the score, the markings in a score excerpt (a `score` lesson, see Tap a marking), score references (phrases), a "Which edition?" conversation, and three listening items (the final rehearsal week, a musical rehearsal, a staging rehearsal).

- The rehearsal stages include the Dispo abbreviations BO (Bühnenorchesterprobe), KHP (Klavierhauptprobe), OHP (Orchesterhauptprobe) and GP (Generalprobe), each explained in the item's `notes`.
- Score references are vocab items and phrases with varied anchors (bar number, rehearsal figure or letter, upbeat, beat, page and system), for the score drills to reuse.
- It follows the Ankommen conventions above: phrases, conversation trees, listening items and the shared test helpers in `src/content/track-helpers.ts`. Its audio files aren't generated yet either.
- No native speaker has checked this track yet, so each lesson's `nativeCheck` is `pending`; two lessons' notes name points to check (the order of KHP, BO and OHP, and whether *links*/*rechts* are given from the stage or the audience).

## Vorsingen track

The `vorsingen` track follows Probe and covers auditions (#186, split out of #63). Its lessons, in order: words for getting an audition, phoning the KBB to confirm a slot (conversation), words at the audition, audition phrases, singing for the panel (conversation, with Maestra Vera as the panel), contract words, and two listening items (the invitation and the result, as KBB voicemails).

- New ids are namespaced `vocab.vorsingen.*`, `phrase.vorsingen.*` and `conv.vorsingen.*`. Words the learner already has are reused: `vocab.wagner.fach`, `vocab.korrepetitor`, `vocab.klavierauszug` and `vocab.vertrag`.
- **Admin topics are vocabulary, not advice.** The contract lesson's title, its `nativeCheck` notes and the track description say so, and a test checks that no note in the track tells the learner what to do (e.g. *should*, *always*, *negotiate*). Alltag (#190) is to follow the same rule.
- It follows the Ankommen conventions above; every phrase also has reviewed `alternatives`, and every word of the stories has a glossary entry. Its audio files aren't generated yet, and each lesson's `nativeCheck` is `pending`.
- The plan's syllabus mock-up lists Vorsingen first, but the v1 learner is a guest who already has the job, so it comes after Ankommen and Probe.

## Bühne track

The `buehne` track follows Vorsingen and covers stage and orchestra rehearsals on stage: the BO, the dress rehearsals (KHP, OHP) and the GP (#187, split out of #63). Its lessons, in order: words for the stage rehearsals, the pit and the monitors, Maestra Vera stopping the BO (conversation), the set and the light, stage phrases, score references on stage, notes from the house, Nico's notes after the KHP (conversation), and two listening items (Ines calling the BO, Nico's notes from the production desk).

- New ids are namespaced `vocab.buehne.*`, `phrase.buehne.*` and `conv.buehne.*`. The Probe track's words are reused, not duplicated: `vocab.buehnenorchesterprobe`, `vocab.klavierhauptprobe`, `vocab.orchesterhauptprobe`, `vocab.generalprobe`, `vocab.premiere`, `vocab.orchestergraben` and `vocab.regieassistenz`. A test checks that every reused item comes from Probe.
- Score drills: the plan slots them into Probe and Bühne. Bühne has a score-reference phrase list (rehearsal figures, bars, letters and the upbeat, as said when a stage rehearsal restarts or a cue falls in the music), and the BO conversation ends on one. It has no engraved excerpt of its own.
- It follows the Ankommen conventions above; every phrase has reviewed `alternatives`, and every word of the stories has a glossary entry. Its audio files aren't generated yet, and each lesson's `nativeCheck` is `pending`; three lessons' notes name points to check (HP or OHP on the Dispo, *zudecken*, and how Gassen are counted).

## Vorstellung track

The `vorstellung` track follows Bühne and covers show night (#188, split out of #63). Its lessons, in order: show-night words, the Inspizient's calls and the singer's replies (phrases), Ines before the show (conversation), curtain calls and notes, phrases for backstage and after the show (toi, toi, toi; notes from the Abendspielleiter), Mira in the wings before curtain up (conversation), and two listening items (Ines's calls before the show, in her voice, and the Abendspielleiterin's notes with the curtain-call order read out once, for the Applausordnung drill).

- New ids are namespaced `vocab.vorstellung.*`, `phrase.vorstellung.*` and `conv.vorstellung.*`. Shared words are reused: `vocab.inspizient`, `vocab.wagner.pause`, and Bühne's `vocab.buehne.vorhang`, `vocab.buehne.lautsprecher` and `vocab.buehne.kritik`.
- Both conversations use cast voices (Ines as Inspizientin, Mira as Sopranistin), so the track adds no unmapped speaker.
- It follows the Ankommen conventions above; every phrase has reviewed `alternatives`, and every word of the stories has a glossary entry. Its audio files aren't generated yet, and each lesson's `nativeCheck` is `pending`; three lessons' notes name points to check (the wording of the calls, the replies to toi, toi, toi, and du or Sie between colleagues backstage).

## Technik track

The `technik` track follows Vorstellung and covers the backstage departments a singer deals with (#189, split out of #63). Its lessons, in order: costume and fitting words, make-up words, props words, backstage phrases, three conversations (a fitting with the Gewandmeisterin, the make-up chair with the Maskenbildner, and the props handover with Alex), and two listening items (a moved fitting and a make-up call before the Generalprobe).

- New ids are namespaced `vocab.technik.*`, `phrase.technik.*` and `conv.technik.*`. Ankommen's `vocab.anprobe`, `vocab.maske` and `vocab.requisit` are reused.
- Alex, the stage technician, speaks only at the props handover, as speaker `Technik` with `characterId: "alex"`. The Gewandmeisterin and the Maskenbildner have no character sheet, so, like the KBB, they keep the fallback voice and each adds one build warning.
- It follows the Ankommen conventions above; every phrase also has reviewed `alternatives`, and every word of the stories has a glossary entry. Its audio files aren't generated yet, and each lesson's `nativeCheck` is `pending`; three lessons' notes name words to check (Gewandmeister, Umzug, Mastix and Gasse).

## Alltag track

The `alltag` track follows Technik and covers the practical side of living in a German town for a production (#190, split out of #63). Its lessons, in order: travel words, housing words, registration and tax words, everyday phrases, three conversations (Herr Berger at the tram stop, moving into Frau Klose's flat, and handing the KBB the papers for payroll), and three listening items (a station announcement, a voicemail from Frau Klose and one from the KBB).

- New ids are namespaced `vocab.alltag.*`, `phrase.alltag.*` and `conv.alltag.*`. `vocab.vorsingen.reisekosten`, `vocab.unterkunft` and `vocab.schluessel` are reused.
- **Admin topics are vocabulary, not advice,** as in Vorsingen: the registration and tax lesson and the KBB conversation say so in their titles and `nativeCheck` notes, as does the track description, and a test checks that no note in the track tells the learner what to do.
- Herr Berger (a retired tram driver) and Frau Klose speak in their own voices; the papers conversation uses the KBB, which already keeps the fallback voice, so the track adds no build warning.
- It follows the Ankommen conventions above; every phrase also has reviewed `alternatives`, and every word of the stories has a glossary entry. Its audio files aren't generated yet, and each lesson's `nativeCheck` is `pending`; four lessons' notes name points to check (Gleis or Bahnsteig, the everyday name for the Bürgeramt, bin colours, and the KBB's words for pay).

## Kantine track

The `kantine` track follows Alltag and is the last scenario track: the Kantine and colleagues (#191, split out of #63). Its lessons, in order: words at the counter, ordering and paying (phrases), at the Kantine counter (conversation), colleagues, du and Sie, small talk at the table (phrases), lunch with Ben (conversation), and two listening items (Mira reading out the menu with its prices, for the Kantinen-Kasse minigame to draw on, and a voice message from Ben).

- New ids are namespaced `vocab.kantine.*`, `phrase.kantine.*` and `conv.kantine.*`. Shared words are reused: Technik's `vocab.technik.tablett`, Vorsingen's `vocab.vorsingen.ensemble` and Ankommen's `vocab.gast`.
- du and Sie (#6): the colleagues lesson teaches *duzen*, *siezen*, *das Du anbieten* and *per du sein*, and Ben starts on Sie, offers du, and then says du. What he says about who says du to whom is his own habit, not a rule, and is flagged for the native-speaker check.
- The counter staff have no character sheet, so, like the KBB, they speak as `Kantine` with the fallback voice and add one build warning. Ben speaks as `Bass` with `characterId: "ben"`; the listening items are in Mira's and Ben's voices.
- It follows the Ankommen conventions above; every phrase has reviewed `alternatives`, and every word of the stories has a glossary entry. Its audio files aren't generated yet, and each lesson's `nativeCheck` is `pending`; three lessons' notes name points to check (du or Sie from the counter staff, *Mahlzeit* as a greeting and who offers du, and Ben's du habits).

## Grammar track

The `grammatik` track teaches one pattern per lesson (a `grammar` lesson of one `GrammarPattern`), in theatre sentences, for learners with secure A2 German (#5). Concepts are ordered by what rehearsals need first:

1. Sie-imperative (`grammatik.sie-imperativ`)
2. Polite requests with Konjunktiv II: Könnten Sie …? Würden Sie …? Ich hätte gern … (`grammatik.hoefliche-bitten`)
3. Dative after aus, bei, mit, nach, seit, von, zu (`grammatik.dativ-praepositionen`)
4. Two-way prepositions with stage positions: auf die Bühne / auf der Bühne (`grammatik.wechselpraepositionen`)
5. Indirect questions and subordinate clauses (Wissen Sie, wo …? weil, dass, wenn), not yet written
6. Separable and reflexive verbs in instructions, not yet written
7. Adjective endings in descriptions, not yet written
8. Präteritum of common verbs, as used in notes and stories, not yet written
9. Passive and zu-infinitives in schedules and notices, not yet written

Variation prompts are in English, with the words to use in brackets, so that the expected answer is predictable. Every answer is also listed without its final punctuation. No native speaker has checked these lessons yet, so each lesson's `nativeCheck` is `pending`.

## Wagner track

The `wagner` track follows Grammatik and is the repertoire pack for a Ring or Tristan production (#67): score markings, text work, music language, Fach, props and stage safety, and Ring logistics, as 13 vocab lessons (`wagner.*`).

- New ids are namespaced `vocab.wagner.*` and `phrase.wagner.*`, so they can't collide with other tracks. Words the learner already has are reused rather than duplicated: `vocab.breiter`, `vocab.zurueckhaltend`, `phrase.zurueckhalten` and `phrase.markieren`.
- `Aufzug` here means an act; in Ankommen `vocab.aufzug` is the lift. This is the one homograph the track tests allow.
- Tap a marking: each word in `wagner.zeichen.vocab` names its rehearsal usage phrase from `wagner.zeichen.phrasen` in its notes (or is linked by an excerpt's `usageId`), for a `markings` entry to point at.
- Requisiten-Jagd reads the Ring props pack from the lesson `wagner.requisiten.vocab`: one-word nouns, each with article and plural.
- Takt-Schlange reads four-digit bar references from `wagner.takte.phrasen`. Each phrase's notes write the number out in words, and a test checks them against `germanNumber()` (1–9999) in `src/content/track-helpers.ts`.
- Unverified quotations are flagged as such in the item's and lesson's notes. It follows the Ankommen conventions above, and each lesson's `nativeCheck` is `pending`.

## Checkpoint

`renderCheckpoint()` in `src/progress/checkpoint.ts` renders the short break screen shown after a lesson: "Lesson complete", one result line (correct answers out of all answers given, and the average response time over those answers; none for a lesson with nothing to answer) and Back to Today (#253), with the session's next step (from `planToday()`, so it counts the lesson just completed) as a quiet link under it. `loadCheckpoint(content, repo, attempts, now)` builds its data from the lesson's attempts and the learner's progress, reviews due and `dailyMinutes` setting, so the goal matches the Today screen's; mark the lesson completed first.

It enters with a short animation (skipped under `prefers-reduced-motion`) and plays a reward through a `Rewards` object: a soft major chord and a short haptic pulse. `createRewards(feedback)` plays them through the shared haptics and sound helper (below), so they follow the Settings toggles. It is shown at the end of every lesson (see Playing a lesson).

**Character reward (#109).** Under the heading, `renderReward()` in `src/progress/reward.ts` shows one three-second reward scene from #116 in a full-width 16:9 card (never cropped). The lesson's scenes are picked when it starts, one per mood, so both can be prefetched: each track can list its `cast` in `content/bundle.json` (character ids; Ankommen: Karl, Mira; Probe: Maestra Vera, Nico, Toni, Ben; Vorsingen: Mira, Maestra Vera; Bühne: Ines, Maestra Vera, Nico; Vorstellung: Ines, Mira; Technik: Alex; Alltag: Herr Berger, Frau Klose; Kantine: Ben, Mira), and a scene with a cast member is preferred, otherwise any. The previous checkpoint's scene isn't picked again when there's a choice. The checkpoint plays the `triumphant` scene when at least 80% of the lesson's cards were right first time (`GOOD_LESSON_RATE`) and the `comedic` one otherwise.

- The card is added at once and filled when the scene resolves, so the next-lesson link is never held up. The poster shows at once; the video plays muted and inline (`muted playsinline`), once, holding its last frame. A tap skips it to the end. Under `prefers-reduced-motion` only the poster is shown.
- Fallbacks: the chosen scene (cached, or streamed online); offline and uncached, or if it can't play, the precached fallback scene; then one of the scene's characters' `reward` still from #108 with a two-second CSS motion (lift, nod, tilt or bounce, after the "Reward animation direction" in their sheet; no motion under reduced motion); if no image loads, the card is removed and the checkpoint looks as before.
- Spoken reward lines are optional: a spoken line (`lines`) with `"reward": true` and a `characterId` may play when that character is in the scene, in their voice (a generated clip, else speech synthesis) through `createRewards(feedback, { play, enabled })`. It follows the Sound toggle, plays alongside the chord and pulse, and stops when the card is tapped or the learner leaves. The scenes themselves are silent.

**Module pictures (#59).** Finishing every playable lesson in a module unlocks its picture at the checkpoint, with a link to the collection on Progress. Ankommen uses Karl, Probe uses Maestra Vera, Vorsingen uses Mira, Bühne uses Ines, Vorstellung uses Ines, Technik uses Alex, Alltag uses Herr Berger, Kantine uses Ben, Grammatik uses Toni and Wagner uses Nico, using the existing web-sized reward poses. The picture replaces the ordinary lesson scene when its artwork is available; replaying a completed lesson does not award it again.

- Unlocks are stored as `module-picture.<track id>` settings, so they survive reloads, content additions and progress export/import. Already-completed modules receive their pictures when Progress is opened.
- The collection shows earned pictures and locked placeholders with the lesson count. Locked modules never request images. Pictures keep the existing on-demand `probe-images` cache; missing or uncached images leave the completion text and navigation usable.
- Journey: [J4](docs/journeys/j4-module-picture.md), including the last Ankommen lesson, its picture, the next track and the collection offline.

## Haptics and sound

All vibration and short sounds go through the `Feedback` helper in `src/feedback/feedback.ts`, never `navigator.vibrate` or Web Audio directly. `feedback.vibrate(pattern)` uses the Vibration API and `feedback.sound({ frequencies, seconds })` plays soft sine tones through Web Audio. Each is a silent no-op when its toggle is off or the browser lacks the API (iOS Safari has no Vibration API), and never throws.

- Settings has Sound effects, Vibration and Character reactions checkboxes, stored as the `sound`, `haptics` and `reactions` settings. Each is on unless stored as `false`. Character reactions (#117) turns the host character's reactions in exercises on or off.
- `main.ts` creates one settings store (`createFeedbackSettings(repo)`) and one helper (`createFeedback(browserFeedbackEnvironment(), store.get)`). The helper reads the toggles on every call, so a change in Settings applies everywhere at once. Until the stored values load, all count as off.

## Progress

`src/progress/` renders the Progress screen each time it is shown. Its speed metric is the median response time, in seconds, per exercise type per day for the current week (Monday to Sunday, local time). `speedWeek()` (`src/progress/speed.ts`) works it out on the device from the stored attempts (`listAttempts`), counting only correct answers, since a wrong answer or "I don't know" can be quick without the learner knowing the answer.

- Each exercise type has its own bar chart (one bar per day, all charts on the same scale), so there is no colour legend. The screen says lower is better.
- Each chart is an image whose accessible name lists every day's value, and "Show as a table" gives the same figures as a table.
