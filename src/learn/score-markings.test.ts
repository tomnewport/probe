// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ContentBundle } from '../content/schema'
import { openLearnerRepository } from '../learner/idb'
import type { LearnerRepository } from '../learner/repository'
import { dueCount } from '../learner/scheduler'
import { ScoreMap } from '../score/map'
import type { LoadedExcerpt } from '../speed/find-the-place'
import { lessonFlow, playLesson } from './lesson-player'
import { ADD_TO_REVIEW, IN_REVIEW, markingCards, renderScoreMarkings, type MarkingCard } from './score-markings'

const contentDir = resolve(__dirname, '../../content')
const bundle = JSON.parse(readFileSync(resolve(contentDir, 'bundle.json'), 'utf8')) as ContentBundle
const score = bundle.scores.find((s) => s.id === 'score.abendlied')!
const excerpt: LoadedExcerpt = {
  svg: readFileSync(resolve(contentDir, score.svg!), 'utf8'),
  map: ScoreMap.parse(JSON.parse(readFileSync(resolve(contentDir, score.map!), 'utf8'))),
}
const NOW = new Date(2026, 11, 1, 12).getTime()

const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
}

let repo: LearnerRepository
let root: HTMLElement
beforeEach(async () => {
  let n = 0
  repo = await openLearnerRepository({ factory: new IDBFactory(), now: () => NOW, newId: () => `id-${++n}` })
  document.body.replaceChildren()
  root = document.createElement('div')
  document.body.append(root)
})

const button = (name: string) =>
  [...root.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === name || b.textContent === name)!

describe('markingCards', () => {
  it('makes the German markings the score links tappable, in map order, and leaves the rest out', () => {
    const cards = markingCards(score, excerpt.map.markings, bundle.vocab)
    expect(cards.map((c) => [c.marking.id, c.item.id, c.usage.id])).toEqual([
      ['tempo-ruhig', 'vocab.ruhig', 'phrase.ruhiger'],
      ['dir-zurueckhaltend', 'vocab.zurueckhaltend', 'phrase.zurueckhalten'],
      ['fermata-end', 'vocab.fermate', 'phrase.nach-der-fermate'],
    ])
    // Italian dynamics aren't linked, so they aren't tappable.
    expect(excerpt.map.markings.map((m) => m.id)).toEqual(expect.arrayContaining(['dynam-p', 'dynam-mf', 'dir-cresc']))
  })

  it('skips a link whose vocab item or usage phrase is missing', () => {
    const links = { markings: [{ markingId: 'tempo-ruhig', vocabId: 'vocab.missing', usageId: 'phrase.ruhiger' }] }
    expect(markingCards(links, excerpt.map.markings, bundle.vocab)).toEqual([])
    expect(markingCards({}, excerpt.map.markings, bundle.vocab)).toEqual([])
  })
})

