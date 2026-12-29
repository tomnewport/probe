import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { buildCards } from '../learn/flashcards'
import { gradeTypedAnswer } from '../learn/grading'
import { loadContentFile } from './validate'

const bundle = loadContentFile(fileURLToPath(new URL('../../content/bundle.json', import.meta.url)))
const items = new Map(bundle.vocab.map((item) => [item.id, item]))

it.each([
  ['phrase.einsatz-geben', 'de-en', 'i will give you the cue'],
  ['phrase.auf-mich-schauen', 'en-de', 'Auf mich schauen, bitte'],
  ['phrase.wegen-probe-anrufen', 'de-en', 'I am calling about the rehearsal tomorrow'],
  ['phrase.krankmelden', 'de-en', 'I must unfortunately call in sick'],
  ['phrase.zur-rampe', 'de-en', 'Please go to the front of the stage'],
  ['phrase.dispo-raus', 'de-en', "Has tomorrow's schedule been published yet"],
  ['phrase.links-hinten', 'de-en', 'You come in from the rear left'],
  // Learner reports, as they were typed (#240 to #291).
  ['vocab.handynummer', 'de-en', 'the mobile phone number'],
  ['phrase.wo-ist-das-kbb', 'de-en', 'Where is KBB'],
  ['phrase.ausweis-abholen', 'de-en', 'Can I pick up my ID'],
  ['phrase.dispo-raus', 'de-en', 'Is the daily schedule for tomorrow already out'],
  ['phrase.vorsingen.beginne-mit', 'de-en', "I will begin with the Countess' aria"],
  ['phrase.vorsingen.beginne-mit', 'de-en', "I'll start with the Countess's aria"],
  ['phrase.vorsingen.beginne-mit', 'de-en', 'I will start with the aria of the Countess'],
  ['phrase.vorsingen.danke-einladung', 'en-de', 'Danke schön für die Einladung'],
  ['phrase.noch-einmal-ab-d', 'de-en', 'Once again from letter D'],
  ['phrase.ich-nehme-ab', 'de-en', 'I will cut off here'],
  ['phrase.zurueckhalten', 'de-en', 'Here hold back a little please'],
  ['phrase.zurueckhalten', 'en-de', 'Etwas zurückhalten hier, bitte'],
  ['phrase.zurueckhalten', 'en-de', 'Hier etwas zurückhalten bitte'],
  ['phrase.buehne.aus-welcher-gasse', 'de-en', 'From which wing do I come on'],
  ['phrase.buehne.weiter-zwei-vor-30', 'de-en', "We'll carry on from two bars before figure 30"],
  ['phrase.links-hinten', 'de-en', 'You come from upstage left'],
  ['phrase.links-hinten', 'de-en', 'You come on from back left'],
  ['phrase.zur-rampe', 'de-en', 'Go to the front of the stage please'],
  ['vocab.buehne.verdeckt', 'de-en', 'Hidden'],
  ['vocab.ziffer', 'de-en', 'the figure'],
  ['phrase.vorstellung.erster-akt-buehne', 'de-en', 'All cast and company for the first act to the stage please'],
  ['phrase.vorstellung.erster-akt-buehne', 'en-de', 'Alle Mitwirkenden des ersten Akts zur Bühne bitte'],
  ['phrase.vorstellung.gleich-dran', 'de-en', 'You are on shortly'],
  ['phrase.vorstellung.komme-sofort', 'de-en', 'I am coming straight away'],
  ['phrase.vorstellung.bitte-zur-buehne', 'en-de', 'Zur Bühne bitte'],
  ['phrase.vorstellung.nicht-im-licht', 'de-en', "In the second act, you weren't in the light"],
  ['phrase.vorstellung.toi-toi-toi', 'en-de', 'Toi toi toi'],
  ['vocab.technik.schminken', 'de-en', 'to put on make-up'],
  ['vocab.vorsingen.vom-blatt-singen', 'de-en', 'Sight-singing'],
  ['phrase.vorsingen.termin-bestaetigen', 'de-en', 'I would like to confirm my audition time'],
  ['phrase.technik.hinknien', 'de-en', 'I have to kneel in it'],
  ['phrase.technik.wann-maske', 'de-en', 'When should I be in the make-up department?'],
] as const)('accepts a reviewed translation for %s (%s)', (id, direction, answer) => {
  const card = buildCards([items.get(id)!]).find((card) => card.direction === direction)!
  expect(gradeTypedAnswer(answer, card.accepted)).toBe('correct')
  expect(gradeTypedAnswer(card.accepted[0], card.accepted)).toBe('correct')
})

it.each([
  ['phrase.links-hinten', 'de-en', 'You enter from the back right'],
  ['phrase.dispo-raus', 'de-en', 'Is the schedule for today out yet'],
  ['phrase.dispo-raus', 'de-en', "Tomorrow's schedule has been published"],
  ['phrase.auf-mich-schauen', 'en-de', 'Auf mich schaut, bitte'],
  ['phrase.wagner.takt-1417-nicht-1470', 'de-en', 'Bar 1470, not 1417'],
] as const)('does not accept a meaning or register change for %s (%s)', (id, direction, answer) => {
  const card = buildCards([items.get(id)!]).find((card) => card.direction === direction)!
  expect(gradeTypedAnswer(answer, card.accepted)).not.toBe('correct')
})

it('flags the unspecified stage viewpoint in the phrase note', () => {
  expect(items.get('phrase.links-hinten')?.notes).toMatch(/singer's left or the audience's varies/)
})

describe('phrase.welche-seite (#174)', () => {
  const item = items.get('phrase.welche-seite')!
  const cards = buildCards([item])
  const card = (direction: 'de-en' | 'en-de') => cards.find((card) => card.direction === direction)!

  it('cues the preposition in the English prompt and keeps both directions aligned', () => {
    expect(item.de).toBe('Auf welcher Seite?')
    expect(item.en[0]).toBe('On which page?')
    expect(card('en-de').prompt).toBe('On which page?')
    expect(card('de-en').prompt).toBe('Auf welcher Seite?')
    for (const meaning of card('de-en').accepted) expect(meaning).toMatch(/^On (which|what) page\?$/)
  })

  it('accepts the dative feminine German answer', () => {
    expect(gradeTypedAnswer('Auf welcher Seite', card('en-de').accepted)).toBe('correct')
    expect(gradeTypedAnswer('On which page?', card('de-en').accepted)).toBe('correct')
  })

  it.each(['Welches Seite', 'Welche Seite', 'Welche Seite ist es'])('rejects %s', (answer) => {
    expect(item.alternatives?.de ?? []).not.toContain(answer)
    expect(gradeTypedAnswer(answer, card('en-de').accepted)).not.toBe('correct')
  })
})

it.each([
  ['story.buehne.kritik', "How far forward is Mira's mark now?", '1m'],
  ['story.vorstellung.durchsagen', 'Where should the orchestra go?', 'in the orchestra pit'],
  ['story.vorsingen.ergebnis', 'What should you send the KBB?', 'the train tickets'],
])('accepts a reported story answer (%s)', (id, prompt, answer) => {
  const question = bundle.stories.find((story) => story.id === id)!.questions.find((q) => q.prompt === prompt)!
  expect(gradeTypedAnswer(answer, question.answers)).toBe('correct')
})
