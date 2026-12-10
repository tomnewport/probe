import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { ContentBundle } from '../content/schema'
import { createGrammarChecker } from './grammar-check'

const bundle = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../content/bundle.json'), 'utf8'),
) as ContentBundle
const check = createGrammarChecker({ vocab: bundle.vocab })
const corrections = (text: string) => check(text).issues.map((i) => `${i.original} → ${i.correction}`)

describe('createGrammarChecker', () => {
  it('corrects the reported reply: um meinen Handy → um mein Handy (#169)', () => {
    const feedback = check('Ja, um meinen Handy')
    expect(feedback.issues).toHaveLength(1)
    expect(feedback.issues[0]).toMatchObject({ original: 'um meinen Handy', correction: 'um mein Handy', start: 4, end: 19 })
    expect(feedback.issues[0].explanation).toContain('neuter (das Handy)')
    expect(feedback.issues[0].explanation).toContain('accusative')
    expect(feedback.corrected).toBe('Ja, um mein Handy')
  })

  it('accepts grammatical replies that differ from the model answers', () => {
    for (const reply of [
      'Ja, um mein Handy.',
      'Ja, ich habe ein Passfoto auf meinem Handy.',
      'Nein, aber ich bringe morgen eins mit.',
      'Kann ich es morgen mitbringen?',
      'Ich habe keine Stimme und muss mich krankmelden.',
      'Ist das Ihr Handy?',
      'Wir können das essen.',
      'Die Schlüssel sind in der Garderobe.',
      'Ich komme um ein Uhr zur Probe.',
      'Ich habe den Namen des Dirigenten vergessen.',
      'Mit dem neuen Dirigenten proben wir im zweiten Stock.',
      'Ich gehe in die Kantine und dann ins Büro.',
    ]) {
      expect(check(reply).issues, reply).toEqual([])
    }
  })

  it("finds no problems in the course's own model answers", () => {
    for (const node of bundle.conversations) {
      for (const answer of node.modelAnswers) expect(check(answer).issues, answer).toEqual([])
    }
  })

  it('takes a multi-word vocab noun\'s gender only from adjective + noun, not from a name like der NV Bühne', () => {
    const local = createGrammarChecker({
      vocab: [
        { de: 'NV Bühne', partOfSpeech: 'noun', article: 'der' },
        { de: 'die kleine Probebühne', partOfSpeech: 'noun', article: 'die' },
      ],
    })
    expect(local('Auf welcher Bühne ist die Probe?').issues).toEqual([])
    expect(local('Ich bin auf dem Probebühne.').issues).toHaveLength(1)
  })

  it('checks article and possessive agreement with the noun', () => {
    expect(corrections('Ich habe einen Passfoto dabei.')).toEqual(['einen Passfoto → ein Passfoto'])
    expect(corrections('Das ist meine Ausweis.')).toEqual(['meine Ausweis → mein Ausweis'])
    expect(corrections('Das Garderobe ist oben.')).toEqual(['Das Garderobe → Die Garderobe'])
  })

  it('checks the case a preposition takes, including contractions', () => {
    expect(corrections('Ich warte für dem Gast.')).toEqual(['für dem Gast → für den Gast'])
    expect(corrections('Ich gehe zum Probe.')).toEqual(['zum Probe → zur Probe'])
    expect(corrections('Ich spreche mit der Dirigent.')).toEqual(['mit der Dirigent → mit dem Dirigenten'])
  })

  it('suggests the dative after a two-way preposition, and names the accusative', () => {
    const [issue] = check('Ich bin in den Garderobe.').issues
    expect(issue.correction).toBe('in der Garderobe')
    expect(issue.explanation).toContain('in die Garderobe')
  })

  it('checks weak nouns and adjective endings', () => {
    expect(corrections('Ich spreche mit dem Dirigent.')).toEqual(['mit dem Dirigent → mit dem Dirigenten'])
    expect(corrections('Ich brauche einen neue Ausweis.')).toEqual(['einen neue Ausweis → einen neuen Ausweis'])
  })

  it('checks ich, du, er and wir with common irregular verbs', () => {
    expect(corrections('Ich sind die neue Sopranistin.')).toEqual(['Ich sind → Ich bin'])
    expect(corrections('Hast ich morgen Probe?')).toEqual(['Hast ich → Habe ich'])
    expect(corrections('Wir kann morgen kommen.')).toEqual(['Wir kann → Wir können'])
    expect(corrections('Du hatte recht.')).toEqual(['Du hatte → Du hattest'])
    expect(check('Ich weiß, wir sind spät.').issues).toEqual([])
    expect(check('Ich hab morgen frei, und du hast Probe.').issues).toEqual([])
  })

  it('asks for a capital on a noun after an article', () => {
    expect(corrections('Ich habe ein neues handy.')).toEqual(['ein neues handy → ein neues Handy'])
  })

  it('applies several corrections to the whole reply', () => {
    expect(check('Ich sind mit meinen Handy in der Büro.').corrected).toBe('Ich bin mit meinem Handy im Büro.')
  })

  it('skips nouns it does not know, and look-alike compounds', () => {
    expect(check('Ich habe einen Xylofonbogen.').issues).toEqual([])
    expect(check('Das ist eine Legende.').issues).toEqual([])
  })
})
