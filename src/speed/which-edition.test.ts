// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ScoreExcerpt } from '../content/schema'
import type { NewAttempt } from '../learner/repository'
import { ScoreMap } from '../score/map'
import { WHICH_EDITION_COUNT, pickEditionQuestions, renderWhichEditionDrill, type EditionQuestion } from './which-edition'

const file = (score: string, name: string) => readFileSync(resolve(__dirname, `../../content/scores/${score}/${name}`), 'utf8')
const load = (score: string) => ScoreMap.parse(JSON.parse(file(score, 'map.json')))
const map = load('abendlied')

const seeded = (seed = 1) => () => {
  seed = (seed * 16807) % 2147483647
  return (seed - 1) / 2147483646
}

describe('pickEditionQuestions', () => {
  it.each(['abendlied', 'tannhauser-abendstern'])('%s: always names a place the excerpt doesn’t have, with one right reply', (name) => {
    const score = load(name)
    for (let seed = 1; seed <= 200; seed++) {
      const questions = pickEditionQuestions(score, undefined, seeded(seed))
      expect(questions).toHaveLength(WHICH_EDITION_COUNT)
      expect(questions.filter((q) => q.kind === 'ask')).toHaveLength(3)
      for (const q of questions) {
        const [sort, label] = q.missing.split(' ')
        if (sort === 'Takt') expect(score.bars.map((b) => b.n)).not.toContain(label)
        else expect(score.rehearsalMarks.map((m) => m.label)).not.toContain(label)
        expect(q.text).toContain(q.missing)
        expect(new Set(q.replies.map((r) => r.de)).size).toBe(4)
        expect(q.replies.filter((r) => !r.why)).toEqual([q.answer])
        const n = score.bars.find((b) => b.id === q.barId)!.n
        if (q.kind === 'reconcile') expect(q.answer.de).toBe(`Entschuldigung, ich habe eine andere Ausgabe. Bei mir ist das Takt ${n}.`)
        // Asking is only right when nothing says where it is.
        else expect(q.text).not.toMatch(/„|nach|vor/)
        // An edition has either letters or figures, not both.
        expect(/Ziffer/.test(q.text) && /Buchstabe/.test(q.text)).toBe(false)
      }
    }
  })

  it('has no questions for an excerpt with too few bars to choose from', () => {
    expect(pickEditionQuestions({ ...map, bars: map.bars.slice(0, 2) })).toEqual([])
  })
})

describe('renderWhichEditionDrill', () => {
  const excerpt = { svg: file('abendlied', 'excerpt.svg'), map }
  const score = { id: 'score.abendlied', title: 'Abendlied' } as ScoreExcerpt
  const settle = () => new Promise((r) => setTimeout(r, 0))
  const press = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === text)!.click()
  let questions: EditionQuestion[]
  beforeEach(() => {
    document.body.replaceChildren()
    const all = pickEditionQuestions(map, 6, seeded(3))
    questions = [all.find((q) => q.kind === 'ask')!, all.find((q) => q.kind === 'reconcile')!]
  })

  it('moves on after a right reply, explains a wrong one, and saves both', async () => {
    const attempts: NewAttempt[] = []
    const said: string[] = []
    let time = 0
    let completed = 0
    renderWhichEditionDrill(document.body, {
      score,
      excerpt,
      questions,
      say: (text) => void said.push(text),
      repo: { addAttempt: async (a) => (attempts.push(a), { ...a, id: 'a', updatedAt: 1 }) },
      now: () => time,
      clock: () => 9,
      onComplete: () => completed++,
    })
    await settle()
    expect(document.querySelectorAll('.multiple-choice-option')).toHaveLength(4)
    time = 2000
    press(questions[0].answer.de)
    await settle()
    expect(document.querySelector('p.visually-hidden[role="status"]')!.textContent).toBe(`Correct: ${questions[0].answer.de}`)
    expect(said).toEqual(questions.map((q) => q.text))

    const wrong = questions[1].replies.find((r) => r.why)!
    time = 6000
    press(wrong.de)
    expect(document.querySelector('.edition-drill-reason')!.textContent).toBe(wrong.why)
    expect(document.querySelector('.place-drill-said')!.textContent).toContain(questions[1].text)
    expect(document.querySelector('.place-drill-answer')).not.toBeNull()
    expect(completed).toBe(0)
    press('Continue')
    expect(completed).toBe(1)
    expect(document.querySelector('.place-drill-done')!.textContent).toBe('1 of 2 right · 3.0 s average')
    expect(attempts).toEqual([
      { itemId: `score.abendlied#${questions[0].barId}`, exerciseType: 'which-edition:ask', correct: true, answer: questions[0].answer.de, responseMs: 2000, at: 9 },
      { itemId: `score.abendlied#${questions[1].barId}`, exerciseType: 'which-edition:reconcile', correct: false, answer: wrong.de, responseMs: 4000, at: 9 },
    ])
  })
})
