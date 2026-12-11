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
  const onActive: ((a: boolean) => void)[] = []
  const onProgress: ((p: LessonProgress | null) => void)[] = []
  return {
    isLessonActive: () => active,
    onLessonActiveChange: (l: (a: boolean) => void) => void onActive.push(l),
    lessonProgress: () => progress,
    onLessonProgressChange: (l: (p: LessonProgress | null) => void) => void onProgress.push(l),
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

  it('shows one continuous track for long activities', () => {
    const lesson = fakeLesson()
    mountSessionBar({ doc: document, lesson })
    lesson.setActive(true)
    lesson.setProgress({ done: 15, total: MAX_SEGMENTS + 6 })
    expect(states()).toEqual([])
    expect((bar().querySelector('.session-progress-fill') as HTMLElement).style.width).toBe('50%')
    expect(bar().querySelector('.session-progress-count')!.textContent).toBe(`16 of ${MAX_SEGMENTS + 6}`)
  })
})
