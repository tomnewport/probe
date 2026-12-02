// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ContentBundle } from '../content/schema'
import type { Attempt, NewAttempt } from '../learner/repository'
import { mountSpeed } from '../minigames/speed'
import { FakeWindow } from '../shell/fake-window'
import { isLessonActive, setLessonActive } from '../shell/lesson'
import { mountShell } from '../shell/shell'
import { LISTENING_DRILL_PHRASES, SPEED_DRILLS, findThePlaceDrill, listeningDrill, listeningPool } from './drills'

// Test against the real markup in index.html and the real content bundle.
const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8')
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g, '')
const contentRoot = resolve(__dirname, '../../content')
const bundle = JSON.parse(readFileSync(`${contentRoot}/bundle.json`, 'utf8')) as ContentBundle

const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0))
}
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim()
const root = () => document.getElementById('speed')!
const buttons = () => [...root().querySelectorAll<HTMLButtonElement>('button')]
const button = (label: string) => buttons().find((b) => text(b) === label)

class AttemptLog {
  attempts: Attempt[] = []
  async addAttempt(a: NewAttempt) {
    const record = { ...a, id: `a${this.attempts.length}`, updatedAt: 1 }
    this.attempts.push(record)
    return record
  }
}

/** Serves content files from the repo's content folder, as the precache would. */
const fetchFn = async (url: string) => {
  const path = url.replace(/^.*?content\//, '')
  try {
    return new Response(readFileSync(`${contentRoot}/${path}`))
  } catch {
    return new Response('', { status: 404 })
  }
}

function mount(url: string, repo = new AttemptLog(), played: string[] = []) {
  const win = new FakeWindow(url)
  const speed = mountSpeed({
    root: root(),
    win,
    content: Promise.resolve(bundle),
    games: [],
    repo: Promise.resolve(repo),
    base: '/probe/',
    random: () => 0.3,
    drillOptions: {
      fetchFn,
      playAudio: ({ text }) => {
        played.push(text)
        return Promise.resolve()
      },
    },
  })
  mountShell(document, win, (s) => void speed.onScreen(s))
  return { win, repo, played }
}

describe('Speed drills on the Speed screen', () => {
  beforeEach(() => {
    document.body.innerHTML = body
  })
  afterEach(() => {
    setLessonActive(false)
  })

  it('lists the listening drill and Find the place alongside the games, each with its own route', async () => {
    const win = new FakeWindow('/probe/#/speed')
    const speed = mountSpeed({ root: root(), win, content: Promise.resolve(bundle) })
    mountShell(document, win, (s) => void speed.onScreen(s))
    await settle()
    expect([...root().querySelectorAll('h2')].map(text)).toEqual(['Drills', 'Games'])
    const drills = root().querySelector('ul[aria-label="Drills"]')!
    const links = [...drills.querySelectorAll<HTMLAnchorElement>('a')]
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['#/speed/listening', '#/speed/find-the-place'])
    expect(links.map((a) => a.getAttribute('aria-label'))).toEqual(['Play: Listening drill', 'Play: Find the place'])
    const games = root().querySelector('ul[aria-label="Games"]')!
    expect(games.querySelector('a')!.getAttribute('href')).toBe('#/speed/weg-zur-buehne')
  })

  it('plays the listening drill, saves each answer as a listening attempt, and links back when finished', async () => {
    const { win, repo, played } = mount('/probe/#/speed')
    await settle()
    win.followHash('#/speed/listening')
    await settle()
    expect(text(root().querySelector('h2'))).toBe('Listening drill')
    expect(document.title).toBe('Listening drill · Speed · Probe')
    expect(isLessonActive()).toBe(true)

    for (let i = 0; i < 40 && !root().querySelector('.listening-drill-done'); i++) {
      const cont = button('Continue')
      if (cont) cont.click()
      else root().querySelector<HTMLButtonElement>('.multiple-choice-option')!.click()
      await settle()
    }
    expect(played).toHaveLength(LISTENING_DRILL_PHRASES)
    expect(repo.attempts).toHaveLength(LISTENING_DRILL_PHRASES)
    expect(repo.attempts.every((a) => a.exerciseType === 'listening')).toBe(true)
    expect(text(root().querySelector('.listening-drill-done'))).toMatch(/^Drill complete: \d+ of 10 correct/)
    expect(isLessonActive()).toBe(false)

    const next = root().querySelector('.speed-drill-next')!
    const links = [...next.querySelectorAll('a')].map((a) => [text(a), a.getAttribute('href')])
    expect(links).toEqual([
      ['Back to Speed', '#/speed'],
      ['Today', '#/'],
    ])
    button('Play again')!.click()
    await settle()
    expect(root().querySelector('.listening-drill-done')).toBeNull()
    expect(isLessonActive()).toBe(true)
  })

  it('plays Find the place from the score excerpt, saving find-the-place attempts', async () => {
    const { win, repo } = mount('/probe/#/speed')
    await settle()
    win.followHash('#/speed/find-the-place')
    await settle()
    expect(text(root().querySelector('h2'))).toBe('Find the place')
    // Without speech synthesis, each instruction is written out and the excerpt shown.
    for (let i = 0; i < 40 && !root().querySelector('.place-drill-done'); i++) {
      const cont = button('Continue')
      if (cont) cont.click()
      else root().querySelector<HTMLButtonElement>('.place-drill-bar')!.click()
      await settle()
    }
    expect(root().querySelector('.place-drill-done')).not.toBeNull()
    expect(repo.attempts.length).toBeGreaterThan(0)
    for (const a of repo.attempts) {
      expect(a.exerciseType).toMatch(/^find-the-place:(bar|rehearsal|auftakt|word)$/)
      expect(a.itemId).toMatch(/^score\.abendlied#/)
    }
    expect([...root().querySelectorAll('.speed-drill-next a')].map(text)).toEqual(['Back to Speed', 'Today'])
    expect(isLessonActive()).toBe(false)
  })

  it('says so when the score can’t be loaded', async () => {
    const win = new FakeWindow('/probe/#/speed/find-the-place')
    const speed = mountSpeed({
      root: root(),
      win,
      content: Promise.resolve(bundle),
      drillOptions: { fetchFn: async () => new Response('', { status: 404 }) },
    })
    mountShell(document, win, (s) => void speed.onScreen(s))
    await settle()
    const note = root().querySelector<HTMLElement>('.speed-drill-error')!
    expect(text(note)).toBe('The score couldn’t be loaded.')
    expect(document.activeElement).toBe(note)
    expect([...root().querySelectorAll('.speed-drill-next a')].map((a) => [text(a), a.getAttribute('href')])).toEqual([
      ['Back to Speed', '#/speed'],
      ['Today', '#/'],
    ])
    expect(isLessonActive()).toBe(false)
  })

  it('stops a drill when the learner leaves mid-drill', async () => {
    const { win, repo } = mount('/probe/#/speed')
    await settle()
    win.followHash('#/speed/listening')
    await settle()
    root().querySelector<HTMLButtonElement>('.multiple-choice-option')!.click()
    expect(isLessonActive()).toBe(true)
    win.history.back()
    await settle()
    expect(isLessonActive()).toBe(false)
    expect(root().querySelector('.listening-drill')).toBeNull()
    expect(repo.attempts).toHaveLength(1)
  })
})

describe('listeningPool', () => {
  it('takes the vocab phrases and the spoken lines, with their audio', () => {
    const pool = listeningPool(bundle)
    const phrases = bundle.vocab.filter((v) => v.partOfSpeech === 'phrase')
    expect(pool).toHaveLength(phrases.length + bundle.lines.length)
    const line = bundle.lines[0]
    expect(pool).toContainEqual({ id: line.id, de: line.de, en: [line.en], partOfSpeech: 'phrase', audioId: line.audioId })
  })
})

describe('SPEED_DRILLS', () => {
  it('are available for the real bundle and not for an empty one', () => {
    expect(SPEED_DRILLS.map((d) => d.available(bundle))).toEqual([true, true])
    expect(listeningDrill.available({})).toBe(false)
    expect(findThePlaceDrill.available({ scores: bundle.scores.map((s) => ({ ...s, svg: undefined })) })).toBe(false)
  })
})
