import { levenshtein, normaliseAnswer } from '../learn/grading'

export interface DistractorOptions<T> {
  /** The text compared with the answer. Defaults to the candidate itself (for strings). */
  text?: (candidate: T) => string
  /** A random source in [0, 1), used to break ties between equally distant candidates. */
  random?: () => number
}

/**
 * Picks up to `count` decoys for `answer` from `candidates`: the ones closest to it by
 * Levenshtein distance, so they look like the answer and the learner has to know it.
 *
 * Texts are compared after the typed-answer normalisation (case, surrounding and
 * repeated whitespace, `ä/ö/ü/ß` as `ae/oe/ue/ss`). A candidate that normalises to the
 * answer is never a decoy, and of candidates that normalise to the same text only one
 * is picked. Ties are broken at random. Returns fewer than `count` when there aren't
 * enough candidates, closest first.
 */
export function pickDistractors<T>(
  answer: string,
  candidates: readonly T[],
  count: number,
  { text = (c) => String(c), random = Math.random }: DistractorOptions<T> = {},
): T[] {
  const target = normaliseAnswer(answer)
  const seen = new Set([target])
  const pool: { candidate: T; distance: number }[] = []
  for (const candidate of shuffle(candidates, random)) {
    const key = normaliseAnswer(text(candidate))
    if (seen.has(key)) continue
    seen.add(key)
    pool.push({ candidate, distance: levenshtein(key, target) })
  }
  // Array.prototype.sort is stable, so equal distances keep their shuffled order.
  pool.sort((a, b) => a.distance - b.distance)
  return pool.slice(0, Math.max(0, count)).map((p) => p.candidate)
}

/** A shuffled copy (Fisher–Yates). */
function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(random() * (i + 1)))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
