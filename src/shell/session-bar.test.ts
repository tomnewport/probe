// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import type { LessonProgress } from './lesson'
import { MAX_SEGMENTS, mountSessionBar } from './session-bar'

const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8')
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g, '')

function fakeLesson() {
  let active = false
  let progress: LessonProgress | null = null
  let heading: { title: string; subtitle?: string } | null = null
  const onHeading: (() => void)[] = []
  const onActive: ((a: boolean) => void)[] = []
  const onProgress: ((p: LessonProgress | null) => void)[] = []
  return {
    isLessonActive: () => active,
    onLessonActiveChange: (l: (a: boolean) => void) => void onActive.push(l),
    lessonProgress: () => progress,
    onLessonProgressChange: (l: (p: LessonProgress | null) => void) => void onProgress.push(l),
    sessionHeading: () => heading,
    onSessionHeadingChange: (l: () => void) => void onHeading.push(l),
    setHeading(value: { title: string; subtitle?: string } | null) {
      heading = value
      for (const l of onHeading) l()
    },
    setActive(value: boolean) {
      active = value
      for (const l of onActive) l(value)
    },
    setProgress(value: LessonProgress | null) {
      progress = value
      for (const l of onProgress) l(value)
    },
  }
}

describe('mountSessionBar', () => {
  beforeEach(() => {
    document.body.innerHTML = body
    document.body.className = ''
  })
  const exit = () => document.getElementById('session-exit') as HTMLAnchorElement
  const bar = () => document.getElementById('session-bar')!
  const meter = () => bar().querySelector('[role="progressbar"]')!
  const states = () => [...bar().querySelectorAll('.session-progress-segment')].map((s) => s.className.replace(/.*session-progress-/, ''))

  it('replaces the brand and tab bar with ✕ and the activity’s progress while it is under way', () => {
    const lesson = fakeLesson()
    mountSessionBar({ doc: document, lesson })
    expect(document.body.classList.contains('in-session')).toBe(false)
    expect(exit().hidden).toBe(true)
    expect(bar().hidden).toBe(true)

    lesson.setActive(true)
    expect(document.body.classList.contains('in-session')).toBe(true)
    expect(exit().hidden).toBe(false)
    expect(exit().getAttribute('aria-label')).toBe('Leave session')
    expect(exit().getAttribute('href')).toBe('#/')
    // No count until the player reports one (e.g. while a scene plays).
    expect(bar().hidden).toBe(true)

    lesson.setProgress({ done: 3, total: 12 })
    expect(bar().hidden).toBe(false)
    // "4 of 12": the question on screen, with no noun.
    expect(bar().querySelector('.session-progress-count')!.textContent).toBe('4 of 12')
    expect(meter().getAttribute('aria-valuetext')).toBe('4 of 12')
    expect(meter().getAttribute('aria-valuenow')).toBe('3')
    expect(meter().getAttribute('aria-valuemax')).toBe('12')
    expect(states()).toEqual(['done', 'done', 'done', 'now', ...Array(8).fill('todo')])

    lesson.setProgress({ done: 12, total: 12 })
    expect(bar().querySelector('.session-progress-count')!.textContent).toBe('12 of 12')
    expect(states()).toEqual(Array(12).fill('done'))

    lesson.setActive(false)
    expect(document.body.classList.contains('in-session')).toBe(false)
    expect(exit().hidden).toBe(true)
    expect(bar().hidden).toBe(true)
  })

  it('names the activity between ✕ and the count, with the line under it', () => {
    const lesson = fakeLesson()
    mountSessionBar({ doc: document, lesson })
    lesson.setActive(true)
    lesson.setHeading({ title: 'Reviews', subtitle: 'German → English' })
    // Named before any count (e.g. during a scene).
    expect(bar().hidden).toBe(false)
    expect(bar().querySelector('.session-title')!.textContent).toBe('Reviews')
    expect(bar().querySelector('.session-subtitle')!.textContent).toBe('German → English')
    lesson.setProgress({ done: 0, total: 11 })
    const order = [...bar().children].map((c) => c.className.split(' ')[0])
    expect(order).toEqual(['session-heading', 'session-progress-count', 'session-progress'])
    lesson.setHeading({ title: 'Reviews' })
    expect(bar().querySelector('.session-subtitle')).toBeNull()
  })

  it('shows one continuous track for long activities', () => {
    const lesson = fakeLesson()
    mountSessionBar({ doc: document, lesson })
    lesson.setActive(true)
    lesson.setProgress({ done: 15, total: MAX_SEGMENTS + 6 })
    expect(states()).toEqual([])
    expect((bar().querySelector('.session-progress-fill') as HTMLElement).style.width).toBe('50%')
    expect(bar().querySelector('.session-progress-count')!.textContent).toBe(`16 of ${MAX_SEGMENTS + 6}`)
  })

  it('swells the segment just finished, only after a right answer', () => {
    const lesson = fakeLesson()
    const cueListeners: ((cue: 'correct' | 'wrong' | 'complete') => void)[] = []
    const cue = (c: 'correct' | 'wrong') => cueListeners.forEach((l) => l(c))
    mountSessionBar({ doc: document, lesson, onCue: (l) => void cueListeners.push(l) })
    lesson.setActive(true)
    lesson.setProgress({ done: 2, total: 5 })
    expect(bar().querySelector('.session-progress-just')).toBeNull()
    cue('wrong')
    lesson.setProgress({ done: 3, total: 5 })
    expect(bar().querySelector('.session-progress-just')).toBeNull()
    cue('correct')
    lesson.setProgress({ done: 4, total: 5 })
    const just = bar().querySelectorAll('.session-progress-just')
    expect(just).toHaveLength(1)
    expect([...bar().querySelectorAll('.session-progress-segment')].indexOf(just[0])).toBe(3)
    // The question line changing re-renders the bar: the swell carries on.
    lesson.setHeading({ title: 'Reviews' })
    expect(bar().querySelectorAll('.session-progress-just')).toHaveLength(1)
    cue('correct')
    lesson.setProgress({ done: 4, total: 6 })
    expect(bar().querySelector('.session-progress-just')).toBeNull()
  })
})
