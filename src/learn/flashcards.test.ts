// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import type { VocabItem } from '../content/schema'
import { buildCards, FlashcardQueue, germanForm, renderFlashcardLesson, type FlashcardAnswer } from './flashcards'

const pfoertner: VocabItem = {
  id: 'vocab.pfoertner',
  de: 'Pförtner',
  en: ['stage door keeper', 'porter'],
  partOfSpeech: 'noun',
  article: 'der',
}
const proben: VocabItem = { id: 'vocab.proben', de: 'proben', en: ['to rehearse'], partOfSpeech: 'verb' }
const laut: VocabItem = { id: 'vocab.laut', de: 'laut', en: ['loud'], partOfSpeech: 'adjective' }

describe('buildCards', () => {
  it('makes a DE→EN and an EN→DE card for every item, recognition first', () => {
    const cards = buildCards([pfoertner, proben])
    expect(cards.map((c) => c.id)).toEqual([
      'vocab.pfoertner:de-en',
      'vocab.proben:de-en',
      'vocab.pfoertner:en-de',
      'vocab.proben:en-de',
    ])
  })

  it('accepts any English meaning for DE→EN and shows the noun with its article', () => {
    const [card] = buildCards([pfoertner])
    expect(card).toMatchObject({ prompt: 'der Pförtner', accepted: ['stage door keeper', 'porter'], promptLang: 'de', answerLang: 'en' })
  })

  it('requires the article for nouns in EN→DE', () => {
    const card = buildCards([pfoertner])[1]
    expect(card).toMatchObject({ prompt: 'stage door keeper', accepted: ['der Pförtner'], promptLang: 'en', answerLang: 'de' })
    expect(buildCards([proben])[1].accepted).toEqual(['proben'])
  })

  it('germanForm adds the article only to nouns', () => {
    expect(germanForm(pfoertner)).toBe('der Pförtner')
    expect(germanForm(laut)).toBe('laut')
  })
})

describe('FlashcardQueue', () => {
  /** Answers the current card, logging which card it was. */
  const ids = (q: FlashcardQueue) => {
    const seen: string[] = []
    return {
      seen,
      answer: (ok: boolean) => {
        seen.push(q.current!.id)
        q.answer(ok)
      },
    }
  }

  it('removes a card answered correctly', () => {
    const q = new FlashcardQueue(buildCards([pfoertner]))
    q.answer(true)
    expect(q.current?.id).toBe('vocab.pfoertner:en-de')
    expect(q.done).toBe(1)
    q.answer(true)
    expect(q.complete).toBe(true)
    expect(q.current).toBeUndefined()
  })

  it('requeues a missed card a few cards later', () => {
    const q = new FlashcardQueue(buildCards([pfoertner, proben, laut]), 2)
    const log = ids(q)
    log.answer(false) // pfoertner:de-en back after 2 others
    log.answer(true)
    log.answer(true)
    expect(q.current?.id).toBe('vocab.pfoertner:de-en')
    expect(q.done).toBe(2)
    expect(log.seen).toEqual(['vocab.pfoertner:de-en', 'vocab.proben:de-en', 'vocab.laut:de-en'])
  })

  it('puts a missed card at the end when fewer cards remain than the gap', () => {
    const q = new FlashcardQueue(buildCards([pfoertner]))
    q.answer(false)
    expect(q.current?.id).toBe('vocab.pfoertner:en-de')
    q.answer(true)
    expect(q.current?.id).toBe('vocab.pfoertner:de-en')
  })

  it('completes only when every card has been answered correctly', () => {
    const q = new FlashcardQueue(buildCards([pfoertner]))
    for (let i = 0; i < 5; i++) {
      q.answer(false)
      expect(q.complete).toBe(false)
    }
    q.answer(true)
    expect(q.complete).toBe(false)
    q.answer(true)
    expect(q.complete).toBe(true)
    expect(() => q.answer(true)).toThrow()
  })

  it('needs at least one card', () => {
    expect(() => new FlashcardQueue([])).toThrow()
  })
})

