// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ContentBundle } from '../content/schema'
import type { Progress, Writable } from '../learner/repository'
import { FakeWindow } from '../shell/fake-window'
import { isLessonActive, setLessonActive } from '../shell/lesson'
import { mountShell } from '../shell/shell'
import { mountSyllabus, type SyllabusContent, type SyllabusRepository } from './syllabus'

// Test against the real markup in index.html and the real content bundle.
const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8')
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g, '')
const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../content/bundle.json'), 'utf8')) as ContentBundle

class MemoryRepo implements SyllabusRepository {
  records = new Map<string, Progress>()
  constructor(initial: Writable<Progress>[] = []) {
    for (const p of initial) this.records.set(p.id, { ...p, updatedAt: 1 })
  }
  async listProgress() {
    return [...this.records.values()]
  }
  async putProgress(p: Writable<Progress>) {
    const record = { ...p, updatedAt: 2 }
    this.records.set(p.id, record)
    return record
  }
}

// Expected overall line, worked out like summary.ts so content changes don't touch these tests.
const overallText = (done: number, total: number) =>
  `${Math.floor((done / total) * 100)}% of the course done (${done} of ${total} lessons done)`
const ankommen = bundle.tracks.find((t) => t.id === 'ankommen')!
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
  { content = bundle as SyllabusContent, repo = new MemoryRepo() as SyllabusRepository } = {},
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
    expect(text(root().querySelector('.syllabus-overall')!)).toBe(overallText(1, bundle.lessons.length))
    const links = trackLinks()
    expect(links.map((a) => a.getAttribute('href'))).toEqual(bundle.tracks.map((t) => `#/syllabus/${t.id}`))
    expect(text(links[0])).toContain('Ankommen')
    expect(text(links[0])).toContain(`1 of ${ankommen.lessonIds.length} lessons done`)
    expect(root().querySelector('.syllabus-tracks')!.getAttribute('aria-label')).toBe('Tracks')
    for (const bar of root().querySelectorAll('progress')) expect(bar.getAttribute('aria-hidden')).toBe('true')
  })

  it('shows new tracks from content with no UI change', async () => {
    const content: SyllabusContent = {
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
    expect(text(root().querySelector('.syllabus-overall')!)).toBe(overallText(1, bundle.lessons.length + 3))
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
    expect(document.title).toBe('Ankommen · Syllabus · Probe')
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
    expect(document.title).toBe('At the stage door · Syllabus · Probe')
    expect(repo.records.get('ankommen.pfoertner.vocab')?.status).toBe('started')
    expect(isLessonActive()).toBe(true)

    // Back to the track: the lesson is now in progress and no longer active.
    win.history.back()
    await settle()
    expect(isLessonActive()).toBe(false)
    expect(document.title).toBe('Ankommen · Syllabus · Probe')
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
    click(tab('Syllabus'))
    await settle()
    win.followHash('#/syllabus/ankommen')
    win.followHash('#/syllabus/ankommen.pfoertner.vocab')
    await settle()
    expect(isLessonActive()).toBe(true)
    click(tab('Syllabus'))
    await settle()
    expect(win.location.hash).toBe('#/syllabus')
    expect(trackLinks()).toHaveLength(bundle.tracks.length)
    expect(document.title).toBe('Syllabus · Probe')
    expect(isLessonActive()).toBe(false)

    win.followHash('#/syllabus/ankommen.pfoertner.vocab')
    await settle()
    expect(isLessonActive()).toBe(true)
    click(tab('Progress'))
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
    expect(document.title).toBe('Syllabus · Probe')
  })
})
