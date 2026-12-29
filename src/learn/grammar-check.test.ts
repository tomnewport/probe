import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { ContentBundle } from '../content/schema'
import { createGrammarChecker } from './grammar-check'
import { germanTexts } from './spelling'

const bundle = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../content/bundle.json'), 'utf8'),
) as ContentBundle
const check = createGrammarChecker({ vocab: bundle.vocab, texts: germanTexts(bundle) })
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

describe('learner reports', () => {
  it.each([
    // #243, #244, #277: the preposition and the article before welch-
    ['Ich kann meinen Name an die Dispo nicht finden.', 'Ich kann meinen Namen auf der Dispo nicht finden.'],
    ['Ah danke. An der welche Bühne ist die Probe?', 'Ah danke. Auf welcher Bühne ist die Probe?'],
    ['An der welche Seite?', 'Auf welcher Seite?'],
    // #249: weak nouns, and verbs with the dative
    ['Ja, es passt mich. Sollte ich einen Pianist bringen?', 'Ja, es passt mir. Sollte ich einen Pianisten bringen?'],
    ['Können Sie mich helfen?', 'Können Sie mir helfen?'],
    // #278: a missing article
    ['Danke, wir beginnen ab Auftakt zu Ziffer 17.', 'Danke, wir beginnen ab dem Auftakt zu Ziffer 17.'],
    ['Ich gehe in Kantine.', 'Ich gehe in die Kantine.'],
    ['Ich bin in Kantine.', 'Ich bin in der Kantine.'],
    // #279: word order
    ['Ich möchte sprechen mit Frau Schneider.', 'Ich möchte mit Frau Schneider sprechen.'],
    ['Ich habe vergessen meinen Ausweis.', 'Ich habe meinen Ausweis vergessen.'],
    ['Ich kann nicht finden die Probebühne.', 'Ich kann die Probebühne nicht finden.'],
    ['Morgen ich habe Probe.', 'Morgen habe ich Probe.'],
    ['Um zehn ich habe Probe.', 'Um zehn habe ich Probe.'],
    ['Wo ich kann mich einsingen?', 'Wo kann ich mich einsingen?'],
    ['Ich komme nicht, weil ich bin krank.', 'Ich komme nicht, weil ich krank bin.'],
    ['Entschuldigung, ich nicht verstehe.', 'Entschuldigung, ich verstehe nicht.'],
    // #232: spelling
    ['Ich habe meinen Schlussel vergesen.', 'Ich habe meinen Schlüssel vergessen.'],
    ['Die Vorstelung ist auf der Buhne.', 'Die Vorstellung ist auf der Bühne.'],
    // Every pass on the same words
    ['Ich möchte sprechen mit den Dirigent.', 'Ich möchte mit dem Dirigenten sprechen.'],
  ])('corrects %s', (reply, corrected) => {
    expect(check(reply).corrected).toBe(corrected)
  })

  it('gives offsets in the reply as it was typed, also after earlier corrections', () => {
    const reply = 'Schlussel weg. Ich kann nicht finden die Probebuhne.'
    const spans = check(reply).issues.map((i) => reply.slice(i.start, i.end))
    expect(spans).toEqual(['Schlussel', 'nicht finden die Probebuhne', 'Probebuhne'])
  })

  it.each([
    'Ich weiß nicht, wo ich bin.',
    'Wissen Sie, ob ich morgen Probe habe?',
    'Ich glaube, dass ich habe kommen müssen.',
    'Kann ich essen gehen?',
    'Ich möchte wissen, ob Sie kommen können.',
    'Ich möchte wissen wo die Kantine ist.',
    'Der Mann, mit dem ich habe sprechen wollen, ist da.',
    'Können wir noch einmal anfangen ab Ziffer 12?',
    'Heute Abend habe ich Probe.',
    'Wenn ich fertig bin, komme ich.',
    'Wenn ich fertig bin komme ich.',
    'Ich halte mich an den Plan.',
    'Ich warte an der Pforte.',
    'Ich bin auf Bühne 2.',
    'Das passt mir gut.',
    'Ich habe mich an die Bühne gewöhnt.',
    'Darf ich hier sitzen?',
    'Ich muss mich umziehen und schminken.',
    'Ich habe gehört, dass die Probe ausfällt.',
    'Wann kann ich kommen?',
    'Um wie viel Uhr habe ich Probe?',
    'Nach der Probe gehe ich in die Kantine.',
    'Morgen, ich habe um zehn Probe.',
    'Die Masse ist gut.',
    'Meine Kollegen heißen Müller und Meier.',
    'Ich habe Hunger, können wir etwas essen in der Pause?',
    'Ich möchte gern anfangen, bitte.',
    'Ich habe Halsschmerzen, deshalb kann ich nicht singen.',
    'Ich würde gerne später kommen als geplant.',
    'Das Buch liegt auf dem Tisch.',
    'Weil ich krank bin, kann ich heute nicht singen.',
    'Ich habe es gestern vergessen, weil ich müde war.',
    'Ich brauche neue Schuhe für die Rolle.',
    'Wie lange dauert die Fahrt?',
    'Haben Sie einen Moment Zeit für mich?',
    'Leider habe ich verschlafen, es tut mir leid.',
    'Ich kann um elf Uhr dort sein, passt Ihnen das?',
    'Ohne Noten kann ich nicht proben.',
    'Sie haben gesagt, ich soll hier warten.',
    'Seit gestern habe ich Husten.',
    'Am Montag bin ich in Wien.',
    'Für wen soll ich das machen?',
    'Ich bin mit dem Zug gekommen.',
    'Der Kapellmeister möchte mich hören',
    'Welche Rolle singen Sie?',
    'Ich weiß nicht wann ich singen muss.',
    'Danke dass Sie mir geholfen haben',
    'Ich singe die Rolle der Susanna.',
    'Könnten Sie mich morgen anrufen?',
    'Ich finde den Weg auf die Bühne nicht.',
    'Wo muss ich hin?',
    'Ich will nach Hause gehen weil ich müde bin.',
    'Darf ich Sie etwas fragen?',
    'Ich habe Sie nicht verstanden heute',
    'Ich möchte das Fenster öffnen, mir ist heiß.',
    'Wir sind an der Bühne vorbei gegangen.',
    'Ich habe viel zu tun.',
    'Wegen des Streiks kommt mein Zug später.',
    'Kann ich hier parken?',
    'Ich bin gestern angekommen und habe noch keinen Schlüssel.',
    'Es freut mich, Sie kennenzulernen.',
    'Sagen Sie mir bitte, wann ich dran bin.',
    'Ich trage eine Brille.',
    'Die Leiter ist kaputt.',
    'Ich habe den ganzen Tag geprobt.',
  ])('says nothing about %s', (reply) => {
    expect(check(reply).issues).toEqual([])
  })

  it('finds nothing in any German the course teaches', () => {
    const wrong = [...new Set(germanTexts(bundle))].flatMap((text) => check(text).issues.map((i) => `${i.original} → ${i.correction}`))
    expect(wrong).toEqual([])
  })

  it('leaves spelling alone without a word list', () => {
    expect(createGrammarChecker()('Ich suche die Buhne.').issues).toEqual([])
  })
})
