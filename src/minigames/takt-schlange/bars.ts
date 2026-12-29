/**
 * Which bar numbers Takt-Schlange counts through, and the decoys beside each: numbers that
 * sound like it (siebzehn/siebzig, vierundzwanzig/zweiundvierzig) and its neighbours in the count.
 */
import type { ContentBundle } from '../../content/schema'
import { germanNumber } from '../../content/track-helpers'
import { pickDistractors } from '../distractors'

export type PackId = 'probe' | 'wagner'
/** Why a number is a decoy: it sounds like the target, or it is close to it in the count. */
export type DecoyKind = 'sound' | 'near'
export interface Decoy {
  bar: number
  kind: DecoyKind
}

/** Passages in a round; the count jumps to a new place, and the snake speeds up, at each. */
export const PASSAGES = 3
/** Bars counted in a passage, one after the other. */
export const BARS_PER_PASSAGE = 4
/** How far from the target a neighbour can be. */
export const NEAR = 3
/** Decoys beside each target: up to `SOUND_DECOYS` sound-alikes, the rest neighbours. */
export const DECOYS = 4
export const SOUND_DECOYS = 2

/** The lesson whose four-digit bar references the Wagner pack counts around. */
export const WAGNER_LESSON_ID = 'wagner.takte.phrasen'

const pick = <T>(items: readonly T[], random: () => number): T => items[Math.min(items.length - 1, Math.floor(random() * items.length))]

/** The number in words, split where it is spoken: 1417 → tausend, vierhundert, siebzehn. */
export function numberParts(n: number): string[] {
  const thousands = n - (n % 1000)
  const parts: string[] = []
  let rest = germanNumber(n)
  for (const round of [thousands, n - (n % 100)]) {
    if (!round) continue
    const spoken = parts.join('').length
    const upTo = germanNumber(round).length
    if (upTo === spoken) continue
    parts.push(rest.slice(0, upTo - spoken))
    rest = rest.slice(upTo - spoken)
  }
  return rest ? [...parts, rest] : parts
}

/**
 * The numbers most easily misheard for `n`, by its last two digits: -zehn for -zig and back
 * (17/70), units and tens the wrong way round (24/42), and sechzig for siebzig (61/71).
 * Most confusable first. Empty for numbers with no such partner (e.g. 1 to 12).
 */
export function soundAlikes(n: number): number[] {
  const rest = n % 100
  const tens = Math.floor(rest / 10)
  const unit = rest % 10
  const out: number[] = []
  if (rest >= 13 && rest <= 19) out.push(unit * 10)
  if (rest >= 30 && unit === 0) out.push(10 + tens)
  if (tens >= 2 && unit >= 1 && tens !== unit) out.push(unit * 10 + tens)
  if (tens === 6) out.push(rest + 10)
  if (tens === 7) out.push(rest - 10)
  return out.map((r) => n - rest + r)
}

/**
 * The decoys for a target: up to `SOUND_DECOYS` that sound like it, then neighbours at most
 * `NEAR` away. A number with no sound-alike of its own gets the closest-spelt one instead.
 * Every decoy keeps the target's thousands and hundreds, unless a neighbour crosses into the next.
 */
export function decoysFor(bar: number, random: () => number): Decoy[] {
  const isNear = (n: number) => Math.abs(n - bar) <= NEAR
  const sound = soundAlikes(bar)
    .filter((n) => !isNear(n))
    .slice(0, SOUND_DECOYS)
  if (sound.length === 0) {
    const base = bar - (bar % 100)
    const candidates = Array.from({ length: 99 }, (_, i) => base + i + 1).filter((n) => !isNear(n))
    sound.push(...pickDistractors(germanNumber(bar), candidates, 1, { text: germanNumber, random }))
  }
  const near: number[] = []
  for (let d = -NEAR; d <= NEAR; d++) {
    // Never drop below the target's number of digits, so Wagner bars stay four-digit.
    if (d !== 0 && bar + d >= 1 && bar + d <= 9999 && (bar < 1000 || bar + d >= 1000)) near.push(bar + d)
  }
  const neighbours: number[] = []
  while (near.length && neighbours.length < DECOYS - sound.length) {
    neighbours.push(...near.splice(near.indexOf(pick(near, random)), 1))
  }
  return [...sound.map((n) => ({ bar: n, kind: 'sound' as const })), ...neighbours.map((n) => ({ bar: n, kind: 'near' as const }))]
}

/** The four-digit bars named in the Wagner track's bar-number phrases, each once. */
export function wagnerBars(content: Pick<ContentBundle, 'lessons' | 'vocab'>): number[] {
  const ids = new Set(content.lessons.find((l) => l.id === WAGNER_LESSON_ID)?.itemIds)
  const bars = content.vocab.filter((v) => ids.has(v.id)).flatMap((v) => (v.de.match(/\b\d{4}\b/g) ?? []).map(Number))
  return [...new Set(bars)].filter((n) => n >= 1000)
}

/**
 * The bars of a round, in the order they are eaten: `PASSAGES` runs of `BARS_PER_PASSAGE`
 * consecutive bars, each running through an anchor bar that is easy to mishear.
 * - Probe: a -zehn number, then a round ten, then a bar in the hundreds.
 * - Wagner: three of the four-digit bars the Wagner track teaches.
 */
export function planBars(pack: PackId, content: Pick<ContentBundle, 'lessons' | 'vocab'>, random: () => number): number[] {
  const upTo = (n: number) => Math.min(n - 1, Math.floor(random() * n))
  let anchors: number[]
  if (pack === 'wagner') {
    let pool = wagnerBars(content)
    anchors = []
    while (pool.length && anchors.length < PASSAGES) {
      const anchor = pick(pool, random)
      anchors.push(anchor)
      // Far enough apart that no passage runs into the next one's anchor (1014 and 1017).
      pool = pool.filter((n) => Math.abs(n - anchor) >= BARS_PER_PASSAGE)
    }
    anchors.sort((a, b) => a - b)
  } else {
    const confusable = () => (random() < 0.5 ? 13 + upTo(7) : 30 + 10 * upTo(7))
    anchors = [13 + upTo(7), 30 + 10 * upTo(7), 100 * (1 + upTo(9)) + confusable()]
  }
  const bars: number[] = []
  for (const anchor of anchors) {
    // A passage starts after the last one ended, so no bar comes twice.
    const start = Math.max(anchor - upTo(BARS_PER_PASSAGE), pack === 'wagner' ? 1000 : 1, (bars.at(-1) ?? 0) + 1)
    for (let i = 0; i < BARS_PER_PASSAGE; i++) bars.push(start + i)
  }
  return bars
}
