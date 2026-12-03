import type { ConversationNode } from './schema'
import { normaliseAnswer } from '../learn/grading'

// Helpers shared by the content-track tests (ankommen-track.test.ts, probe-track.test.ts,
// wagner-track.test.ts).

/**
 * Pairs of accepted answers for one item where one is a strict prefix of the other, after
 * normalisation. A typed answer is accepted on the keystroke that matches, so the longer form
 * could never be typed in full: the rest would spill into the next card. The one exception is
 * a longer form that only adds final punctuation (`…Moment` and `…Moment!`, as grammar answers
 * list both): the typed-answer field clears a field holding only `.`, `!`, `?` or spaces, so
 * that punctuation never spills into the next card.
 */
export function prefixPairs(answers: readonly string[]): string[] {
  const norm = answers.map(normaliseAnswer)
  const onlyAddsFinalPunctuation = (a: string, b: string) => /^[\s.!?]+$/.test(b.slice(a.length))
  return norm.flatMap((a) =>
    norm.filter((b) => b !== a && b.startsWith(a) && !onlyAddsFinalPunctuation(a, b)).map((b) => `${a} < ${b}`),
  )
}

/** Node ids reachable from `root` through replies, `root` first. */
export function reachableNodes(conversations: ReadonlyMap<string, ConversationNode>, root: string): string[] {
  const seen: string[] = []
  const visit = (id: string) => {
    if (seen.includes(id)) return
    seen.push(id)
    for (const r of conversations.get(id)?.replies ?? []) visit(r.next)
  }
  visit(root)
  return seen
}

const UNITS = ['', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf', 'dreizehn', 'vierzehn', 'fünfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn']
const TENS = ['', '', 'zwanzig', 'dreißig', 'vierzig', 'fünfzig', 'sechzig', 'siebzig', 'achtzig', 'neunzig']

/**
 * A whole number from 1 to 9999 in German words, as one word: 1284 →
 * `tausendzweihundertvierundachtzig`, 1162 → `tausendeinhundertzweiundsechzig`. Used to check the
 * spoken forms written in content notes.
 */
export function germanNumber(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 9999) throw new RangeError(`germanNumber: ${n} is not in 1–9999`)
  const below100 = (x: number) => {
    if (x < 20) return UNITS[x]
    const unit = x % 10
    return `${unit ? `${unit === 1 ? 'ein' : UNITS[unit]}und` : ''}${TENS[Math.floor(x / 10)]}`
  }
  const thousands = Math.floor(n / 1000)
  const hundreds = Math.floor(n / 100) % 10
  let words = thousands ? `${thousands === 1 ? '' : UNITS[thousands]}tausend` : ''
  // 100 alone is hundert, but after tausend it is einhundert (tausendeinhundert).
  if (hundreds) words += `${hundreds === 1 ? (thousands ? 'ein' : '') : UNITS[hundreds]}hundert`
  return words + below100(n % 100)
}
