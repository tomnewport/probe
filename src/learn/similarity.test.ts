import { describe, expect, it } from 'vitest'
import {
  closestModel,
  diffWords,
  GOOD_ENOUGH_SIMILARITY,
  levenshtein,
  normaliseForScore,
  proposedGrade,
  similarity,
} from './similarity'

describe('normaliseForScore', () => {
  it('lower-cases, strips punctuation and symbols, and collapses spaces', () => {
    expect(normaliseForScore('  Guten Tag,  Herr Müller!  ')).toBe('guten tag herr müller')
    expect(normaliseForScore('„Wo ist – die Bühne?“')).toBe('wo ist die bühne')
    expect(normaliseForScore('Takt 5: forte & piano')).toBe('takt 5 forte piano')
  })

  it('keeps umlauts and ß, and composes decomposed letters', () => {
    expect(normaliseForScore('SCHÖN Straße')).toBe('schön straße')
    expect(normaliseForScore('schön')).toBe('schön')
  })
})

describe('levenshtein', () => {
  it('counts insertions, deletions and substitutions', () => {
    expect(levenshtein([...'kitten'], [...'sitting'])).toBe(3)
    expect(levenshtein([...''], [...'abc'])).toBe(3)
    expect(levenshtein([...'abc'], [...'abc'])).toBe(0)
    expect(levenshtein(['der', 'pförtner'], ['die', 'pförtner'])).toBe(1)
  })
})

describe('similarity', () => {
  it('is 1 − distance / longer length on the normalised texts', () => {
    expect(similarity('Der Pförtner.', 'der pförtner')).toBe(1)
    // "der pförtner" (12) vs "die pförtner" (12): two substitutions.
    expect(similarity('die Pförtner', 'der Pförtner')).toBeCloseTo(1 - 2 / 12)
    expect(similarity('abc', 'xyz')).toBe(0)
    expect(similarity('', '')).toBe(1)
    expect(similarity('?!', 'Hallo')).toBe(0)
  })

  it('counts umlauts as letters, not as their base letter', () => {
    expect(similarity('schon', 'schön')).toBeCloseTo(1 - 1 / 5)
  })
})

describe('closestModel', () => {
  it('picks the most similar model answer, the first on a tie', () => {
    expect(closestModel('ich bin die neue Sängerin', ['Ich bin die neue Sopranistin.', 'Ich bin die neue Sängerin.'])).toEqual({
      model: 'Ich bin die neue Sängerin.',
      similarity: 1,
    })
    expect(closestModel('x', ['a', 'b']).model).toBe('a')
  })
})

describe('proposedGrade', () => {
  it(`proposes Good enough from ${GOOD_ENOUGH_SIMILARITY}`, () => {
    expect(GOOD_ENOUGH_SIMILARITY).toBe(0.8)
    expect(proposedGrade(0.8)).toBe('good-enough')
    expect(proposedGrade(1)).toBe('good-enough')
    expect(proposedGrade(0.79)).toBe('wrong')
  })
})

describe('diffWords', () => {
  it('marks words that differ, keeping their spelling and punctuation', () => {
    const { said, model } = diffWords('ich bin der neue Sänger', 'Ich bin die neue Sängerin.')
    expect(said).toEqual([
      { word: 'ich', match: true },
      { word: 'bin', match: true },
      { word: 'der', match: false },
      { word: 'neue', match: true },
      { word: 'Sänger', match: false },
    ])
    expect(model.map((w) => [w.word, w.match])).toEqual([
      ['Ich', true],
      ['bin', true],
      ['die', false],
      ['neue', true],
      ['Sängerin.', false],
    ])
  })

  it('marks missing and extra words', () => {
    const { said, model } = diffWords('wo ist bitte die Bühne', 'Wo ist die Bühne?')
    expect(said.filter((w) => !w.match).map((w) => w.word)).toEqual(['bitte'])
    expect(model.every((w) => w.match)).toBe(true)
    expect(diffWords('', 'Hallo').model).toEqual([{ word: 'Hallo', match: false }])
    // Stray punctuation isn't a word.
    expect(diffWords('Hallo –', 'Hallo').said).toEqual([{ word: 'Hallo', match: true }])
  })
})
