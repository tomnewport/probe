// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import type { VocabItem } from '../content/schema'
import { gradeTypedAnswer } from './grading'
import {
  buildCards,
  buildIntroCards,
  buildLessonCards,
  FlashcardQueue,
  germanForm,
  INTRO_OPTIONS,
  renderFlashcardLesson,
  seenItemIds,
  type FlashcardAnswer,
} from './flashcards'

const pfoertner: VocabItem = {
  id: 'vocab.pfoertner',
  de: 'Pförtner',
  en: ['stage door keeper', 'porter'],
  partOfSpeech: 'noun',
  article: 'der',
}
const proben: VocabItem = { id: 'vocab.proben', de: 'proben', en: ['to rehearse'], partOfSpeech: 'verb' }
const laut: VocabItem = { id: 'vocab.laut', de: 'laut', en: ['loud'], partOfSpeech: 'adjective' }
const leise: VocabItem = { id: 'vocab.leise', de: 'leise', en: ['quiet', 'soft'], partOfSpeech: 'adjective' }
const singen: VocabItem = { id: 'vocab.singen', de: 'singen', en: ['to sing'], partOfSpeech: 'verb' }
const wait: VocabItem = {
  id: 'phrase.wait',
  de: 'Warten Sie bitte',
  en: ['Please wait', 'Wait here'],
  partOfSpeech: 'phrase',
  alternatives: { en: ['Hold on please'], de: ['Bitte warten Sie'] },
}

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
    expect(card).toMatchObject({ prompt: 'der Pförtner', accepted: ['the stage door keeper', 'the porter'], promptLang: 'de', answerLang: 'en' })
    expect(buildCards([proben])[0].accepted).toEqual(['to rehearse'])
  })

  it('requires the matching article in DE→EN answers for nouns (#168)', () => {
    const schluessel: VocabItem = { id: 'vocab.schluessel', de: 'Schlüssel', en: ['key'], partOfSpeech: 'noun', article: 'der', plural: 'Schlüssel' }
    const [card] = buildCards([schluessel])
    expect(card.prompt).toBe('der Schlüssel')
    expect(card.accepted[0]).toBe('the key')
    expect(gradeTypedAnswer('the key', card.accepted)).toBe('correct')
    expect(gradeTypedAnswer('  The KEY ', card.accepted)).toBe('correct')
    expect(gradeTypedAnswer('key', card.accepted)).toBe('wrong')
    expect(gradeTypedAnswer('a key', card.accepted)).toBe('wrong')
    // die and das nouns, and an English meaning that already has its article.
    for (const article of ['die', 'das'] as const) {
      const noun: VocabItem = { ...schluessel, id: `vocab.${article}`, article }
      expect(gradeTypedAnswer('the key', buildCards([noun])[0].accepted)).toBe('correct')
      expect(gradeTypedAnswer('key', buildCards([noun])[0].accepted)).toBe('wrong')
    }
    const front: VocabItem = { ...schluessel, id: 'vocab.rampe', de: 'Rampe', article: 'die', en: ['The front edge', 'downstage edge'] }
    expect(buildCards([front])[0].accepted).toEqual(['The front edge', 'the downstage edge'])
    // EN→DE still requires the German article.
    const enDe = buildCards([schluessel])[1]
    expect(gradeTypedAnswer('der schluessel', enDe.accepted)).toBe('correct')
    expect(gradeTypedAnswer('Schlüssel', enDe.accepted)).toBe('wrong')
    expect(gradeTypedAnswer('die Schlüssel', enDe.accepted)).toBe('wrong')
  })

  it('requires the article for nouns in EN→DE', () => {
    const card = buildCards([pfoertner])[1]
    expect(card).toMatchObject({ prompt: 'the stage door keeper', accepted: ['der Pförtner'], promptLang: 'en', answerLang: 'de' })
    expect(buildCards([proben])[1].accepted).toEqual(['proben'])
  })

  it('germanForm adds the article only to nouns', () => {
    expect(germanForm(pfoertner)).toBe('der Pförtner')
    expect(germanForm(laut)).toBe('laut')
  })

  it('adds phrase alternatives to the same two cards while retaining primary prompts and answers', () => {
    expect(buildCards([wait])).toMatchObject([
      { id: 'phrase.wait:de-en', prompt: 'Warten Sie bitte', accepted: ['Please wait', 'Wait here', 'Hold on please'] },
      { id: 'phrase.wait:en-de', prompt: 'Please wait', accepted: ['Warten Sie bitte', 'Bitte warten Sie'] },
    ])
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

  // These tests cover the typed cards, so every item counts as already seen (no
  // first-exposure cards); first exposure is tested below.
  const render = (items: VocabItem[]) =>
    renderFlashcardLesson(container, {
      items,
      isSeen: () => true,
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
  const feedback = () => container.querySelector('.typed-answer-feedback')
  const continueButton = () => container.querySelector<HTMLButtonElement>('.flashcards-continue')

  it('asks DE→EN then EN→DE, keeping a correct answer on screen until Continue', () => {
    render([pfoertner])
    expect(prompt()).toBe('der Pförtner')
    expect(input().lang).toBe('en')
    // Counted in words: the word is done only once both its cards are.
    expect(container.querySelector('.flashcards-progress')?.textContent).toBe('0 of 1 word')
    type('the porter')
    expect(prompt()).toBe('der Pförtner')
    expect(input().readOnly).toBe(true)
    expect(input().value).toBe('the porter')
    expect(document.activeElement).toBe(input())
    continueButton()!.click()
    expect(prompt()).toBe('the stage door keeper')
    expect(input().lang).toBe('de')
    expect(container.querySelector('.flashcards-progress')?.textContent).toBe('0 of 1 word')
    expect(document.activeElement).toBe(input())
    type('der Pförtner')
    continueButton()!.click()
    expect(container.querySelector('.flashcards-progress')?.textContent).toBe('1 of 1 word')
  })

  it('accepts reviewed phrase alternatives while typing in both directions', () => {
    render([wait])
    expect(prompt()).toBe(wait.de)
    type('Hold on please')
    continueButton()!.click()
    expect(prompt()).toBe(wait.en[0])
    type('Bitte warten Sie')
    continueButton()!.click()
    expect(completed).toBe(1)
    expect(answers.map((answer) => answer.result)).toMatchObject([
      { outcome: 'correct', input: 'Hold on please' },
      { outcome: 'correct', input: 'Bitte warten Sie' },
    ])
  })

  it('reveals each primary translation after a missed phrase with alternatives', () => {
    render([wait])
    ;(container.querySelector('.typed-answer > button') as HTMLButtonElement).click()
    expect(container.querySelector('.typed-answer-feedback')?.textContent).toBe('Answer: Please wait')
    continueButton()!.click()
    ;(container.querySelector('.typed-answer > button') as HTMLButtonElement).click()
    expect(container.querySelector('.typed-answer-feedback')?.textContent).toBe('Answer: Warten Sie bitte')
  })

  it('describes the input with the prompt being asked', () => {
    render([pfoertner])
    const promptEl = container.querySelector('.flashcards-prompt') as HTMLElement
    expect(promptEl.id).not.toBe('')
    expect(input().getAttribute('aria-describedby')).toBe(promptEl.id)
    type('the porter')
    continueButton()!.click()
    const next = container.querySelector('.flashcards-prompt') as HTMLElement
    expect(next.id).not.toBe(promptEl.id)
    expect(input().getAttribute('aria-describedby')).toBe(next.id)
  })

  it('announces a correct answer and shows the model spelling when it differs', () => {
    render([pfoertner])
    type('the porter')
    expect(feedback()?.textContent).toBe('Correct')
    continueButton()!.click()
    type('der Pfoertner')
    expect(feedback()?.textContent).toBe('Correct: der Pförtner')
    expect(feedback()?.querySelector('strong')?.lang).toBe('de')
  })

  it('does not accept a noun without its article in EN→DE', () => {
    render([pfoertner])
    type('the porter')
    continueButton()!.click()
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
    expect(container.querySelector('.typed-answer-feedback')?.textContent).toBe('Not quite. Answer: the stage door keeper')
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
      isSeen: () => true,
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
    continueButton()!.click()
    expect(prompt()).toBe('proben')
    expect(answers.map((a) => [a.card.id, a.result.outcome])).toEqual([
      ['vocab.proben:de-en', 'almost'],
      ['vocab.proben:en-de', 'correct'],
    ])
  })

  it("requeues a card after I don't know", () => {
    render([pfoertner])
    ;(container.querySelector('.typed-answer > button') as HTMLButtonElement).click()
    expect(answers[0].result.outcome).toBe('revealed')
    continueButton()!.click()
    expect(prompt()).toBe('the stage door keeper')
    type('der Pförtner')
    continueButton()!.click()
    expect(prompt()).toBe('der Pförtner')
  })

  it('ends the lesson only once every card is answered correctly', () => {
    const lesson = render([proben])
    type('nope')
    enter()
    continueButton()!.click()
    type('proben')
    expect(completed).toBe(0)
    continueButton()!.click()
    type('to rehearse')
    expect(completed).toBe(0)
    continueButton()!.click()
    expect(completed).toBe(1)
    expect(lesson.root.dataset.complete).toBe('true')
    expect(container.querySelector('.flashcards-done')?.textContent).toContain('Lesson complete')
    expect(container.querySelector('input')).toBeNull()
    expect(document.activeElement).toBe(container.querySelector('.flashcards-done'))
    expect(answers.map((a) => [a.card.id, a.result.outcome])).toEqual([
      ['vocab.proben:de-en', 'wrong'],
      ['vocab.proben:en-de', 'correct'],
      ['vocab.proben:de-en', 'correct'],
    ])
  })

  it('grades with the shared rules by default: almost is requeued like a miss', () => {
    render([pfoertner])
    type('the stage door keeper')
    continueButton()!.click()
    type('der Pfortner')
    enter()
    expect(answers[1].result.outcome).toBe('almost')
    expect(container.querySelector('.typed-answer-feedback')?.textContent).toBe('Almost. Answer: der Pförtner')
    continueButton()!.click()
    type('DER PFOERTNER')
    expect(answers.map((a) => [a.card.id, a.result.outcome])).toEqual([
      ['vocab.pfoertner:de-en', 'correct'],
      ['vocab.pfoertner:en-de', 'almost'],
      ['vocab.pfoertner:en-de', 'correct'],
    ])
  })

  it('uses a custom matcher', () => {
    renderFlashcardLesson(container, {
      items: [proben],
      isSeen: () => true,
      matcher: (input, accepted) => (accepted.some((a) => a.toLowerCase() === input.trim().toLowerCase()) ? 'correct' : 'wrong'),
    })
    type('TO REHEARSE')
    continueButton()!.click()
    expect(prompt()).toBe('to rehearse')
  })
})

describe('first exposure cards', () => {
  it('makes one multiple-choice card per item with the German, audio id and the meaning among the options', () => {
    const [card] = buildIntroCards([{ ...pfoertner, audioId: 'audio.vocab.pfoertner' }, proben])
    expect(card).toMatchObject({
      kind: 'intro',
      id: 'vocab.pfoertner:intro',
      itemId: 'vocab.pfoertner',
      prompt: 'der Pförtner',
      audioId: 'audio.vocab.pfoertner',
      answer: 'stage door keeper',
    })
    expect([...card.options].sort()).toEqual(['stage door keeper', 'to rehearse'])
  })

  it('takes wrong options from the lesson first, then the distractor pool, up to the limit', () => {
    const [card] = buildIntroCards([proben], {
      lessonItems: [proben, laut, leise],
      distractors: [pfoertner, singen, laut],
      random: () => 0,
    })
    expect(card.options).toHaveLength(INTRO_OPTIONS)
    expect(card.options).toContain('to rehearse')
    expect(card.options).toContain('loud')
    expect(card.options).toContain('quiet')
    expect(new Set(card.options).size).toBe(INTRO_OPTIONS)
  })

  it("never offers one of the item's own meanings as a wrong option", () => {
    const quiet: VocabItem = { id: 'vocab.ruhig', de: 'ruhig', en: ['quiet'], partOfSpeech: 'adjective' }
    const [card] = buildIntroCards([leise, quiet, laut])
    expect(card.options.filter((o) => o === 'quiet')).toEqual(['quiet'])
    expect(card.options).toContain('loud')
  })

  it('excludes items sharing any accepted answer, including alternatives in either language', () => {
    const english: VocabItem = { id: 'phrase.stay', de: 'Bleiben Sie hier', en: ['Stay there', 'Wait here'], partOfSpeech: 'phrase' }
    const alias: VocabItem = { id: 'phrase.moment', de: 'Einen Moment bitte', en: ['One moment'], partOfSpeech: 'phrase', alternatives: { en: ['hold  ON please'] } }
    const german: VocabItem = { id: 'phrase.stop', de: 'Bitte warten Sie', en: ['Stop a moment'], partOfSpeech: 'phrase' }
    const [card] = buildIntroCards([wait], {
      lessonItems: [wait, english, laut],
      distractors: [alias, german, proben, singen],
    })
    expect([...card.options].sort()).toEqual(['Please wait', 'loud', 'to rehearse', 'to sing'])
  })

  it('deduplicates wrong meanings using grading normalization across both sources', () => {
    const duplicate = { ...laut, id: 'vocab.loud', de: 'lauter', en: [' LOUD '] }
    const [card] = buildIntroCards([wait], { lessonItems: [laut], distractors: [duplicate, proben, singen] })
    expect([...card.options].sort()).toEqual(['Please wait', 'loud', 'to rehearse', 'to sing'])
  })

  it('orders the options with the random source', () => {
    const a = buildIntroCards([pfoertner, proben, laut], { random: () => 0 })[0].options
    const b = buildIntroCards([pfoertner, proben, laut], { random: () => 0.99 })[0].options
    expect([...a].sort()).toEqual([...b].sort())
    expect(a).not.toEqual(b)
  })

  it('puts a first-exposure card for unseen items only before the typed cards', () => {
    const cards = buildLessonCards([pfoertner, proben], (id) => id === 'vocab.pfoertner')
    expect(cards.map((c) => c.id)).toEqual([
      'vocab.proben:intro',
      'vocab.pfoertner:de-en',
      'vocab.proben:de-en',
      'vocab.pfoertner:en-de',
      'vocab.proben:en-de',
    ])
  })

  it('counts an item as seen once it has any recorded attempt', () => {
    expect(seenItemIds([{ itemId: 'vocab.proben' }, { itemId: 'vocab.proben' }])).toEqual(new Set(['vocab.proben']))
  })

  it('asks a first-exposure card once, even when it is answered wrongly', () => {
    const q = new FlashcardQueue(buildLessonCards([proben], () => false))
    expect(q.current?.id).toBe('vocab.proben:intro')
    q.answer(false)
    expect(q.done).toBe(1)
    const rest: string[] = []
    while (!q.complete) {
      rest.push(q.current!.id)
      q.answer(true)
    }
    expect(rest).toEqual(['vocab.proben:de-en', 'vocab.proben:en-de'])
  })
})

describe('renderFlashcardLesson first exposure', () => {
  let container: HTMLElement
  let answers: FlashcardAnswer[]
  let played: { audioId?: string; text: string }[]
  beforeEach(() => {
    document.body.innerHTML = '<div id="c"></div>'
    container = document.getElementById('c') as HTMLElement
    answers = []
    played = []
  })

  const render = (items: VocabItem[], isSeen?: (id: string) => boolean) =>
    renderFlashcardLesson(container, {
      items,
      isSeen,
      random: () => 0,
      playAudio: (word) => {
        played.push(word)
      },
      onAnswer: (a) => answers.push(a),
      now: () => 0,
    })

  const prompt = () => container.querySelector('.flashcards-prompt')?.textContent
  const options = () => [...container.querySelectorAll<HTMLButtonElement>('.multiple-choice-option')]
  const option = (text: string) => options().find((b) => b.textContent === text)!
  const input = () => container.querySelector('input')
  const continueButton = () => container.querySelector<HTMLButtonElement>('.flashcards-continue')!
  const type = (text: string) => {
    const field = input()!
    field.value = text
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }

  it('introduces an unseen item as multiple choice with audio, without a typed field', () => {
    const p = { ...pfoertner, audioId: 'audio.vocab.pfoertner' }
    render([p, proben])
    expect(container.querySelector('.flashcards-direction')?.textContent).toBe('New word')
    expect(prompt()).toBe('der Pförtner')
    expect(container.querySelector('.flashcards-prompt')?.getAttribute('lang')).toBe('de')
    expect(input()).toBeNull()
    expect(options().map((b) => b.textContent).sort()).toEqual(['stage door keeper', 'to rehearse'])
    expect(container.querySelector('.multiple-choice legend')?.textContent).toBe('Choose the English')
    expect(document.activeElement).toBe(options()[0])
    expect(container.querySelector('.flashcards-progress')?.textContent).toBe('0 of 2 words')
    // Played on show, and again on Listen.
    expect(played).toEqual([{ audioId: 'audio.vocab.pfoertner', text: 'der Pförtner' }])
    ;(container.querySelector('.flashcards-listen') as HTMLButtonElement).click()
    expect(played).toHaveLength(2)
  })

  it('introduces only the primary phrase meaning and plays only its primary German', () => {
    render([{ ...wait, audioId: 'audio.wait' }])
    expect(prompt()).toBe(wait.de)
    expect(options().map((button) => button.textContent)).toEqual([wait.en[0]])
    expect(played).toEqual([{ audioId: 'audio.wait', text: wait.de }])
  })

  it('keeps the right choice visible until Continue and then asks the item typed', () => {
    render([proben])
    option('to rehearse').click()
    expect(answers[0]).toMatchObject({
      card: { id: 'vocab.proben:intro' },
      result: { outcome: 'correct', input: 'to rehearse', answer: 'to rehearse' },
    })
    expect(container.querySelector('.multiple-choice-feedback')?.textContent).toBe('Correct')
    expect(option('to rehearse').dataset.answer).toBe('true')
    expect(input()).toBeNull()
    continueButton().click()
    expect(prompt()).toBe('proben')
    expect(input()).not.toBeNull()
    expect(options()).toHaveLength(0)
  })

  it('shows the answer after a wrong choice, and does not ask the item as multiple choice again', () => {
    render([proben, laut])
    option('loud').click()
    expect(answers[0].result).toMatchObject({ outcome: 'wrong', input: 'loud', answer: 'to rehearse' })
    expect(container.querySelector('.multiple-choice-feedback')?.textContent).toBe('Not quite. Answer: to rehearse')
    expect(option('to rehearse').dataset.answer).toBe('true')
    const cont = container.querySelector<HTMLButtonElement>('.flashcards-continue')!
    expect(document.activeElement).toBe(cont)
    // Further clicks on the options are ignored.
    option('to rehearse').click()
    expect(answers).toHaveLength(1)
    cont.click()
    expect(prompt()).toBe('laut')
    option('loud').click()
    continueButton().click()
    // Every remaining card is typed, and the lesson finishes without another choice.
    const seen: string[] = []
    while (input()) {
      const card = answers.length
      seen.push(prompt()!)
      const current = buildCards([proben, laut]).find((c) => c.prompt === prompt())!
      type(current.accepted[0])
      expect(answers).toHaveLength(card + 1)
      expect(options()).toHaveLength(0)
      continueButton().click()
    }
    expect(seen).toEqual(['proben', 'laut', 'to rehearse', 'loud'])
    expect(answers.filter((a) => a.card.kind === 'intro')).toHaveLength(2)
    expect(container.querySelector('.flashcards-done')).not.toBeNull()
  })

  it('continues with Enter after a wrong choice, ignoring auto-repeat', () => {
    render([proben, laut])
    option('loud').click()
    const cont = container.querySelector<HTMLButtonElement>('.flashcards-continue')!
    const enter = (repeat: boolean) =>
      cont.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true, cancelable: true }))
    enter(true)
    expect(prompt()).toBe('proben')
    enter(false)
    expect(prompt()).toBe('laut')
  })

  it('lets Enter on Listen again or an option act on that button after a wrong choice', () => {
    render([proben, laut])
    option('loud').click()
    const keydown = (target: HTMLElement) => {
      const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
      target.dispatchEvent(e)
      return e
    }
    const listen = container.querySelector<HTMLButtonElement>('.flashcards-listen')!
    listen.focus()
    // Not cancelled, so the browser clicks the button as usual.
    expect(keydown(listen).defaultPrevented).toBe(false)
    expect(prompt()).toBe('proben')
    listen.click()
    expect(played).toHaveLength(2)
    expect(prompt()).toBe('proben')
    expect(keydown(option('to rehearse')).defaultPrevented).toBe(false)
    option('to rehearse').click()
    expect(prompt()).toBe('proben')
    expect(answers).toHaveLength(1)
    // Enter on Continue still moves on.
    expect(keydown(container.querySelector<HTMLButtonElement>('.flashcards-continue')!).defaultPrevented).toBe(true)
    expect(prompt()).toBe('laut')
  })

  it('skips first exposure for items already seen', () => {
    const seen = seenItemIds([{ itemId: 'vocab.pfoertner' }])
    render([pfoertner, proben], (id) => seen.has(id))
    expect(prompt()).toBe('proben')
    expect(options()).toHaveLength(2)
    option('to rehearse').click()
    continueButton().click()
    expect(prompt()).toBe('der Pförtner')
    expect(input()).not.toBeNull()
    expect(played.map((w) => w.text)).toEqual(['proben'])
  })
})
