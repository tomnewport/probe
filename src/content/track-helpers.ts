import type { ConversationNode, VocabItem } from './schema'
export { prefixPairs } from '../learn/grading'

// Helpers shared by the content-track tests (ankommen-track.test.ts, probe-track.test.ts,
// wagner-track.test.ts).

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
 * `tausendzweihundertvierundachtzig`, 1162 → `tausendeinhundertzweiundsechzig`. Used by
 * Takt-Schlange, and to check the spoken forms written in content notes.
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

/**
 * Phrases carry no `.` or `!`, and a `?` only when they are questions, on the German and on every
 * accepted answer alike (#247). Grading ignores final punctuation, so none of it has to be typed.
 */
export function finalPunctuationProblems(phrase: Pick<VocabItem, 'de' | 'en' | 'alternatives' | 'decoys'>): string[] {
  const question = phrase.de.endsWith('?')
  const { en, alternatives, decoys = [] } = phrase
  return [phrase.de, ...en, ...(alternatives?.en ?? []), ...(alternatives?.de ?? []), ...decoys].filter(
    (text) => /[.!]$/.test(text) || text.endsWith('?') !== question,
  )
}
