/**
 * Text similarity for spoken answers: how close a transcript is to a model answer.
 *
 * Both texts are normalised first (`normaliseForScore`): Unicode NFC, lower case (German
 * rules), every punctuation mark and symbol replaced by a space, and runs of whitespace
 * collapsed to one space, trimmed. Umlauts and ß are kept: "schon" and "schön" differ.
 *
 * The score is the normalised Levenshtein similarity of the two normalised strings, counted
 * in characters (Unicode code points):
 *
 *     similarity(a, b) = 1 − levenshtein(a, b) / max(length(a), length(b))
 *
 * where `levenshtein` is the fewest single-character insertions, deletions and substitutions
 * that turn one into the other. It runs from 0 (nothing in common) to 1 (the same after
 * normalising); two empty texts score 1.
 */

/** Similarity from which a spoken answer is proposed as Good enough (else Wrong). */
export const GOOD_ENOUGH_SIMILARITY = 0.8

/** Normalises a text for scoring: NFC, lower case, punctuation and symbols removed, spaces collapsed. */
export function normaliseForScore(text: string): string {
  return text
    .normalize('NFC')
    .toLocaleLowerCase('de-DE')
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
}

/** Levenshtein distance between two sequences (characters of a string, or words). */
export function levenshtein<T>(a: readonly T[], b: readonly T[]): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    previous = current
  }
  return previous[b.length]
}

/** Normalised Levenshtein similarity (0–1) of two texts, after `normaliseForScore`. */
export function similarity(a: string, b: string): number {
  const x = [...normaliseForScore(a)]
  const y = [...normaliseForScore(b)]
  const longest = Math.max(x.length, y.length)
  return longest === 0 ? 1 : 1 - levenshtein(x, y) / longest
}

/** The model answer closest to `transcript`, with its similarity; the first wins a tie. */
export function closestModel(transcript: string, models: readonly string[]): { model: string; similarity: number } {
  if (models.length === 0) throw new Error('closestModel needs at least one model answer')
  let best = { model: models[0], similarity: similarity(transcript, models[0]) }
  for (const model of models.slice(1)) {
    const score = similarity(transcript, model)
    if (score > best.similarity) best = { model, similarity: score }
  }
  return best
}

/** The grade a similarity proposes: Good enough from `GOOD_ENOUGH_SIMILARITY`, else Wrong. */
export function proposedGrade(score: number): 'wrong' | 'good-enough' {
  return score >= GOOD_ENOUGH_SIMILARITY ? 'good-enough' : 'wrong'
}

/** One word of a text, as written, and whether it matches a word of the other text. */
export interface DiffWord {
  word: string
  match: boolean
}

/**
 * Lines up the words of `said` and `model` (compared after `normaliseForScore`) with the
 * fewest word insertions, deletions and substitutions, and marks each word of each text as
 * matching or not. The words keep their original spelling and punctuation for display.
 */
export function diffWords(said: string, model: string): { said: DiffWord[]; model: DiffWord[] } {
  const words = (text: string) => text.split(/\s+/u).filter((w) => normaliseForScore(w) !== '')
  const a = words(said)
  const b = words(model)
  const na = a.map(normaliseForScore)
  const nb = b.map(normaliseForScore)
  // cost[i][j]: edit distance between the first i words of `said` and the first j of `model`.
  const cost = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  )
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      cost[i][j] = Math.min(cost[i - 1][j] + 1, cost[i][j - 1] + 1, cost[i - 1][j - 1] + (na[i - 1] === nb[j - 1] ? 0 : 1))
    }
  }
  const saidMatch = a.map(() => false)
  const modelMatch = b.map(() => false)
  let i = a.length
  let j = b.length
  while (i > 0 && j > 0) {
    if (na[i - 1] === nb[j - 1] && cost[i][j] === cost[i - 1][j - 1]) {
      saidMatch[i - 1] = modelMatch[j - 1] = true
      i--
      j--
    } else if (cost[i][j] === cost[i - 1][j - 1] + 1) {
      i--
      j--
    } else if (cost[i][j] === cost[i - 1][j] + 1) {
      i--
    } else {
      j--
    }
  }
  return {
    said: a.map((word, k) => ({ word, match: saidMatch[k] })),
    model: b.map((word, k) => ({ word, match: modelMatch[k] })),
  }
}
