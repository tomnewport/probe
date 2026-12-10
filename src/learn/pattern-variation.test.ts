// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import type { GrammarPattern } from '../content/schema'
import { buildVariationCards, renderPatternLesson, type VariationAnswer } from './pattern-variation'

const variations = [
  { id: 'warten', prompt: 'Ask someone to wait.', answers: ['Warten Sie bitte!', 'Bitte warten Sie!'] },
  { id: 'atmen', prompt: 'Ask someone to breathe.', answers: ['Atmen Sie bitte!'] },
  { id: 'hoeren', prompt: 'Ask someone to listen.', answers: ['Hören Sie bitte!'] },
  { id: 'beginnen', prompt: 'Ask someone to begin.', answers: ['Beginnen Sie bitte!'] },
  { id: 'wiederholen', prompt: 'Ask someone to repeat it.', answers: ['Wiederholen Sie bitte!'] },
  { id: 'singen', prompt: 'Ask someone to sing.', answers: ['Singen Sie bitte!'] },
]

const pattern: GrammarPattern = {
  id: 'grammar.sie-imperativ',
  title: 'Sie-imperative',
  explanation: 'Verb first, then Sie.',
  examples: [
    { de: 'Kommen Sie bitte!', en: 'Please come!' },
    { de: 'Gehen Sie bitte!', en: 'Please go!' },
  ],
  variations,
}

describe('buildVariationCards', () => {
  it('makes one card per variation in authored order, accepting every listed answer', () => {
    const cards = buildVariationCards(pattern)
    expect(cards.map((c) => c.id)).toEqual(
      ['warten', 'atmen', 'hoeren', 'beginnen', 'wiederholen', 'singen'].map((v) => `grammar.sie-imperativ:${v}`),
    )
    expect(cards[0]).toEqual({
      kind: 'variation',
      id: 'grammar.sie-imperativ:warten',
      itemId: 'grammar.sie-imperativ',
      prompt: 'Ask someone to wait.',
      accepted: ['Warten Sie bitte!', 'Bitte warten Sie!'],
    })
  })

  it('keeps each card id when variations are inserted, removed or reordered', () => {
    const idFor = (p: GrammarPattern, prompt: string) => buildVariationCards(p).find((c) => c.prompt === prompt)!.id
    const edited: GrammarPattern = {
      ...pattern,
      variations: [
        { id: 'gehen', prompt: 'Ask someone to go.', answers: ['Gehen Sie bitte!'] },
        ...[...variations.slice(1)].reverse(),
      ],
    }
    for (const v of variations.slice(1)) expect(idFor(edited, v.prompt)).toBe(idFor(pattern, v.prompt))
    expect(idFor(edited, 'Ask someone to go.')).toBe('grammar.sie-imperativ:gehen')
    expect(new Set(buildVariationCards(edited).map((c) => c.id)).size).toBe(6)
  })
})