describe('renderFlashcardLesson', () => {
  let container: HTMLElement
  let answers: FlashcardAnswer[]
  let completed: number
  beforeEach(() => {
    document.body.innerHTML = '<div id="c"></div>'
    container = document.getElementById('c') as HTMLElement
    answers = []
    completed = 0
  })

  const render = (items: VocabItem[]) =>
    renderFlashcardLesson(container, {
      items,
      onAnswer: (a) => answers.push(a),
      onComplete: () => completed++,
      now: () => 0,
    })

  const input = () => container.querySelector('input') as HTMLInputElement
  const prompt = () => container.querySelector('.flashcards-prompt')?.textContent
  const type = (text: string) => {
    for (const ch of text) {
      input().value += ch
      input().dispatchEvent(new Event('input', { bubbles: true }))
    }
  }
  const enter = (repeat = false) =>
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true, cancelable: true }))
  const status = () => container.querySelector('.flashcards > [role="status"]')
  const continueButton = () => container.querySelector<HTMLButtonElement>('.flashcards-continue')

  it('asks DE→EN then EN→DE, advancing on a correct answer', () => {
    render([pfoertner])
    expect(prompt()).toBe('der Pförtner')
    expect(input().lang).toBe('en')
    expect(container.querySelector('.flashcards-progress')?.textContent).toBe('0 of 2 cards')
    type('porter')
    expect(prompt()).toBe('stage door keeper')
    expect(input().lang).toBe('de')
    expect(container.querySelector('.flashcards-progress')?.textContent).toBe('1 of 2 cards')
    expect(document.activeElement).toBe(input())
  })

  it('describes the input with the prompt being asked', () => {
    render([pfoertner])
    const promptEl = container.querySelector('.flashcards-prompt') as HTMLElement
    expect(promptEl.id).not.toBe('')
    expect(input().getAttribute('aria-describedby')).toBe(promptEl.id)
    type('porter')
    const next = container.querySelector('.flashcards-prompt') as HTMLElement
    expect(input().getAttribute('aria-describedby')).toBe(next.id)
  })

  it('announces each correct answer with different text', () => {
    render([pfoertner])
    type('porter')
    expect(status()?.textContent).toBe('Correct: porter')
    expect(status()?.querySelector('span')?.lang).toBe('en')
    type('der Pförtner')
    expect(status()?.textContent).toBe('Correct: der Pförtner')
    expect(status()?.querySelector('span')?.lang).toBe('de')
  })

  it('does not accept a noun without its article in EN→DE', () => {
    render([pfoertner])
    type('porter')
    type('Pförtner')
    expect(answers).toHaveLength(1)
    enter()
    expect(answers[1].result.outcome).toBe('wrong')
    expect(container.querySelector('.typed-answer-feedback')?.textContent).toContain('der Pförtner')
  })

  it('shows the correct answer after a miss and waits for Continue', () => {
    render([pfoertner, proben])
    type('doorman')
    enter()
    expect(answers[0].result.outcome).toBe('wrong')
    expect(container.querySelector('.typed-answer-feedback')?.textContent).toBe('Not quite. Answer: stage door keeper')
    expect(prompt()).toBe('der Pförtner')
    continueButton()!.click()
    expect(prompt()).toBe('proben')
  })

  it('continues with Enter after a miss, but not on the Enter that committed it', () => {
    render([pfoertner, proben])
    type('doorman')
    enter()
    expect(prompt()).toBe('der Pförtner')
    enter()
    expect(prompt()).toBe('proben')
    expect(answers).toHaveLength(1)
  })

  it('ignores an auto-repeated Enter after a miss', () => {
    render([pfoertner, proben])
    type('doorman')
    enter()
    enter(true)
    expect(prompt()).toBe('der Pförtner')
    expect(continueButton()).not.toBeNull()
    enter()
    expect(prompt()).toBe('proben')
  })

  it('treats an almost answer as a miss and requeues the card', () => {
    renderFlashcardLesson(container, {
      items: [proben],
      matcher: (input, accepted) =>
        accepted.includes(input) ? 'correct' : accepted.some((a) => a.startsWith(input)) ? 'almost' : 'wrong',
      onAnswer: (a) => answers.push(a),
      now: () => 0,
    })
    type('to rehears')
    enter()
    expect(answers[0].result.outcome).toBe('almost')
    expect(container.querySelector('.typed-answer-feedback')?.textContent).toBe('Almost. Answer: to rehearse')
    expect(prompt()).toBe('proben')
    continueButton()!.click()
    expect(prompt()).toBe('to rehearse')
    type('proben')
    expect(prompt()).toBe('proben')
    expect(answers.map((a) => [a.card.id, a.result.outcome])).toEqual([
      ['vocab.proben:de-en', 'almost'],
      ['vocab.proben:en-de', 'correct'],
    ])
  })

  it("requeues a card after I don't know", () => {
    render([pfoertner])
    ;(container.querySelector('.typed-answer button') as HTMLButtonElement).click()
    expect(answers[0].result.outcome).toBe('revealed')
    continueButton()!.click()
    expect(prompt()).toBe('stage door keeper')
    type('der Pförtner')
    expect(prompt()).toBe('der Pförtner')
  })

  it('ends the lesson only once every card is answered correctly', () => {
    const lesson = render([proben])
    type('nope')
    enter()
    continueButton()!.click()
    type('proben')
    expect(completed).toBe(0)
    type('to rehearse')
    expect(completed).toBe(1)
    expect(lesson.root.dataset.complete).toBe('true')
    expect(container.querySelector('.flashcards-done')?.textContent).toContain('Lesson complete')
    expect(container.querySelector('input')).toBeNull()
    expect(document.activeElement).toBe(container.querySelector('.flashcards-done'))
    expect(status()?.textContent).toBe('Correct: to rehearse')
    expect(answers.map((a) => [a.card.id, a.result.outcome])).toEqual([
      ['vocab.proben:de-en', 'wrong'],
      ['vocab.proben:en-de', 'correct'],
      ['vocab.proben:de-en', 'correct'],
    ])
  })

  it('uses a custom matcher', () => {
    renderFlashcardLesson(container, {
      items: [proben],
      matcher: (input, accepted) => (accepted.some((a) => a.toLowerCase() === input.trim().toLowerCase()) ? 'correct' : 'wrong'),
    })
    type('TO REHEARSE')
    expect(prompt()).toBe('to rehearse')
  })
})
