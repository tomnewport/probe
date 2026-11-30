# PR #75 test log (e060aec, issue #11 content schema)

Date: 2026-11-30. Worktree at e060aecec327fb89fdd5f1885921b9accb1a0319.

## Commands
| Command | Result |
|---|---|
| `npm ci` | pass (exit 0) |
| `npm run build` (tsc --noEmit && vite build) | pass (exit 0); 12 precache entries, sw.js generated |
| `npm test` (vitest run) | pass: 2 files, 14/14 tests |

Build prints a Vite warning (not an error): config imports `./src/content/vite-plugin`, `./validate`, `./schema` without file extensions, which `configLoader: 'native'` (planned future default) won't support.

## Invalid content fails the build
Each case mutates a scratch copy of `content/bundle.json`, runs `npx vite build`, then restores the original (`git status` clean afterwards). Stack traces trimmed.

```
### 1. Missing version
error during build:
Build failed with 2 errors:
[plugin probe:content-validation]
Error: Invalid content in /home/claude/test-75/content/bundle.json:
  - version: Invalid input: expected number, received undefined
[plugin probe:content-validation]
exit code: 1

### 2. Version not a positive integer ("1.0")
error during build:
Build failed with 2 errors:
[plugin probe:content-validation]
Error: Invalid content in /home/claude/test-75/content/bundle.json:
  - version: Invalid input: expected number, received string
[plugin probe:content-validation]
exit code: 1

### 3. Missing required field (vocab[1].en)
error during build:
Build failed with 2 errors:
[plugin probe:content-validation]
Error: Invalid content in /home/claude/test-75/content/bundle.json:
  - vocab.1.en: Invalid input: expected array, received undefined
[plugin probe:content-validation]
exit code: 1

### 4. Duplicate id (second vocab id = vocab.pfoertner)
error during build:
Build failed with 2 errors:
[plugin probe:content-validation]
Error: Invalid content in /home/claude/test-75/content/bundle.json:
  - vocab.1.id: duplicate id "vocab.pfoertner" (also in vocab)
  - lessons.0.itemIds.1: "vocab.probebuehne" does not match any vocab record
exit code: 1

### 5. Broken reference (lesson itemIds -> vocab.nonexistent)
error during build:
Build failed with 2 errors:
[plugin probe:content-validation]
Error: Invalid content in /home/claude/test-75/content/bundle.json:
  - lessons.0.itemIds.2: "vocab.nonexistent" does not match any vocab record
[plugin probe:content-validation]
exit code: 1

### 6. Reference to wrong kind (track lessonIds -> a vocab id)
error during build:
Build failed with 2 errors:
[plugin probe:content-validation]
Error: Invalid content in /home/claude/test-75/content/bundle.json:
  - tracks.0.lessonIds.0: "vocab.pfoertner" is in vocab, expected lessons
[plugin probe:content-validation]
exit code: 1

### 7. Broken audio reference
error during build:
Build failed with 2 errors:
[plugin probe:content-validation]
Error: Invalid content in /home/claude/test-75/content/bundle.json:
  - vocab.0.audioId: "audio.missing" does not match any audio record
[plugin probe:content-validation]
exit code: 1

### 8. Unknown field (strict schema)
error during build:
Build failed with 2 errors:
[plugin probe:content-validation]
Error: Invalid content in /home/claude/test-75/content/bundle.json:
  - vocab.0: Unrecognized key: "colour"
[plugin probe:content-validation]
exit code: 1

### 9. Noun without article (refinement)
error during build:
Build failed with 2 errors:
[plugin probe:content-validation]
Error: Invalid content in /home/claude/test-75/content/bundle.json:
  - vocab.1.article: nouns must have an article
[plugin probe:content-validation]
exit code: 1

### 10. Malformed JSON
error during build:
Build failed with 2 errors:
[plugin probe:content-validation]
Error: Invalid content in /home/claude/test-75/content/bundle.json: Expected double-quoted property name in JSON at position 14 (line 1 column 15)
exit code: 1
```

All 10 invalid cases exit 1 with the file path and a JSON path to the bad field. Case 4 (duplicate id) also reports a follow-on reference error, because the overwritten id no longer exists; both messages are accurate.

## Schema coverage (src/content/schema.ts)
Zod schemas + inferred TS types for Track, Lesson, VocabItem, GrammarPattern, ConversationNode, Story, ScoreExcerpt (plus AudioClip). Every record has `id` (regex `^[a-z0-9]+(?:[._-][a-z0-9]+)*$`, unique across the bundle); `ContentBundle.version` is a required positive integer. Strict objects reject unknown keys. README documents the stability rule.

## App regression (vite preview :4175, Playwright Chromium, DPR 2)
| Viewport | Console errors | SW ready | Offline reload |
|---|---|---|---|
| phone 390x844 | 0 | yes | ok, "Offline: running from cache" |
| desktop 1280x800 | 0 | yes | ok, "Offline: running from cache" |

Keyboard: the page has no focusable controls yet (scaffold); Tab leaves focus on body at both sizes, as on main. Not applicable.
Preview server stopped afterwards.