describe('renderPatternLesson', () => {
  let container: HTMLElement
  let answers: VariationAnswer[]
  let completed: number
  beforeEach(() => {
    document.body.innerHTML = '<div id="c"></div>'
    container = document.getElementById('c') as HTMLElement
    answers = []
    completed = 0
  })

  const render = (p: GrammarPattern = pattern) =>
    renderPatternLesson(container, {
      pattern: p,
      onAnswer: (a) => answers.push(a),
      onComplete: () => completed++,
      now: () => 0,
    })

  const start = () => container.querySelector<HTMLButtonElement>('.pattern-start')!.click()
  const input = () => container.querySelector('input') as HTMLInputElement
  const prompt = () => container.querySelector('.flashcards-prompt')?.textContent
  const type = (text: string) => {
    for (const ch of text) {
      const field = input()
      if (!field) break // A final punctuation mark can follow the last accepted answer.
      field.value += ch
      field.dispatchEvent(new Event('input', { bubbles: true }))
    }
  }
  const enter = (repeat = false) =>
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true, cancelable: true }))
  const continueButton = () => container.querySelector<HTMLButtonElement>('.flashcards-continue')
  const answerCurrent = () => type(variations.find((v) => v.prompt === prompt())!.answers[0])

  it('shows the examples first, then the variation prompts after Start', () => {
    const { root } = render()
    expect(root.dataset.phase).toBe('examples')
    expect(container.querySelector('.pattern-title')?.textContent).toBe('Sie-imperative')
    expect(container.textContent).toContain('Verb first, then Sie.')
    const de = [...container.querySelectorAll<HTMLElement>('.pattern-example-de')]
    expect(de.map((e) => e.textContent)).toEqual(['Kommen Sie bitte!', 'Gehen Sie bitte!'])
    expect(de[0].lang).toBe('de')
    expect([...container.querySelectorAll('.pattern-example-en')].map((e) => e.textContent)).toEqual([
      'Please come!',
      'Please go!',
    ])
    expect(container.querySelector('input')).toBeNull()
    expect(document.activeElement).toBe(container.querySelector('.pattern-start'))

    start()
    expect(root.dataset.phase).toBe('variations')
    expect(container.querySelector('.pattern-examples')).toBeNull()
    expect(prompt()).toBe('Ask someone to wait.')
    expect(input().lang).toBe('de')
    expect(document.activeElement).toBe(input())
    expect(container.querySelector('.flashcards-progress')?.textContent).toBe('0 of 6 variations')
  })

  it('accepts any listed model answer', () => {
    render()
    start()
    type('Bitte warten Sie!')
    expect(answers).toHaveLength(1)
    expect(answers[0].card.id).toBe('grammar.sie-imperativ:warten')
    expect(answers[0].result).toMatchObject({ outcome: 'correct', answer: 'Bitte warten Sie!' })
    expect(prompt()).toBe('Ask someone to breathe.')
  })

  it('recycles a missed variation until it is answered correctly, then completes', () => {
    const { queue, root } = render()
    start()
    type('Warten bitte')
    enter()
    expect(answers[0].result.outcome).toBe('wrong')
    // The answer stays up until Continue; a held Enter doesn't skip it.
    expect(container.querySelector('.typed-answer-feedback')?.textContent).toContain('Warten Sie bitte!')
    enter(true)
    expect(prompt()).toBe('Ask someone to wait.')
    enter()
    expect(prompt()).toBe('Ask someone to breathe.')

    const asked: string[] = []
    while (!queue.complete) {
      asked.push(prompt()!)
      if (prompt() === 'Ask someone to wait.' && asked.filter((p) => p === prompt()).length === 1) {
        // Miss it a second time with "I don't know".
        container.querySelector<HTMLButtonElement>('.typed-answer > button')!.click()
        continueButton()!.click()
        continue
      }
      answerCurrent()
    }
    // Missed at the start, asked 3 prompts later, missed again, asked 3 prompts later again.
    expect(asked).toEqual([
      'Ask someone to breathe.',
      'Ask someone to listen.',
      'Ask someone to begin.',
      'Ask someone to wait.',
      'Ask someone to repeat it.',
      'Ask someone to sing.',
      'Ask someone to wait.',
    ])
    expect(completed).toBe(1)
    expect(root.dataset.complete).toBe('true')
    expect(container.querySelector('.flashcards-progress')?.textContent).toBe('6 of 6 variations')
    expect(answers.filter((a) => a.result.outcome === 'correct')).toHaveLength(6)
  })

  it("doesn't let final punctuation typed after an accepted answer spill into the next field", () => {
    // Answers are listed with and without final punctuation, as in the grammar track, so an
    // answer is accepted before its `!` is typed.
    const withBare = variations.map((v) => ({ ...v, answers: [...v.answers, ...v.answers.map((a) => a.replace(/!$/, ''))] }))
    render({ ...pattern, variations: withBare })
    start()
    type('Warten Sie bitte!')
    expect(answers[0].result).toMatchObject({ outcome: 'correct', input: 'Warten Sie bitte' })
    expect(prompt()).toBe('Ask someone to breathe.')
    expect(input().value).toBe('')
    type('Atmen Sie bitte!')
    expect(answers[1].result).toMatchObject({ outcome: 'correct', input: 'Atmen Sie bitte' })
    expect(prompt()).toBe('Ask someone to listen.')
  })

  it('uses the matcher it is given', () => {
    renderPatternLesson(container, {
      pattern,
      matcher: (i, accepted) => (accepted.some((a) => a.toLowerCase() === i.trim().toLowerCase()) ? 'correct' : 'wrong'),
      onAnswer: (a) => answers.push(a),
    })
    start()
    type('warten sie bitte!')
    expect(answers[0].result.outcome).toBe('correct')
  })

  it('refuses a pattern outside 2–4 examples or 6–10 variations', () => {
    expect(() => render({ ...pattern, examples: pattern.examples.slice(0, 1) })).toThrow(/2–4 examples/)
    expect(() => render({ ...pattern, variations: variations.slice(0, 5) })).toThrow(/6–10 variations/)
    expect(() => render({ ...pattern, variations: [...variations, ...variations] })).toThrow(/6–10 variations/)
  })

  it('refuses a pattern with two variations sharing an id', () => {
    const dup = [...variations.slice(0, 5), { ...variations[5], id: 'warten' }]
    expect(() => render({ ...pattern, variations: dup })).toThrow(/distinct id/)
    expect(container.querySelector('.pattern-lesson')).toBeNull()
  })
})
