/**
 * Shared grading rules for typed answers (decided in #2): vocab flashcards, grammar drills
 * and story short answers all grade with `gradeTypedAnswer`, the typed-answer field's
 * default matcher.
 *
 * - Correct: matches an accepted answer ignoring case and surrounding whitespace, with
 *   optional sentence punctuation ignored, `ae/oe/ue/ss` accepted for `ä/ö/ü/ß` and English
 *   short forms matching their full forms (`I'll` and `I will`).
 * - Almost: one edit (Levenshtein distance 1, after that normalisation) away from an
 *   accepted answer of `ALMOST_MIN_LETTERS` or more letters. The caller shows the spelling
 *   and requeues the card, as for a wrong answer.
 * - Wrong: everything else, including any mistake in or next to a German article
 *   (der/die/das and the case and number forms in `ARTICLES`), anywhere in the answer, even
 *   when it is only one edit away.
 */
import type { Matcher, Verdict } from './typed-answer'

/** Shortest answer, in letters (not counting a leading article), that can be "almost". */
export const ALMOST_MIN_LETTERS = 5

/**
 * German articles whose errors are always wrong, never "almost": a wrong article, or a wrong
 * case or number form of one, is a grammar mistake rather than a typo (#2).
 */
const ARTICLES = new Set([
  'der', 'die', 'das', 'den', 'dem', 'des',
  'ein', 'eine', 'einen', 'einem', 'einer', 'eines',
])

/**
 * Normalises an answer for comparison: Unicode NFC, lower case, trimmed, inner whitespace
 * collapsed, and `ä/ö/ü/ß` spelled `ae/oe/ue/ss`. Sentence-ending marks and commas are
 * optional (#172, #276). Curly apostrophes match straight ones, and `Countess's` matches
 * `Countess'` (#250): both are standard for a name ending in s.
 */
export function normaliseAnswer(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/, '')
    .trimEnd()
    // A comma between digits is part of the number.
    .replace(/(?<!\d)\s*,\s*|\s*,\s*(?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/’/g, "'")
    .replace(/s's(?= |$)/g, "s'")
}

/** English short forms and the full form each stands for, on normalised text. */
const CONTRACTIONS: readonly (readonly [RegExp, string])[] = [
  [/\bwon't\b/g, 'will not'],
  [/\b(?:can't|cannot)\b/g, 'can not'],
  [/\b(\w+)n't\b/g, '$1 not'],
  [/\b(i)'m\b/g, '$1 am'],
  [/\b(you|we|they)'re\b/g, '$1 are'],
  [/\b(i|you|he|she|it|we|they|that|there)'ll\b/g, '$1 will'],
  [/\b(i|you|we|they)'ve\b/g, '$1 have'],
  // `'d` before another word can be "had"; before "like" it is always "would".
  [/\b(i|you|he|she|we|they)'d like\b/g, '$1 would like'],
  [/\b(he|she|it|that|there|here|what|where|when|who|how)'s\b/g, '$1 is'],
]

/** Normalised text with English short forms written out, so `I will` matches `I'll` (#256). */
function writtenOut(normalised: string): string {
  return CONTRACTIONS.reduce((text, [short, full]) => text.replace(short, full), normalised)
}

/**
 * Accepted answers that would finish typing before a longer answer can be entered.
 * Answers that differ only in optional punctuation have the same normalized form.
 */
export function prefixPairs(answers: readonly string[]): string[] {
  const norm = answers.map(normaliseAnswer)
  return norm.flatMap((a) =>
    norm.filter((b) => b !== a && b.startsWith(a)).map((b) => `${a} < ${b}`),
  )
}

/** Levenshtein edit distance (insertions, deletions and substitutions each cost 1). */
export function levenshtein(a: string, b: string): number {
  const x = [...a]
  const y = [...b]
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j)
  for (let i = 1; i <= x.length; i++) {
    const row = [i]
    for (let j = 1; j <= y.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1))
    }
    prev = row
  }
  return prev[y.length]
}

/** The leading article of a normalised answer, if it has one and more follows. */
function leadingArticle(normalised: string): string | undefined {
  const space = normalised.indexOf(' ')
  if (space < 0) return undefined
  const first = normalised.slice(0, space)
  return ARTICLES.has(first) ? first : undefined
}

/**
 * Whether the edit between two normalised answers touches an article: after dropping the
 * words both share at the start and at the end, any remaining word on either side is an
 * article. This covers a misspelt article anywhere in the answer (`in di Stadt`) and a
 * missing or extra space next to one (`dieProbe`).
 */
function editTouchesArticle(given: string, expected: string): boolean {
  const a = given.split(' ')
  const b = expected.split(' ')
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  ) {
    end++
  }
  const changed = [...a.slice(start, a.length - end), ...b.slice(start, b.length - end)]
  return changed.some((word) => ARTICLES.has(word))
}

/** Grades `input` against one accepted answer. */
export function gradeAgainst(input: string, accepted: string): Verdict {
  const given = normaliseAnswer(input)
  const expected = normaliseAnswer(accepted)
  if (given === '') return 'wrong'
  if (given === expected || writtenOut(given) === writtenOut(expected)) return 'correct'
  // A typo is one edit from the answer as authored, or with its short forms written out.
  const near = [
    [given, expected],
    [writtenOut(given), writtenOut(expected)],
  ].find(([a, b]) => levenshtein(a, b) === 1)
  if (!near) return 'wrong'

  // An article error is always wrong, wherever the article is in the answer.
  if (editTouchesArticle(near[0], near[1])) return 'wrong'

  // Only answers of 5+ letters (as written, not counting the article) tolerate a typo.
  const article = leadingArticle(expected)
  const word = article === undefined ? accepted : accepted.trim().replace(/^\S+\s+/, '')
  const letters = word.match(/\p{L}/gu)?.length ?? 0
  return letters >= ALMOST_MIN_LETTERS ? 'almost' : 'wrong'
}

/** The shared matcher: `correct` if any accepted answer matches, else `almost` if any is near. */
export const gradeTypedAnswer: Matcher = (input, accepted) => {
  const verdicts = accepted.map((a) => gradeAgainst(input, a))
  if (verdicts.includes('correct')) return 'correct'
  if (verdicts.includes('almost')) return 'almost'
  return 'wrong'
}
