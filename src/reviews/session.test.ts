// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ContentBundle } from '../content/schema'
import { openLearnerRepository } from '../learner/idb'
import type { LearnerRepository } from '../learner/repository'
import { DAY_MS } from '../learner/scheduler'
import { buildCards } from '../learn/flashcards'
import { deEnAnswers } from '../learn/vocab-answers'
import { pickReviewCards, REVIEW_SESSION_CAP, reviewCard, startReviewSession } from './session'

const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../content/bundle.json'), 'utf8')) as ContentBundle
const NOW = new Date(2026, 11, 2, 9).getTime()
const pattern = bundle.grammar[0]
const node = bundle.conversations[0]
const item = (id: string) => bundle.vocab.find((v) => v.id === id)!
const german = (id: string) => {
  const v = item(id)
  return v.article ? `${v.article} ${v.de}` : v.de
}

const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
}

describe('reviewCard', () => {
  it('asks a vocab card in its scheduled direction', () => {
    expect(reviewCard('vocab.pfoertner:de-en', bundle)).toMatchObject({
      kind: 'typed',
      direction: 'de-en',
      prompt: german('vocab.pfoertner'),
      accepted: item('vocab.pfoertner').en.map((meaning) => `the ${meaning}`),
    })
    expect(reviewCard('vocab.pfoertner:en-de', bundle)).toMatchObject({
      kind: 'typed',
      direction: 'en-de',
      prompt: `the ${item('vocab.pfoertner').en[0]}`,
      accepted: [german('vocab.pfoertner')],
    })
  })

  it('asks a grammar variation and a conversation prompt by their card ids', () => {
    const variation = pattern.variations[1]
    expect(reviewCard(`${pattern.id}:${variation.id}`, bundle)).toMatchObject({
      kind: 'variation',
      prompt: variation.prompt,
      accepted: variation.answers,
    })
    expect(reviewCard(node.id, bundle)).toEqual({ kind: 'conversation', id: node.id, itemId: node.id, node })
  })

  it('has no card for ids the content no longer has', () => {
    expect(reviewCard('vocab.missing:de-en', bundle)).toBeUndefined()
    expect(reviewCard(`${pattern.id}:missing`, bundle)).toBeUndefined()
    expect(reviewCard('vocab.pfoertner:intro', bundle)).toBeUndefined()
  })

  it('uses the same accepted phrase alternatives and canonical prompts as lesson cards', () => {
    const phrase: ContentBundle['vocab'][number] = {
      id: 'phrase.wait',
      de: 'Warten Sie bitte',
      en: ['Please wait', 'Wait here'],
      partOfSpeech: 'phrase',
      alternatives: { en: ['Hold on please'], de: ['Bitte warten Sie'] },
    }
    const content = { ...bundle, vocab: [phrase] }
    for (const card of buildCards([phrase])) expect(reviewCard(card.id, content)).toEqual(card)
    expect(reviewCard(`${phrase.id}:en-de`, content)).toMatchObject({ prompt: 'Please wait', accepted: ['Warten Sie bitte', 'Bitte warten Sie'] })
  })
})

describe('pickReviewCards', () => {
  it('orders the due cards most overdue first, skipping cards with no content', () => {
    const due = [
      { id: 'vocab.probe:en-de', due: NOW - 1000 },
      { id: 'vocab.missing:de-en', due: NOW - 5 * DAY_MS },
      { id: 'vocab.pfoertner:de-en', due: NOW - 2 * DAY_MS },
      { id: `${pattern.id}:${pattern.variations[0].id}`, due: NOW - 1000 },
      { id: node.id, due: NOW - DAY_MS },
    ]
    expect(pickReviewCards(due, bundle).map((c) => c.id)).toEqual([
      'vocab.pfoertner:de-en',
      node.id,
      // Equally overdue: by id.
      `${pattern.id}:${pattern.variations[0].id}`,
      'vocab.probe:en-de',
    ])
  })

  it('caps a session, leaving the least overdue for later', () => {
    const due = bundle.vocab.slice(0, 15).flatMap((v, i) => [
      { id: `${v.id}:de-en`, due: NOW - i * 1000 },
      { id: `${v.id}:en-de`, due: NOW - i * 1000 - 1 },
    ])
    const picked = pickReviewCards(due, bundle)
    expect(REVIEW_SESSION_CAP).toBe(20)
    expect(picked).toHaveLength(20)
    expect(picked[0].id).toBe(`${bundle.vocab[14].id}:en-de`)
    expect(picked.map((c) => c.id)).not.toContain(`${bundle.vocab[0].id}:de-en`)
    expect(pickReviewCards(due, bundle, 3)).toHaveLength(3)
  })
})

