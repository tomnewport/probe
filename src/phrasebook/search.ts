/**
 * Phrasebook search: every vocab item (words, set phrases, roles, departments) is an
 * entry, searchable by its German (with article and plural) and its English meanings.
 *
 * Matching ignores case, surrounding and repeated whitespace, and umlauts: `Pförtner`,
 * `Pfoertner` and `Pfortner` all find "der Pförtner", and `ss` finds `ß`.
 */
import type { VocabItem } from '../content/schema'
import { normaliseAnswer } from '../learn/grading'
import { germanForm } from '../learn/flashcards'

/**
 * The two spellings text is compared in: umlauts written out (`ä` → `ae`, as in typed
 * answers) and umlauts dropped (`ä` → `a`, and any other accent removed). A query matches
 * when it is found in either spelling, so learners can type umlauts, write them out, or
 * leave the dots off.
 */
export function searchForms(text: string): [string, string] {
  const spelledOut = normaliseAnswer(text)
  const dropped = text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/ß/g, 'ss')
  return [spelledOut, dropped]
}

export interface PhrasebookEntry {
  item: VocabItem
  /** German as shown, with the article for nouns (`der Pförtner`). */
  german: string
  /** Search forms of every searchable text of the entry. */
  keys: string[]
}

export function toEntry(item: VocabItem): PhrasebookEntry {
  const german = germanForm(item)
  const texts = [german, ...(item.plural ? [item.plural] : []), ...item.en]
  return { item, german, keys: texts.flatMap(searchForms) }
}

const collator = new Intl.Collator('de', { sensitivity: 'base' })

/** Phrasebook entries for the bundle's vocab, in German alphabetical order (ignoring articles). */
export function buildEntries(vocab: readonly VocabItem[]): PhrasebookEntry[] {
  return vocab.map(toEntry).sort((a, b) => collator.compare(a.item.de, b.item.de))
}

/** Whether `entry` matches `query`. An empty query matches everything. */
export function matches(entry: PhrasebookEntry, query: string): boolean {
  const forms = searchForms(query)
  if (forms[0] === '') return true
  return entry.keys.some((key) => forms.some((form) => key.includes(form)))
}

/** The entries matching `query`, in their original order. */
export function searchEntries(entries: readonly PhrasebookEntry[], query: string): PhrasebookEntry[] {
  return entries.filter((entry) => matches(entry, query))
}
