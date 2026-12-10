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
] as const)('accepts a reviewed translation for %s (%s)', (id, direction, answer) => {
  const card = buildCards([items.get(id)!]).find((card) => card.direction === direction)!
  expect(gradeTypedAnswer(answer, card.accepted)).toBe('correct')
  expect(gradeTypedAnswer(card.accepted[0], card.accepted)).toBe('correct')
})

it.each([
  ['phrase.links-hinten', 'de-en', 'You come in from upstage left'],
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
    expect(item.de).toBe('Auf welcher Seite')
    expect(item.en[0]).toBe('On which page')
    expect(card('en-de').prompt).toBe('On which page')
    expect(card('de-en').prompt).toBe('Auf welcher Seite')
    for (const meaning of card('de-en').accepted) expect(meaning).toMatch(/^On (which|what) page$/)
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
