import { describe, expect, it } from 'vitest'
import { gradeAgainst, gradeTypedAnswer, levenshtein, normaliseAnswer } from './grading'

describe('normaliseAnswer', () => {
  it('lower-cases, trims and collapses whitespace', () => {
    expect(normaliseAnswer('  Die   PROBE \n')).toBe('die probe')
  })

  it('spells umlauts and ß out so either spelling compares equal', () => {
    expect(normaliseAnswer('der Pförtner')).toBe(normaliseAnswer('der Pfoertner'))
    expect(normaliseAnswer('die Straße')).toBe(normaliseAnswer('die Strasse'))
    expect(normaliseAnswer('ÄÖÜ')).toBe('aeoeue')
  })

  it('treats composed and decomposed umlauts alike', () => {
    expect(normaliseAnswer('Müller')).toBe(normaliseAnswer('Müller'))
  })
})

describe('levenshtein', () => {
  it('counts insertions, deletions and substitutions', () => {
    expect(levenshtein('probe', 'probe')).toBe(0)
    expect(levenshtein('probe', 'prbe')).toBe(1)
    expect(levenshtein('probe', 'probes')).toBe(1)
    expect(levenshtein('probe', 'prove')).toBe(1)
    expect(levenshtein('probe', 'porbe')).toBe(2)
    expect(levenshtein('', 'abc')).toBe(3)
  })
})

describe('gradeTypedAnswer', () => {
  const grade = (input: string, ...accepted: string[]) => gradeTypedAnswer(input, accepted)

  it('ignores case and surrounding whitespace', () => {
    expect(grade('DIE PROBE', 'die Probe')).toBe('correct')
    expect(grade('  die probe  ', 'die Probe')).toBe('correct')
    expect(grade('to rehearse', 'To rehearse')).toBe('correct')
  })

  it('accepts ae/oe/ue for ä/ö/ü and ss for ß as correct', () => {
    expect(grade('der Pfoertner', 'der Pförtner')).toBe('correct')
    expect(grade('das Maedchen', 'das Mädchen')).toBe('correct')
    expect(grade('ueben', 'üben')).toBe('correct')
    expect(grade('die Strasse', 'die Straße')).toBe('correct')
    expect(grade('der Fuss', 'der Fuß')).toBe('correct')
  })

  it('grades one typo on answers of 5+ letters as almost', () => {
    expect(grade('proen', 'proben')).toBe('almost') // deletion
    expect(grade('probben', 'proben')).toBe('almost') // insertion
    expect(grade('prowen', 'proben')).toBe('almost') // substitution
    expect(grade('to rehears', 'to rehearse')).toBe('almost')
    expect(grade('der Pförtnr', 'der Pförtner')).toBe('almost')
    expect(grade('der Pfortner', 'der Pförtner')).toBe('almost') // missing umlaut
    expect(grade('Probe', 'Probe')).toBe('correct')
    expect(grade('Prbe', 'Probe')).toBe('almost')
  })

  it('does not tolerate a typo on answers shorter than 5 letters', () => {
    expect(grade('Hnd', 'Hund')).toBe('wrong')
    expect(grade('die Ur', 'die Uhr')).toBe('wrong') // the article doesn't count towards the length
    expect(grade('gu', 'gut')).toBe('wrong')
  })

  it('grades two or more edits as wrong', () => {
    expect(grade('porbe', 'Probe')).toBe('wrong')
    expect(grade('prb', 'Probe')).toBe('wrong')
    expect(grade('doorman', 'stage door keeper')).toBe('wrong')
  })

  it('always grades article errors as wrong, never almost', () => {
    expect(grade('der Probe', 'die Probe')).toBe('wrong')
    expect(grade('das Probe', 'die Probe')).toBe('wrong')
    expect(grade('die Pförtner', 'der Pförtner')).toBe('wrong')
    expect(grade('der Mädchen', 'das Mädchen')).toBe('wrong')
    expect(grade('di Probe', 'die Probe')).toBe('wrong')
    expect(grade('dieProbe', 'die Probe')).toBe('wrong')
    expect(grade('Pförtner', 'der Pförtner')).toBe('wrong')
  })

  it('still allows a typo in the noun when the article is right', () => {
    expect(grade('die Prbe', 'die Probe')).toBe('almost')
    expect(grade('DIE prob', 'die Probe')).toBe('almost')
  })

  it('grades an empty answer as wrong', () => {
    expect(grade('', 'Probe')).toBe('wrong')
    expect(grade('   ', 'Probe')).toBe('wrong')
  })

  it('prefers correct over almost across several accepted answers', () => {
    expect(grade('trial', 'rehearsal', 'trial')).toBe('correct')
    expect(grade('rehersal', 'rehearsal', 'trial')).toBe('almost')
    expect(grade('tril', 'rehearsal', 'trial')).toBe('almost')
    expect(grade('test', 'rehearsal', 'trial')).toBe('wrong')
  })
})

describe('gradeAgainst', () => {
  it('grades against a single accepted answer', () => {
    expect(gradeAgainst('Strasse', 'Straße')).toBe('correct')
    expect(gradeAgainst('Strase', 'Straße')).toBe('almost')
  })
})
