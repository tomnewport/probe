import { describe, expect, it } from 'vitest'
import type { VocabItem } from '../content/schema'
import { sharesVocabAnswer, uniqueAnswers, vocabAnswers } from './vocab-answers'

const phrase: VocabItem = {
  id: 'phrase.wait',
  de: 'Warten Sie bitte',
  en: ['Please wait', 'Wait here'],
  partOfSpeech: 'phrase',
  alternatives: { en: ['Hold on please'], de: ['Bitte warten Sie'] },
}

describe('vocab answers', () => {
  it('keeps primary spellings first when deduplicating by the actual grading rules', () => {
    expect(uniqueAnswers(['Grüßen Sie ihn', ' GRUESSEN   SIE ihn ', 'Grüßen Sie ihn', 'Bitte warten Sie'])).toEqual([
      'Grüßen Sie ihn',
      'Bitte warten Sie',
    ])
    expect(vocabAnswers(phrase, 'en')).toEqual(['Please wait', 'Wait here', 'Hold on please'])
    expect(vocabAnswers(phrase, 'de')).toEqual(['Warten Sie bitte', 'Bitte warten Sie'])
    expect(phrase.en).toEqual(['Please wait', 'Wait here'])
  })

  it('preserves required noun articles even if an unvalidated item provides alternatives', () => {
    const noun: VocabItem = { id: 'noun.probe', de: 'Probe', en: ['rehearsal'], partOfSpeech: 'noun', article: 'die', alternatives: { de: ['Probe'] } }
    expect(vocabAnswers(noun, 'de')).toEqual(['die Probe'])
  })

  it('finds overlaps in existing English meanings, alternatives, or German forms', () => {
    expect(sharesVocabAnswer(phrase, { ...phrase, id: 'phrase.english', de: 'Bleiben Sie hier', en: ['Stay there'], alternatives: { en: ['WAIT  HERE'] } })).toBe(true)
    expect(sharesVocabAnswer(phrase, { ...phrase, id: 'phrase.alias', de: 'Einen Moment bitte', en: ['One moment'], alternatives: { en: ['HOLD ON PLEASE'] } })).toBe(true)
    expect(sharesVocabAnswer(phrase, { ...phrase, id: 'phrase.german', de: 'Bitte warten Sie', en: ['Stay there'], alternatives: undefined })).toBe(true)
    expect(sharesVocabAnswer(phrase, { id: 'phrase.sing', de: 'Singen Sie bitte', en: ['Please sing'], partOfSpeech: 'phrase' })).toBe(false)
  })
})