describe('renderScoreMarkings', () => {
  const render = (overrides: { onDone?: () => void; cards?: MarkingCard[]} = {}) => {
    const playAudio = vi.fn()
    renderScoreMarkings(root, {
      score,
      excerpt,
      cards: markingCards(score, excerpt.map.markings, bundle.vocab),
      repo,
      playAudio,
      now: () => NOW,
      ...overrides,
    })
    return { playAudio }
  }

  it('shows the labelled score with one named, positioned button per tappable marking', () => {
    render()
    expect(root.querySelector('svg')?.getAttribute('aria-label')).toBe(`Score: ${score.title}`)
    const marks = [...root.querySelectorAll<HTMLButtonElement>('.score-marking')]
    expect(marks.map((b) => b.getAttribute('aria-label'))).toEqual(['Marking: Ruhig', 'Marking: zurückhaltend', 'Marking: die Fermate'])
    const [vx, , vw] = excerpt.map.viewBox
    const ruhig = excerpt.map.markings.find((m) => m.id === 'tempo-ruhig')!
    // The outline is padded out from the marking so it never covers it.
    expect(marks[0].style.left).toBe(`calc(${((ruhig.box[0] - vx) / vw) * 100}% - 0.375rem)`)
    expect(marks[0].style.width).toBe(`calc(${(ruhig.box[2] / vw) * 100}% + 2 * 0.375rem)`)
    expect(root.querySelector('.score-marking-card')?.hasAttribute('hidden')).toBe(true)
    // Done is held back until every marking has been opened.
    expect(button('Done').hidden).toBe(true)
    expect(root.querySelector('.score-markings-intro')?.textContent).toBe('Tap each outlined marking to see and hear it. Seen 0 of 3.')
  })

  it('splits a compound word on its card into parts that show their English when tapped (#138)', () => {
    const cards = markingCards(score, excerpt.map.markings, bundle.vocab)
    const atemzeichen = bundle.vocab.find((v) => v.id === 'vocab.atemzeichen')!
    render({ cards: cards.map((c, i) => (i === 0 ? { ...c, item: atemzeichen } : c)) })
    button('Marking: Ruhig').click()
    const card = root.querySelector<HTMLElement>('.score-marking-card')!
    expect(card.getAttribute('aria-label')).toBe('das Atemzeichen')
    const heading = card.querySelector('h3')!
    expect(heading.textContent).toBe('das Atemzeichen')
    const parts = [...heading.querySelectorAll<HTMLButtonElement>('button.word-part')]
    expect(parts.map((b) => b.textContent)).toEqual(['Atem', 'zeichen'])
    parts[0].click()
    expect(heading.querySelector('[role="tooltip"]')?.textContent).toBe('breath')
  })

  it('opens a tapped marking’s card: meaning, rehearsal usage and audio for both', async () => {
    const { playAudio } = render()
    button('Marking: zurückhaltend').click()
    const card = root.querySelector<HTMLElement>('.score-marking-card')!
    expect(card.hidden).toBe(false)
    const heading = card.querySelector('h3')!
    expect(heading.textContent).toBe('zurückhaltend')
    expect(heading.lang).toBe('de')
    expect(document.activeElement).toBe(heading)
    expect(card.querySelector('.score-marking-en')?.textContent).toBe('holding back; slowing down')
    expect(card.querySelector('h4')?.textContent).toBe('In rehearsal')
    expect(card.querySelector('.score-marking-usage-de')?.textContent).toBe('Hier bitte etwas zurückhalten')
    expect(card.querySelector('.score-marking-usage-en')?.textContent).toBe('Hold back a little here, please')
    expect(button('Marking: zurückhaltend').getAttribute('aria-pressed')).toBe('true')

    // The word, then the rehearsal phrase, play as the card opens.
    expect(playAudio.mock.calls).toEqual([[{ audioId: undefined, text: 'zurückhaltend' }]])
    await settle()
    expect(playAudio.mock.calls).toEqual([
      [{ audioId: undefined, text: 'zurückhaltend' }],
      [{ audioId: undefined, text: 'Hier bitte etwas zurückhalten' }],
    ])

    // Each speaker button plays just its own text.
    playAudio.mockClear()
    button('Play word: zurückhaltend').click()
    button('Play phrase: Hier bitte etwas zurückhalten').click()
    await settle()
    expect(playAudio.mock.calls).toEqual([
      [{ audioId: undefined, text: 'zurückhaltend' }],
      [{ audioId: undefined, text: 'Hier bitte etwas zurückhalten' }],
    ])
  })

  it('pulses the speaker button that is playing, and only that one', async () => {
    let finish: () => void = () => {}
    const playAudio = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)))
    renderScoreMarkings(root, { score, excerpt, cards: markingCards(score, excerpt.map.markings, bundle.vocab), repo, playAudio, now: () => NOW })
    button('Marking: zurückhaltend').click()
    const word = button('Play word: zurückhaltend')
    const phrase = button('Play phrase: Hier bitte etwas zurückhalten')
    expect([word, phrase].map((b) => b.classList.contains('is-playing'))).toEqual([true, false])
    finish()
    await settle()
    expect([word, phrase].map((b) => b.classList.contains('is-playing'))).toEqual([false, true])
    finish()
    await settle()
    expect([word, phrase].map((b) => b.classList.contains('is-playing'))).toEqual([false, false])
  })

  it('stops the first card’s audio when another marking is tapped', async () => {
    const { playAudio } = render()
    button('Marking: Ruhig').click()
    button('Marking: zurückhaltend').click()
    await settle()
    const texts = playAudio.mock.calls.map(([w]) => w.text)
    // The Ruhig phrase never plays: its run was cancelled by the second tap.
    expect(texts).toEqual(['ruhig', 'zurückhaltend', 'Hier bitte etwas zurückhalten'])
  })

  it('floats the card over the score beside the marking, and closes it from × or Escape', () => {
    render()
    const card = root.querySelector<HTMLElement>('.score-marking-card')!
    expect(root.querySelector('.score-markings-score')?.contains(card)).toBe(true)
    button('Marking: zurückhaltend').click()
    expect(card.hidden).toBe(false)
    button('Close: zurückhaltend').click()
    expect(card.hidden).toBe(true)
    expect(button('Marking: zurückhaltend').getAttribute('aria-pressed')).toBe('false')
    button('Marking: zurückhaltend').click()
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(card.hidden).toBe(true)
  })

  it('shows Done only after every marking has been opened, ticking each one off', () => {
    render()
    const done = button('Done')
    for (const name of ['Marking: Ruhig', 'Marking: zurückhaltend']) {
      button(name).click()
      expect(button(name).classList.contains('is-seen')).toBe(true)
      expect(done.hidden).toBe(true)
    }
    expect(root.querySelector('.score-markings-intro')?.textContent).toBe('Tap each outlined marking to see and hear it. Seen 2 of 3.')
    button('Marking: die Fermate').click()
    expect(done.hidden).toBe(false)
    expect(root.querySelector('.score-markings-intro')?.textContent).toBe('You’ve seen every marking. Tap Done to finish.')
  })

  it('shows the printed form when it differs from the dictionary form', () => {
    render()
    button('Marking: Ruhig').click()
    expect(root.querySelector('.score-marking-de')?.textContent).toBe('ruhig')
    expect(root.querySelector('.score-marking-printed')?.textContent).toBe('Printed: Ruhig')
  })

  it('adds the marking’s typed flashcards to the review deck, due now', async () => {
    render()
    button('Marking: die Fermate').click()
    button(`${ADD_TO_REVIEW}: die Fermate`).click()
    await settle()
    expect((await repo.listReviews()).map((r) => [r.id, r.due])).toEqual([
      ['vocab.fermate:de-en', NOW],
      ['vocab.fermate:en-de', NOW],
    ])
    expect(await dueCount(repo, NOW)).toBe(2)
    expect(button(`${IN_REVIEW}: die Fermate`).getAttribute('aria-disabled')).toBe('true')
    expect(root.querySelector('[role="status"]')?.textContent).toBe('die Fermate added to review.')
  })

  it('shows a marking already in review as such, and keeps its schedule', async () => {
    await repo.putReview({ id: 'vocab.ruhig:de-en', due: NOW + 5, reps: 2, lapses: 0, params: { ease: 2.5, intervalDays: 6 } })
    await repo.putReview({ id: 'vocab.ruhig:en-de', due: NOW + 5, reps: 2, lapses: 0, params: { ease: 2.5, intervalDays: 6 } })
    render()
    button('Marking: Ruhig').click()
    await settle()
    expect(button(`${IN_REVIEW}: ruhig`)).toBeDefined()
    button(`${IN_REVIEW}: ruhig`).click()
    await settle()
    expect((await repo.getReview('vocab.ruhig:de-en'))?.due).toBe(NOW + 5)
  })

  it('calls onDone from Done', () => {
    const onDone = vi.fn()
    render({ onDone })
    for (const name of ['Marking: Ruhig', 'Marking: zurückhaltend', 'Marking: die Fermate']) button(name).click()
    button('Done').click()
    expect(onDone).toHaveBeenCalledOnce()
  })
})

