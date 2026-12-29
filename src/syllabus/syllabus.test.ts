// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ContentBundle } from '../content/schema'
import type { Attempt, NewAttempt, Progress, ReviewSchedule, Writable } from '../learner/repository'
import type { LessonContent, LessonRepository } from '../learn/lesson-player'
import { isPlayable } from '../learn/playable'
import { NO_PLAYER_TYPE } from '../learn/playable.test-support'
import { FakeWindow } from '../shell/fake-window'
import { isLessonActive, setLessonActive, isSessionShown } from '../shell/lesson'
import { mountShell } from '../shell/shell'
import { mountSyllabus } from './syllabus'

// Test against the real markup in index.html and the real content bundle.
const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8')
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g, '')
const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../content/bundle.json'), 'utf8')) as ContentBundle

class MemoryRepo implements LessonRepository {
  records = new Map<string, Progress>()
  attempts: Attempt[] = []
  reviews = new Map<string, ReviewSchedule>()
  constructor(initial: Writable<Progress>[] = []) {
    for (const p of initial) this.records.set(p.id, { ...p, updatedAt: 1 })
  }
  async getProgress(id: string) {
    return this.records.get(id)
  }
  async listProgress() {
    return [...this.records.values()]
  }
  async putProgress(p: Writable<Progress>) {
    const record = { ...p, updatedAt: 2 }
    this.records.set(p.id, record)
    return record
  }
  async addAttempt(a: NewAttempt) {
    const record = { ...a, id: `a${this.attempts.length}`, updatedAt: 2 }
    this.attempts.push(record)
    return record
  }
  async listAttempts() {
    return this.attempts
  }
  async getReview(id: string) {
    return this.reviews.get(id)
  }
  async putReview(r: Writable<ReviewSchedule>) {
    const record = { ...r, updatedAt: 2 }
    this.reviews.set(r.id, record)
    return record
  }
  async listDueReviews(now: number) {
    return [...this.reviews.values()].filter((r) => r.due <= now)
  }
  async getSetting() {
    return undefined
  }
}

// Expected overall line, worked out like summary.ts so content changes don't touch these tests.
const overallText = (done: number, total: number, toCome = 0) =>
  `${Math.floor((done / total) * 100)}% of the course done (${done} of ${total} lessons done)` +
  (toCome ? ` ${toCome} more ${toCome === 1 ? 'lesson' : 'lessons'} coming soon.` : '')
const playable = bundle.lessons.filter(isPlayable)
const unplayable = bundle.lessons.length - playable.length
const ankommen = bundle.tracks.find((t) => t.id === 'ankommen')!
const ankommenPlayable = ankommen.lessonIds.filter((id) => playable.some((l) => l.id === id)).length
const firstLesson = bundle.lessons.find((l) => l.id === 'ankommen.pfoertner.vocab')!

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}
const root = () => document.getElementById('syllabus')!
const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ').trim()
const trackLinks = () => [...root().querySelectorAll<HTMLAnchorElement>('.syllabus-tracks a')]
const tab = (name: string) =>
  [...document.querySelectorAll<HTMLAnchorElement>('nav a')].find((a) => a.textContent?.trim() === name)!
const click = (el: HTMLElement) =>
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))

function mount(
  url = '/probe/#/syllabus',
  { content = bundle as LessonContent, repo = new MemoryRepo() as LessonRepository } = {},
) {
  const win = new FakeWindow(url)
  const syllabus = mountSyllabus({ root: root(), win, content: Promise.resolve(content), repo: Promise.resolve(repo) })
  mountShell(document, win, (screen) => void syllabus.onScreen(screen))
  return { win, repo }
}

