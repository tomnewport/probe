// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ScoreExcerpt } from '../content/schema'
import type { NewAttempt } from '../learner/repository'
import { ScoreMap } from '../score/map'
import { renderMarkItInDrill, type MarkItInOptions } from './mark-it-in'
import { markQuestion, type Mark } from './marks'

const file = (name: string) => readFileSync(resolve(__dirname, `../../content/scores/abendlied/${name}`), 'utf8')
const excerpt = { svg: file('excerpt.svg'), map: ScoreMap.parse(JSON.parse(file('map.json'))) }
const { map } = excerpt
const score = { id: 'score.abendlied', title: 'Abendlied' } as ScoreExcerpt
const word = (text: string) => map.words.findIndex((w) => w.text === text)

const cut: Mark = { tool: 'strich', from: 'm3', to: 'm4' }
const lied: Mark = { tool: 'atem', word: word('Lied') }
const tag: Mark = { tool: 'fermate', word: word('Tag') }
const ask = (...marks: Mark[]) => markQuestion(map, marks.length > 1 ? 'zwei' : 'strich', marks.map((mark) => ({ mark, erase: false })))

const settle = () => new Promise((r) => setTimeout(r, 0))
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('button')]
const press = (name: string) => {
  const b = buttons().find((x) => (x.getAttribute('aria-label') ?? x.textContent) === name)
  if (!b) throw new Error(`No button “${name}” among ${buttons().map((x) => x.getAttribute('aria-label') ?? x.textContent).join(', ')}`)
  b.click()
}
const bar = (n: number) => press(`Bar position ${n + 1} of 9`)
const verdicts = () => [...document.querySelectorAll('.mark-drill-verdicts li')].map((li) => li.textContent)

describe('renderMarkItInDrill', () => {
  let attempts: NewAttempt[]
  let said: string[]
  const start = async (opts: Partial<MarkItInOptions>) => {
    const drill = renderMarkItInDrill(document.body, {
      score,
      excerpt,
      say: (text) => void said.push(text),
      repo: { addAttempt: async (a) => (attempts.push(a), { ...a, id: 'a', updatedAt: 1 }) },
      ...opts,
    })
    await settle()
    return drill
  }
  beforeEach(() => {
    document.body.replaceChildren()
    attempts = []
    said = []
  })

  it('marks a cut and a breath as asked, prompts for the read-back, and saves the attempt', async () => {
    let time = 1000
    const question = ask(cut, lied)
    let completed = 0
    await start({ questions: [question], now: () => time, clock: () => 5, onComplete: () => completed++ })
    expect(said).toEqual([question.text])
    // Heard, so not written out.
    expect(document.body.textContent).not.toContain('Wir machen')

    press('Strich (cut)')
    // Last bar first is the same cut.
    bar(4)
    bar(3)
    press('Atem (breath)')
    press('Lied')
    time = 5000
    press('Check')
    expect(verdicts()).toEqual(['✓ Cut from bar 3 to the end of bar 4', '✓ Breath after “Lied”'])
    expect(attempts).toEqual([
      { itemId: 'score.abendlied#m3', exerciseType: 'mark-it-in:zwei', correct: true, answer: `strich:m3-m4 atem:${word('Lied')}`, responseMs: 4000, at: 5 },
    ])

    // The model is only shown once the learner has had a go.
    expect(document.body.textContent).toContain('read it back')
    expect(document.body.textContent).not.toContain(question.readBack)
    press('Compare')
    expect(document.querySelector('.mark-drill-model')!.textContent).toBe(question.readBack)
    expect(said.at(-1)).toBe(question.readBack)
    expect(completed).toBe(0)
    press('Continue')
    expect(completed).toBe(1)
    expect(document.querySelector('.place-drill-done')!.textContent).toBe('1 of 1 right · 4.0 s average')
  })

  it('shows what was said and each mistake when the marks are wrong', async () => {
    await start({ questions: [ask(cut)] })
    press('Fermate (fermata)')
    press('Tag')
    press('Check')
    expect(verdicts()).toEqual(['✗ Missing: Cut from bar 3 to the end of bar 4', '✗ Not asked for: Fermata on “Tag”'])
    expect(document.querySelector('.place-drill-said')!.textContent).toContain('Wir machen einen Strich')
    expect([...document.querySelectorAll('.mark-drill-mark')].map((g) => g.getAttribute('class'))).toEqual(['mark-drill-mark is-wrong', 'mark-drill-mark is-missing'])
    expect(attempts[0].correct).toBe(false)
    press('Compare')
  })

  it('rubs out one mark and keeps the other; a slip can be rubbed out before Check', async () => {
    const question = markQuestion(map, 'radieren', [{ mark: tag, erase: true }], [tag, lied])
    await start({ questions: [question] })
    expect(document.querySelectorAll('.mark-drill-mark')).toHaveLength(2)
    press('p (piano)')
    bar(2)
    press('radieren (rub out)')
    press('Pencil mark: Piano')
    press('Pencil mark: Fermata on “Tag”')
    press('Check')
    expect(verdicts()).toEqual(['✓ Rubbed out: Fermata on “Tag”'])
    expect(attempts[0].correct).toBe(true)
  })

  it('hit-tests pointer taps against the bars and words of the map', async () => {
    await start({ questions: [ask(lied)] })
    const figure = document.querySelector<HTMLElement>('.place-drill-score')!
    // Shown at half size, 10 px from the left.
    figure.querySelector('svg')!.getBoundingClientRect = () => ({ left: 10, top: 0, width: map.viewBox[2] / 2, height: map.viewBox[3] / 2 }) as DOMRect
    const tap = (x: number, y: number) => figure.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10 + x / 2, clientY: y / 2 }))
    const [x, y] = map.words[word('Lied')].notes[0].box
    tap(x + 10, y + 60)
    expect(document.querySelector('.mark-drill-hint')!.textContent).toBe('Pick a tool first.')
    press('Atem (breath)')
    tap(x + 10, y + 60)
    press('Check')
    expect(verdicts()).toEqual(['✓ Breath after “Lied”'])
  })

  it('writes the instruction out when it can’t be heard, and shows nothing after it is left', async () => {
    await start({ questions: [ask(cut)], say: () => false })
    expect(document.querySelector('.place-drill-said')!.textContent).toContain('Wir machen einen Strich')

    document.body.replaceChildren()
    let stopped = 0
    const drill = renderMarkItInDrill(document.body, { score, excerpt, questions: [ask(cut)], say: () => undefined, stopSaying: () => stopped++ })
    drill.destroy()
    await settle()
    expect(stopped).toBe(1)
    expect(document.querySelector('.mark-drill-tools')).toBeNull()
  })
})