describe('score lessons', () => {
  const lesson = bundle.lessons.find((l) => l.id === 'probe.partitur.zeichen')!

  it('is a Probe track lesson on the Abendlied excerpt', () => {
    expect(lesson).toMatchObject({ type: 'score', itemIds: ['score.abendlied'] })
    expect(bundle.tracks.find((t) => t.id === 'probe')!.lessonIds).toContain(lesson.id)
    expect(lessonFlow(lesson, bundle)).toEqual({ kind: 'score', score })
  })

  it('has no exercises for an excerpt with no marking cards', () => {
    const plain = { ...bundle, scores: [{ ...score, markings: undefined }] }
    expect(lessonFlow(lesson, plain).kind).toBe('unavailable')
  })

  it('plays the excerpt with tappable markings, and Done completes the lesson', async () => {
    const loadExcerpt = vi.fn(async () => excerpt)
    const session = playLesson({ root, lesson, content: bundle, repo, loadExcerpt, playAudio: vi.fn(), now: () => NOW })
    await session.ready
    expect(loadExcerpt).toHaveBeenCalledWith(score)
    button('Marking: Ruhig').click()
    button(`${ADD_TO_REVIEW}: ruhig`).click()
    await settle()
    expect(await repo.getReview('vocab.ruhig:en-de')).toBeDefined()
    button('Marking: zurückhaltend').click()
    button('Marking: die Fermate').click()
    button('Done').click()
    await session.finished
    expect(root.querySelector('.checkpoint h2')?.textContent).toBe('Lesson complete')
    expect(await repo.getProgress(lesson.id)).toMatchObject({ status: 'completed', completedAt: NOW })
  })

  it('says the exercises aren’t available when the excerpt can’t be loaded', async () => {
    const session = playLesson({ root, lesson, content: bundle, repo, loadExcerpt: () => Promise.reject(new Error('offline')) })
    await session.ready
    expect(root.textContent).toBe('The exercises for this lesson aren’t available yet.')
  })
})
