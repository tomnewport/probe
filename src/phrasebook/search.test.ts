import { describe, expect, it } from 'vitest'
import type { VocabItem } from '../content/schema'
import { buildEntries, matches, searchEntries, searchForms, toEntry } from './search'

const pfoertner: VocabItem = {
  id: 'vocab.pfoertner',
  de: 'Pförtner',
  en: ['stage door keeper', 'porter'],
  partOfSpeech: 'noun',
  article: 'der',
  plural: 'Pförtner',
}
const kbb: VocabItem = {
  id: 'vocab.kbb',
  de: 'Künstlerisches Betriebsbüro',
  en: ['artistic administration office', 'KBB'],
  partOfSpeech: 'noun',
  article: 'das',
}
const strasse: VocabItem = { id: 'vocab.strasse', de: 'Straße', en: ['street'], partOfSpeech: 'noun', article: 'die', plural: 'Straßen' }
const gruss: VocabItem = { id: 'vocab.toi', de: 'Toi, toi, toi!', en: ['break a leg'], partOfSpeech: 'phrase' }

const entries = buildEntries([strasse, pfoertner, gruss, kbb])
const found = (query: string) => searchEntries(entries, query).map((e) => e.item.id)

describe('phrasebook search', () => {
  it('lists every entry for an empty query, in German alphabetical order', () => {
    expect(found('')).toEqual(['vocab.kbb', 'vocab.pfoertner', 'vocab.strasse', 'vocab.toi'])
    expect(found('   ')).toHaveLength(4)
  })

  it('shows nouns with their article', () => {
    expect(toEntry(pfoertner).german).toBe('der Pförtner')
    expect(toEntry(gruss).german).toBe('Toi, toi, toi!')
  })

  it('finds entries by German, including the article and the plural', () => {
    expect(found('Pförtner')).toEqual(['vocab.pfoertner'])
    expect(found('der pf')).toEqual(['vocab.pfoertner'])
    expect(found('strassen')).toEqual(['vocab.strasse'])
    expect(found('toi')).toEqual(['vocab.toi'])
  })

  it('finds entries by any English meaning', () => {
    expect(found('porter')).toEqual(['vocab.pfoertner'])
    expect(found('Stage Door')).toEqual(['vocab.pfoertner'])
    expect(found('administration')).toEqual(['vocab.kbb'])
    expect(found('break a leg')).toEqual(['vocab.toi'])
  })

  it('is umlaut-insensitive: umlauts typed, written out or left off', () => {
    for (const q of ['Pförtner', 'Pfoertner', 'Pfortner', 'PFÖRTNER', 'pfo']) expect(found(q)).toEqual(['vocab.pfoertner'])
    for (const q of ['Künstler', 'Kuenstler', 'Kunstler', 'büro', 'buero', 'buro']) expect(found(q)).toEqual(['vocab.kbb'])
    for (const q of ['Straße', 'Strasse', 'STRASSE']) expect(found(q)).toEqual(['vocab.strasse'])
  })

  it('ignores case, surrounding and repeated whitespace', () => {
    expect(found('  STAGE   door ')).toEqual(['vocab.pfoertner'])
  })

  it('finds nothing for unrelated text', () => {
    expect(found('Intendant')).toEqual([])
  })

  it('compares in both spellings', () => {
    expect(searchForms(' Grüße ')).toEqual(['gruesse', 'grusse'])
    expect(matches(toEntry(pfoertner), 'pförtn')).toBe(true)
  })
})