describe('startReviewSession', () => {
  let repo: LearnerRepository
  let root: HTMLElement
  let n = 0
  beforeEach(async () => {
    document.body.innerHTML = '<div id="reviews"></div>'
    root = document.getElementById('reviews')!
    repo = await openLearnerRepository({ factory: new IDBFactory(), now: () => NOW, newId: () => `id-${++n}` })
  })

  const input = () => root.querySelector('input') as HTMLInputElement
  const prompt = () => root.querySelector('.flashcards-prompt')?.textContent ?? ''
  const type = (text: string) => {
    const field = input()
    for (const ch of text) {
      if (!field.isConnected) return
      field.value += ch
      field.dispatchEvent(new Event('input', { bubbles: true }))
    }
  }
  const buttonNamed = (name: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === name)!
  /** A card due since `ago` ms, learned once a day before it came due. */
  const schedule = (id: string, ago: number) =>
    repo.putReview({ id, due: NOW - ago, lastReviewedAt: NOW - ago - DAY_MS, reps: 1, lapses: 0, params: { ease: 2.5, intervalDays: 1 } })

  it('asks each due card in its direction, brings a missed one back, and reschedules every answer', async () => {
    await schedule('vocab.pfoertner:en-de', 2 * DAY_MS)
    await schedule('vocab.probe:de-en', DAY_MS)
    await schedule('vocab.garderobe:de-en', -DAY_MS) // not due yet
    const onComplete = vi.fn()
    const session = await startReviewSession({ root, content: bundle, repo, now: () => NOW, onComplete })
    expect(session.cards.map((c) => c.id)).toEqual(['vocab.pfoertner:en-de', 'vocab.probe:de-en'])

    // Most overdue first, English → German.
    expect(root.querySelector('.flashcards-direction')?.textContent).toBe('English → German')
    expect(prompt()).toBe(`the ${item('vocab.pfoertner').en[0]}`)
    buttonNamed("I don't know").click()
    buttonNamed('Continue').click()
    expect(prompt()).toBe(german('vocab.probe'))
    type(deEnAnswers(item('vocab.probe'))[0])
    buttonNamed('Continue').click()
    // The missed card comes back in the same session.
    expect(prompt()).toBe(`the ${item('vocab.pfoertner').en[0]}`)
    type(german('vocab.pfoertner'))
    buttonNamed('Continue').click()
    expect(root.querySelector('.flashcards-done')?.textContent).toBe('Every card answered correctly.')

    await expect(session.finished).resolves.toEqual({ reviewed: 2 })
    expect(onComplete).toHaveBeenCalledWith({ reviewed: 2 })
    const attempts = await repo.listAttempts()
    expect(attempts.map((a) => [a.cardId, a.exerciseType, a.correct])).toEqual([
      ['vocab.pfoertner:en-de', 'flashcard-en-de', false],
      ['vocab.probe:de-en', 'flashcard-de-en', true],
      ['vocab.pfoertner:en-de', 'flashcard-en-de', true],
    ])
    // Rescheduled by recordReview: the second success is 6 days out; the lapse relearns from 1 day.
    expect(await repo.getReview('vocab.probe:de-en')).toMatchObject({ reps: 2, due: NOW + 6 * DAY_MS })
    expect(await repo.getReview('vocab.pfoertner:en-de')).toMatchObject({ reps: 1, lapses: 1, due: NOW + DAY_MS })
    expect(await repo.listDueReviews(NOW)).toEqual([])
  })

  it('asks grammar variations in the typed-answer field and conversation prompts with self-grading', async () => {
    const variation = pattern.variations[0]
    await schedule(`${pattern.id}:${variation.id}`, 2 * DAY_MS)
    await schedule(node.id, DAY_MS)
    const playPrompt = vi.fn(() => Promise.resolve())
    const session = await startReviewSession({ root, content: bundle, repo, now: () => NOW, conversation: { playPrompt } })

    expect(prompt()).toBe(variation.prompt)
    expect(root.querySelector('label')?.textContent).toBe('Type it in German')
    type(variation.answers[0])
    buttonNamed('Continue').click()

    expect(root.querySelector('.conversation-prompt')?.textContent).toBe(node.prompt)
    expect(playPrompt).toHaveBeenCalled()
    const reply = () => {
      root.querySelector<HTMLTextAreaElement>('.conversation-reply textarea')!.value = 'Ich habe Probe.'
      root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
    }
    reply()
    buttonNamed('Missed').click()
    // Graded Missed: asked again, then cleared. Its branches aren't followed.
    expect(root.querySelector('.conversation-prompt')?.textContent).toBe(node.prompt)
    reply()
    buttonNamed('Understood').click()
    await expect(session.finished).resolves.toEqual({ reviewed: 2 })

    const attempts = await repo.listAttempts()
    expect(attempts.map((a) => [a.cardId, a.exerciseType, a.correct, a.answer])).toEqual([
      [`${pattern.id}:${variation.id}`, 'pattern-variation', true, variation.answers[0].replace(/[.!?]$/, '')],
      [node.id, 'conversation', false, 'Ich habe Probe.'],
      [node.id, 'conversation', true, 'Ich habe Probe.'],
    ])
    expect(await repo.listDueReviews(NOW)).toEqual([])
  })

  it('accepts both languages of phrase alternatives in scheduled reviews', async () => {
    const phrase: ContentBundle['vocab'][number] = {
      id: 'phrase.wait',
      de: 'Warten Sie bitte',
      en: ['Please wait'],
      partOfSpeech: 'phrase',
      alternatives: { en: ['Hold on please'], de: ['Bitte warten Sie'] },
    }
    await schedule(`${phrase.id}:de-en`, 2 * DAY_MS)
    await schedule(`${phrase.id}:en-de`, DAY_MS)
    const session = await startReviewSession({ root, content: { ...bundle, vocab: [phrase] }, repo, now: () => NOW })
    expect(prompt()).toBe('Warten Sie bitte')
    type('Hold on please')
    buttonNamed('Continue').click()
    expect(prompt()).toBe('Please wait')
    type('Bitte warten Sie')
    buttonNamed('Continue').click()
    await expect(session.finished).resolves.toEqual({ reviewed: 2 })
    expect((await repo.listAttempts()).map((attempt) => [attempt.answer, attempt.correct])).toEqual([
      ['Hold on please', true],
      ['Bitte warten Sie', true],
    ])
    expect(await repo.listDueReviews(NOW)).toEqual([])
  })

  it('asks at most the cap; the rest stay due', async () => {
    for (const [i, v] of bundle.vocab.slice(0, 4).entries()) await schedule(`${v.id}:de-en`, (i + 1) * DAY_MS)
    const session = await startReviewSession({ root, content: bundle, repo, now: () => NOW, cap: 3 })
    expect(session.cards.map((c) => c.id)).toEqual(
      bundle.vocab.slice(1, 4).reverse().map((v) => `${v.id}:de-en`),
    )
    for (const card of session.cards) {
      expect(card.kind).toBe('typed')
      const vocab = bundle.vocab.find((v) => v.id === card.itemId)!
      expect(prompt()).toBe(german(vocab.id))
      type(deEnAnswers(vocab)[0])
      buttonNamed('Continue')?.click()
    }
    await session.finished
    expect((await repo.listDueReviews(NOW)).map((r) => r.id)).toEqual([`${bundle.vocab[0].id}:de-en`])
  })

  it('keeps every answer given when the learner leaves mid-session', async () => {
    await schedule('vocab.pfoertner:de-en', 2 * DAY_MS)
    await schedule('vocab.probe:de-en', DAY_MS)
    const onComplete = vi.fn()
    const session = await startReviewSession({ root, content: bundle, repo, now: () => NOW, onComplete })
    type(deEnAnswers(item('vocab.pfoertner'))[0])
    session.dispose()
    root.replaceChildren()
    await settle()
    expect((await repo.listAttempts()).map((a) => a.cardId)).toEqual(['vocab.pfoertner:de-en'])
    expect((await repo.listDueReviews(NOW)).map((r) => r.id)).toEqual(['vocab.probe:de-en'])
    expect(onComplete).not.toHaveBeenCalled()
  })

  it('asks nothing when no reviews are due', async () => {
    const session = await startReviewSession({ root, content: bundle, repo, now: () => NOW })
    expect(session.cards).toEqual([])
    await expect(session.finished).resolves.toEqual({ reviewed: 0 })
    expect(root.children).toHaveLength(0)
  })
})
