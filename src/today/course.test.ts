// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import type { ContentBundle } from '../content/schema'
import { mountCourse } from './course'

const content: Pick<ContentBundle, 'tracks' | 'lessons'> = {
  tracks: [{ id: 'a', title: 'A', lessonIds: ['a.1', 'a.2'] }],
  lessons: [
    { id: 'a.1', title: 'A one', type: 'vocab', itemIds: ['x'] },
    { id: 'a.2', title: 'A two', type: 'vocab', itemIds: ['x'] },
  ],
}
const NOW = new Date(2026, 11, 1, 12).getTime()
const repo = { listProgress: async () => [], listAttempts: async () => [], getSetting: async () => undefined }
const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim()

function setup(hash: string) {
  const listeners: (() => void)[] = []
  const win = { location: { hash } as Location, addEventListener: (_: string, f: () => void) => listeners.push(f) }
  const root = document.createElement('div')
  const course = mountCourse({ root, content: Promise.resolve(content), repo: Promise.resolve(repo), now: () => NOW, win: win as never })
  return { root, course, win, fire: () => listeners.forEach((f) => f()) }
}

describe('Course extras', () => {
  it('links to Progress and the drills and games, and holds the 5-day plan, on the top level', async () => {
    const { root, course } = setup('#/syllabus')
    await course.onScreen('syllabus')
    expect(root.hidden).toBe(false)
    expect([...root.querySelectorAll('a')].map((a) => [a.getAttribute('href'), text(a.querySelector('.course-link-title'))])).toEqual([
      ['#/progress', 'Progress'],
      ['#/speed', 'Drills and games'],
    ])
    expect(text(root.querySelector('summary'))).toBe('5-day plan')
    expect(text(root.querySelector('.today-day h3'))).toBe('Today')
    expect(text(root.querySelector('.today-day p'))).toBe('2 lessons and 4 Speed drills: A one, A two')
  })

  it('hides inside a track or a lesson', async () => {
    const { root, course, win, fire } = setup('#/syllabus/a')
    await course.onScreen('syllabus')
    expect(root.hidden).toBe(true)
    win.location.hash = '#/syllabus'
    fire()
    await new Promise((r) => setTimeout(r, 0))
    expect(root.hidden).toBe(false)
  })
})