describe('Syllabus screen', () => {
  beforeEach(() => {
    document.body.innerHTML = body
  })
  afterEach(() => setLessonActive(false))

  it('lists the tracks from content with lessons done / total and the overall percentage', async () => {
    mount('/probe/#/syllabus', {
      repo: new MemoryRepo([{ id: 'ankommen.pfoertner.vocab', status: 'completed' }]),
    })
    await settle()
    expect(text(root().querySelector('.syllabus-overall')!)).toBe(overallText(1, playable.length, unplayable))
    const links = trackLinks()
    expect(links.map((a) => a.getAttribute('href'))).toEqual(bundle.tracks.map((t) => `#/syllabus/${t.id}`))
    expect(text(links[0])).toContain('Ankommen')
    expect(text(links[0])).toContain(`1 of ${ankommenPlayable} lessons done`)
    expect(root().querySelector('.syllabus-tracks')!.getAttribute('aria-label')).toBe('Tracks')
    for (const bar of root().querySelectorAll('progress')) expect(bar.getAttribute('aria-hidden')).toBe('true')
  })

  it('shows new tracks from content with no UI change', async () => {
    const content: LessonContent = {
      ...bundle,
      tracks: [
        ...bundle.tracks,
        { id: 'buehne', title: 'Bühne', lessonIds: ['buehne.1'] },
        { id: 'grammar', title: 'Grammar', lessonIds: ['grammar.1', 'grammar.2'] },
      ],
      lessons: [
        ...bundle.lessons,
        { id: 'buehne.1', title: 'Stage and orchestra', type: 'vocab', itemIds: ['x'] },
        { id: 'grammar.1', title: 'Sie-imperative', type: 'grammar', itemIds: ['x'] },
        { id: 'grammar.2', title: 'Dative', type: 'grammar', itemIds: ['x'] },
      ],
    }
    mount('/probe/#/syllabus', { content, repo: new MemoryRepo([{ id: 'grammar.1', status: 'completed' }]) })
    await settle()
    expect(trackLinks().map((a) => a.querySelector('.syllabus-title')!.textContent)).toEqual([
      ...bundle.tracks.map((t) => t.title),
      'Bühne',
      'Grammar',
    ])
    expect(text(trackLinks().at(-1)!)).toContain('1 of 2 lessons done')
    expect(text(root().querySelector('.syllabus-overall')!)).toBe(overallText(1, playable.length + 3, unplayable))
  })

  it('tapping a track lists its lessons with their status and focuses the track heading', async () => {
    const { win } = mount('/probe/#/syllabus', {
      repo: new MemoryRepo([{ id: 'ankommen.pfoertner.vocab', status: 'completed' }]),
    })
    await settle()
    win.followHash(trackLinks()[0].getAttribute('href')!)
    await settle()
    const h2 = root().querySelector('h2')!
    expect(h2.textContent).toBe('Ankommen')
    expect(document.activeElement).toBe(h2)
    expect(document.title).toBe('Ankommen · Course · Probe')
    const items = [...root().querySelectorAll('.syllabus-lessons li')]
    expect(items).toHaveLength(ankommen.lessonIds.length)
    expect(items.slice(0, 2).map((li) => text(li.querySelector('span')!))).toEqual([
      'At the stage door Vocabulary · Done',
      'Signing in Conversation · Not started',
    ])
    const actions = items.map((li) => li.querySelector<HTMLAnchorElement>('.syllabus-action')!)
    expect(actions.slice(0, 2).map((a) => text(a))).toEqual(['Repeat: At the stage door', 'Start: Signing in'])
    expect(actions[1].getAttribute('href')).toBe('#/syllabus/ankommen.pfoertner.gespraech')
  })

  it('counts the story lesson now it has a player (#32), so Ankommen has nothing coming soon', async () => {
    mount('/probe/#/syllabus/ankommen', {
      repo: new MemoryRepo([{ id: 'ankommen.pfoertner.vocab', status: 'completed' }]),
    })
    await settle()
    expect(ankommenPlayable).toBe(ankommen.lessonIds.length)
    expect(text(root().querySelector('h2')!.nextElementSibling!)).toBe(`1 of ${ankommenPlayable} lessons done`)
    const items = [...root().querySelectorAll('.syllabus-lessons li')]
    const story = items.at(-1)!
    const title = bundle.lessons.find((l) => l.id === 'ankommen.hoeren')!.title
    expect(text(story.querySelector('span')!)).toBe(`${title} Story · Not started`)
    expect(text(story.querySelector('.syllabus-action')!)).toBe(`Start: ${title}`)
  })

  it('lists the score lesson as startable and counts it in the track (#158)', async () => {
    const probe = bundle.tracks.find((t) => t.id === 'probe')!
    expect(probe.lessonIds.every((id) => isPlayable(bundle.lessons.find((l) => l.id === id)!))).toBe(true)
    mount('/probe/#/syllabus/probe')
    await settle()
    expect(text(root().querySelector('h2')!.nextElementSibling!)).toBe(`0 of ${probe.lessonIds.length} lessons done`)
    const items = [...root().querySelectorAll('.syllabus-lessons li')]
    const score = items[probe.lessonIds.indexOf('probe.partitur.zeichen')]
    const title = bundle.lessons.find((l) => l.id === 'probe.partitur.zeichen')!.title
    expect(text(score.querySelector('span')!)).toBe(`${title} Score · Not started`)
    expect(text(score.querySelector('.syllabus-action')!)).toBe(`Start: ${title}`)
    expect(text(root())).not.toMatch(/coming soon/i)
  })

  it('lists a lesson with no player as coming soon and leaves it out of the track count', async () => {
    // No real lesson type lacks a player now, so add one of a stand-in type to the probe track.
    const later = { id: 'probe.later', title: 'Later', type: NO_PLAYER_TYPE, itemIds: ['x'] }
    const content = {
      ...bundle,
      tracks: bundle.tracks.map((t) => (t.id === 'probe' ? { ...t, lessonIds: [...t.lessonIds, later.id] } : t)),
      lessons: [...bundle.lessons, later],
    }
    const probe = content.tracks.find((t) => t.id === 'probe')!
    mount('/probe/#/syllabus/probe', { content: content as LessonContent })
    await settle()
    expect(text(root().querySelector('h2')!.nextElementSibling!)).toBe(
      `0 of ${probe.lessonIds.length - 1} lessons done · 1 more lesson coming soon`,
    )
    const item = [...root().querySelectorAll('.syllabus-lessons li')][probe.lessonIds.indexOf(later.id)]
    // The stand-in type has no label of its own; only the status matters here.
    expect(text(item.querySelector('.syllabus-count')!)).toMatch(/· Coming soon$/)
    expect(text(item.querySelector('.syllabus-action')!)).toBe('View: Later')
  })

  it('starting a lesson opens it, records it as started and marks a lesson active', async () => {
    const repo = new MemoryRepo()
    const { win } = mount('/probe/#/syllabus/ankommen', { repo })
    await settle()
    win.followHash(root().querySelector<HTMLAnchorElement>('.syllabus-action')!.getAttribute('href')!)
    await settle()
    expect(root().querySelector('h2')!.textContent).toBe('At the stage door')
    expect(document.activeElement).toBe(root().querySelector('h2'))
    expect(text(root())).toContain(
      `Lesson 1 of ${ankommen.lessonIds.length} · Vocabulary · ${firstLesson.itemIds.length} items`,
    )
    expect(document.title).toBe('At the stage door · Course · Probe')
    expect(repo.records.get('ankommen.pfoertner.vocab')?.status).toBe('started')
    expect(isLessonActive()).toBe(true)

    // Back to the track: the lesson is now in progress and no longer active.
    win.history.back()
    await settle()
    expect(isLessonActive()).toBe(false)
    expect(document.title).toBe('Ankommen · Course · Probe')
    expect(text(root().querySelector('.syllabus-lessons li')!)).toContain('In progress')
    expect(text(root().querySelector('.syllabus-action')!)).toBe('Continue: At the stage door')
  })

  it('does not downgrade a completed lesson when it is opened again', async () => {
    const repo = new MemoryRepo([{ id: 'ankommen.pfoertner.vocab', status: 'completed', completedAt: 5 }])
    mount('/probe/#/syllabus/ankommen.pfoertner.vocab', { repo })
    await settle()
    expect(repo.records.get('ankommen.pfoertner.vocab')).toMatchObject({ status: 'completed', completedAt: 5 })
  })

  it('choosing the Syllabus tab from a lesson returns to the track list; another tab ends the lesson', async () => {
    const { win } = mount('/probe/')
    click(tab('Course'))
    await settle()
    win.followHash('#/syllabus/ankommen')
    win.followHash('#/syllabus/ankommen.pfoertner.vocab')
    await settle()
    expect(isLessonActive()).toBe(true)
    click(tab('Course'))
    await settle()
    expect(win.location.hash).toBe('#/syllabus')
    expect(trackLinks()).toHaveLength(bundle.tracks.length)
    expect(document.title).toBe('Course · Probe')
    expect(isLessonActive()).toBe(false)

    win.followHash('#/syllabus/ankommen.pfoertner.vocab')
    await settle()
    expect(isLessonActive()).toBe(true)
    click(tab('Phrasebook'))
    await settle()
    expect(isLessonActive()).toBe(false)
    win.history.back()
    expect(win.location.hash).toBe('')
  })

  it('shows the track list for an unknown id', async () => {
    mount('/probe/#/syllabus/nowhere')
    await settle()
    expect(trackLinks()).toHaveLength(bundle.tracks.length)
  })

  it('says so when the content cannot be loaded', async () => {
    const win = new FakeWindow('/probe/#/syllabus')
    const syllabus = mountSyllabus({
      root: root(),
      win,
      content: Promise.reject(new Error('offline')),
      repo: Promise.resolve(new MemoryRepo()),
    })
    mountShell(document, win, (screen) => void syllabus.onScreen(screen))
    await settle()
    expect(text(root())).toBe('The syllabus is unavailable right now.')
    expect(document.title).toBe('Course · Probe')
  })

  describe('playing a lesson', () => {
    // A short track: a one-word vocab lesson, then a grammar lesson.
    const word = bundle.vocab.find((v) => v.id === 'vocab.probe')!
    const content: LessonContent = {
      ...bundle,
      tracks: [{ id: 'kurz', title: 'Kurz', lessonIds: ['kurz.wort', 'kurz.grammatik'] }],
      lessons: [
        { id: 'kurz.wort', title: 'One word', type: 'vocab', itemIds: [word.id] },
        { id: 'kurz.grammatik', title: 'One pattern', type: 'grammar', itemIds: [bundle.grammar[0].id] },
      ],
    }
    const prompt = () => root().querySelector('.flashcards-prompt')?.textContent
    const type = (answer: string) => {
      const input = root().querySelector('input')!
      for (const ch of answer) {
        if (!input.isConnected) return
        input.value += ch
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }
    }
    const option = (name: string) =>
      [...root().querySelectorAll<HTMLButtonElement>('.multiple-choice-option')].find((b) => b.textContent === name)!

    it('runs the lesson’s exercises in place of the placeholder, then the checkpoint, which leads back to Today or on to the next step', async () => {
      const repo = new MemoryRepo()
      const { win } = mount('/probe/#/syllabus/kurz.wort', { content, repo })
      await settle()
      expect(text(root())).not.toContain('aren’t available yet')
      expect(root().querySelector('.lesson-exercises .flashcards-direction')?.textContent).toBe('New word')
      expect(isLessonActive()).toBe(true)

      const advance = () => root().querySelector<HTMLButtonElement>('.flashcards-continue')!.click()
      option(word.en[0]).click()
      advance()
      expect(prompt()).toBe(`${word.article} ${word.de}`)
      type(`the ${word.en[0]}`)
      advance()
      type(`${word.article} ${word.de}`)
      advance()
      await settle()

      expect(repo.attempts.map((a) => a.cardId)).toEqual(['vocab.probe:intro', 'vocab.probe:de-en', 'vocab.probe:en-de'])
      expect([...repo.reviews.keys()]).toEqual(['vocab.probe:de-en', 'vocab.probe:en-de'])
      expect(repo.records.get('kurz.wort')).toMatchObject({ status: 'completed' })
      expect(root().querySelector('.checkpoint h2')?.textContent).toBe('Lesson complete')
      expect(document.activeElement).toBe(root().querySelector('.checkpoint h2'))
      expect(isLessonActive()).toBe(false)

      const today = root().querySelector<HTMLAnchorElement>('.checkpoint .session-continue')!
      expect([text(today), today.getAttribute('href')]).toEqual(['Back to Today', '#/'])
      const next = root().querySelector<HTMLAnchorElement>('.checkpoint .session-end-again')!
      // A lesson is followed by a Speed drill, or a game on every other day, in today's session.
      expect(next.getAttribute('href')).toMatch(/^#\/speed\/\w/)
      expect(text(next)).toMatch(/^Next: \S/)
      // The checkpoint keeps the session screen until the learner leaves it.
      expect(isSessionShown()).toBe(true)
      win.followHash('#/syllabus/kurz.grammatik')
      await settle()
      expect(root().querySelector('h2')?.textContent).toBe('One pattern')
      expect(root().querySelector('.pattern-start')).not.toBeNull()
      expect(repo.records.get('kurz.grammatik')).toMatchObject({ status: 'started' })
      expect(isLessonActive()).toBe(true)
    })

    it('leaving mid-lesson keeps what was saved and the lesson started; reopening starts it again', async () => {
      const repo = new MemoryRepo()
      const { win } = mount('/probe/', { content, repo })
      click(tab('Course'))
      await settle()
      win.followHash('#/syllabus/kurz.wort')
      await settle()
      option(word.en[0]).click()
      await settle()
      click(tab('Phrasebook'))
      await settle()
      expect(repo.attempts.map((a) => a.cardId)).toEqual(['vocab.probe:intro'])
      expect(repo.records.get('kurz.wort')).toMatchObject({ status: 'started' })
      expect(isLessonActive()).toBe(false)

      click(tab('Course'))
      await settle()
      win.followHash('#/syllabus/kurz.wort')
      await settle()
      // The word has been seen now, so the lesson starts again at its first typed card.
      expect(root().querySelector('.flashcards-direction')?.textContent).toBe('German → English')
      // Opened by a link on a typed card, focus stays on its field rather than the heading.
      expect(document.activeElement).toBe(root().querySelector('.typed-answer input'))
    })

    it('plays story lessons in the story reader (#32)', async () => {
      const story = bundle.lessons.find((l) => l.type === 'story')!
      const repo = new MemoryRepo()
      mount(`/probe/#/syllabus/${story.id}`, { repo })
      await settle()
      const reader = root().querySelector<HTMLElement>('.lesson-exercises .story')!
      expect(reader.dataset.storyId).toBe(story.itemIds[0])
      expect(reader.querySelectorAll('.story-word').length).toBeGreaterThan(0)
      // A playable lesson: active, and recorded as started.
      expect(isLessonActive()).toBe(true)
      expect(repo.records.get(story.id)).toMatchObject({ status: 'started' })
    })
  })
})
