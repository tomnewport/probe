// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { emptyLog } from '../today/session'
import { mountSessionBar, segmentFor, type SessionBarPlan } from './session-bar'

const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8')
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g, '')
const NOW = new Date(2026, 11, 10, 9).getTime()
const drillIds = new Set(['listening', 'find-the-place'])

function fakeLesson() {
  let active = false
  const listeners: ((a: boolean) => void)[] = []
  return {
    isLessonActive: () => active,
    onLessonActiveChange: (l: (a: boolean) => void) => void listeners.push(l),
    set(value: boolean) {
      active = value
      for (const l of listeners) l(value)
    },
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

describe('segmentFor', () => {
  it('names the part of the session a screen plays', () => {
    expect(segmentFor('#/syllabus/ankommen.pfoertner.vocab', drillIds)).toBe('lesson')
    expect(segmentFor('#/reviews', drillIds)).toBe('warm-up')
    expect(segmentFor('#/speed/listening', drillIds)).toBe('speed')
    expect(segmentFor('#/speed/souffleur', drillIds)).toBe('bonus')
    expect(segmentFor('#/speed', drillIds)).toBeNull()
    expect(segmentFor('#/', drillIds)).toBeNull()
  })
})

describe('mountSessionBar', () => {
  let plan: SessionBarPlan
  beforeEach(() => {
    document.body.innerHTML = body
    document.body.className = ''
    window.location.hash = '#/syllabus/ankommen.pfoertner.vocab'
    plan = { session: { minutesDone: 15, minutesTarget: 30 }, log: { ...emptyLog(NOW), reviews: 1 }, lessonsToday: 0, reviewsDue: 2 }
  })

  it('replaces the brand and tab bar with ✕, the minutes and four segments while a lesson is under way', async () => {
    const lesson = fakeLesson()
    mountSessionBar({ doc: document, win: window, plan: async () => plan, drillIds, lesson })
    const exit = document.getElementById('session-exit') as HTMLAnchorElement
    const bar = document.getElementById('session-bar')!
    expect(document.body.classList.contains('in-session')).toBe(false)
    expect(exit.hidden).toBe(true)
    expect(bar.hidden).toBe(true)

    lesson.set(true)
    await flush()
    expect(document.body.classList.contains('in-session')).toBe(true)
    expect(exit.hidden).toBe(false)
    expect(exit.getAttribute('aria-label')).toBe('Leave session')
    expect(exit.getAttribute('href')).toBe('#/')
    expect(bar.hidden).toBe(false)
    expect(bar.querySelector('.session-bar-minutes')!.textContent).toBe('Session · 15 of 30 min')
    const segments = [...bar.querySelectorAll('.session-segment')]
    expect(segments.map((s) => s.textContent)).toEqual(['Warm-up: done', 'Lesson: now', 'Speed: to do', 'Bonus: to do'])
    expect(segments[1].getAttribute('aria-current')).toBe('step')
    expect(bar.querySelector('ol')!.getAttribute('aria-label')).toBe('Today’s session')

    lesson.set(false)
    await flush()
    expect(document.body.classList.contains('in-session')).toBe(false)
    expect(exit.hidden).toBe(true)
    expect(bar.hidden).toBe(true)
  })

  it('keeps the ✕ when today’s plan can’t be read, without the minutes', async () => {
    const lesson = fakeLesson()
    mountSessionBar({ doc: document, win: window, plan: async () => Promise.reject(new Error('no db')), drillIds, lesson })
    lesson.set(true)
    await flush()
    expect(document.body.classList.contains('in-session')).toBe(true)
    expect((document.getElementById('session-exit') as HTMLElement).hidden).toBe(false)
    expect(document.getElementById('session-bar')!.hidden).toBe(true)
  })
})
