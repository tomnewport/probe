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

  it.each([
    ['Wo finde ich die Probebühne?', 'Wo finde ich die Probebühne'],
    ['Hold back a little here please', 'Hold back a little here, please'],
    ['Ab wo bitte', 'Ab wo, bitte'],
    ['Kommen Sie bitte!', 'Kommen Sie bitte'],
    ['He is rehearsing.', 'He is rehearsing'],
    ['I’ll give you the cue', "I'll give you the cue"],
  ])('accepts %j and %j as punctuation variants', (input, model) => {
    expect(grade(input, model)).toBe('correct')
    expect(grade(model, input)).toBe('correct')
  })

  it('handles optional punctuation before evaluating spelling and article errors', () => {
    expect(grade('Wo finde ich di Probebühne?', 'Wo finde ich die Probebühne')).toBe('wrong')
    expect(grade('Ab wo, bite?', 'Ab wo, bitte')).toBe('almost')
    expect(grade('Hold back a litle here please.', 'Hold back a little here, please')).toBe('almost')
  })

  it('preserves meaningful punctuation inside answers', () => {
    expect(grade('Ill give you the cue', "I'll give you the cue")).toBe('almost')
    expect(grade('Ab dem 48 Takt', 'Ab dem 48. Takt')).toBe('almost')
    expect(grade('Takt 10141040', 'Takt 1014-1040')).not.toBe('correct')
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

  it('grades a one-edit article error anywhere in the answer as wrong', () => {
    // Each of these is one edit away, so only the article rule makes it wrong.
    expect(grade('in di Stadt', 'in die Stadt')).toBe('wrong')
    expect(grade('auf da Dach', 'auf das Dach')).toBe('wrong')
    expect(grade('in die Stadt', 'in di Stadt')).toBe('wrong') // also when the input has the article
    expect(grade('in dieStadt', 'in die Stadt')).toBe('wrong') // missing space next to an article
    expect(grade('indie Stadt', 'in die Stadt')).toBe('wrong')
    expect(grade('die Probe s', 'die Probes')).toBe('almost') // an extra space away from the article
  })

  it('grades a wrong case or number form of an article as wrong', () => {
    expect(grade('dem Lehrer', 'den Lehrer')).toBe('wrong')
    expect(grade('mit den Lehrer', 'mit dem Lehrer')).toBe('wrong')
    expect(grade('trotz der Regens', 'trotz des Regens')).toBe('wrong')
    expect(grade('ein Lehrerin', 'eine Lehrerin')).toBe('wrong')
    expect(grade('für eine Lehrer', 'für einen Lehrer')).toBe('wrong')
    expect(grade('mit einer Freund', 'mit einem Freund')).toBe('wrong')
    expect(grade('trotz einer Fehlers', 'trotz eines Fehlers')).toBe('wrong')
  })

  it('still allows a typo in the noun when the article is right', () => {
    expect(grade('in die Stdt', 'in die Stadt')).toBe('almost')
    expect(grade('mit dem Lehrr', 'mit dem Lehrer')).toBe('almost')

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

const grade = (input: string, ...accepted: string[]) => gradeTypedAnswer(input, accepted)

describe('English short forms and optional commas', () => {
  it.each([
    ['I will cut off here', "I'll cut off here"],
    ["I'll cut off here", 'I will cut off here'],
    ['You are on shortly', "You're on shortly"],
    ['I would like to confirm it', "I'd like to confirm it"],
    ["You were not in your light", "You weren't in your light"],
    ['Where is my dressing room', "Where's my dressing room"],
    ["the Countess's aria", "the Countess' aria"],
    ['Toi toi toi', 'Toi, toi, toi'],
  ])('accepts %s for %s', (given, accepted) => {
    expect(grade(given, accepted)).toBe('correct')
  })

  it('does not drop a word, change the tense or merge numbers', () => {
    expect(grade('I cut off here', "I'll cut off here")).toBe('wrong')
    expect(grade('You are in your light', "You aren't in your light")).toBe('wrong')
    expect(grade('430', '4,30')).not.toBe('correct')
  })

  it('still calls one typo almost, with or without the short form', () => {
    expect(grade("I'll cut of here", "I'll cut off here")).toBe('almost')
    expect(grade('I will cut of here', "I'll cut off here")).toBe('almost')
  })
})
