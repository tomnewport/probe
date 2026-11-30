// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { createUpdatePrompt, type LessonState } from './update-prompt'
import { isLessonActive, onLessonActiveChange, setLessonActive } from './lesson'

/** A lesson state the test controls, independent of the module-global one. */
function fakeLesson(active = false) {
  const listeners: ((active: boolean) => void)[] = []
  const state: LessonState = {
    isLessonActive: () => active,
    onLessonActiveChange: (l) => void listeners.push(l),
  }
  const set = (value: boolean) => {
    active = value
    for (const l of listeners) l(value)
  }
  return { state, set }
}

describe('createUpdatePrompt', () => {
  it('stays hidden until a new version is waiting', () => {
    const box = document.createElement('div')
    const prompt = createUpdatePrompt(box)
    expect(box.hidden).toBe(true)
    prompt.needRefresh()
    expect(box.hidden).toBe(false)
  })

  it('is held back during a lesson and shown when it ends', () => {
    const box = document.createElement('div')
    const lesson = fakeLesson()
    const prompt = createUpdatePrompt(box, lesson.state)
    lesson.set(true)
    prompt.needRefresh()
    expect(box.hidden).toBe(true)
    lesson.set(false)
    expect(box.hidden).toBe(false)
  })

  it('hides an already visible prompt when a lesson starts', () => {
    const box = document.createElement('div')
    const lesson = fakeLesson()
    const prompt = createUpdatePrompt(box, lesson.state)
    prompt.needRefresh()
    lesson.set(true)
    expect(box.hidden).toBe(true)
  })

  it('never moves focus', () => {
    const input = document.createElement('input')
    const box = document.createElement('div')
    box.append(document.createElement('button'))
    document.body.append(input, box)
    input.focus()
    const lesson = fakeLesson()
    const prompt = createUpdatePrompt(box, lesson.state)
    prompt.needRefresh()
    lesson.set(true)
    lesson.set(false)
    expect(document.activeElement).toBe(input)
  })

  it('starts held back when a lesson is already active', () => {
    const box = document.createElement('div')
    const prompt = createUpdatePrompt(box, fakeLesson(true).state)
    prompt.needRefresh()
    expect(box.hidden).toBe(true)
  })

  it('follows the real lesson state by default', () => {
    const box = document.createElement('div')
    const prompt = createUpdatePrompt(box)
    setLessonActive(true)
    prompt.needRefresh()
    expect(box.hidden).toBe(true)
    setLessonActive(false)
    expect(box.hidden).toBe(false)
  })
})

describe('lesson state', () => {
  it('notifies on change only', () => {
    const seen: boolean[] = []
    onLessonActiveChange((a) => seen.push(a))
    setLessonActive(true)
    setLessonActive(true)
    expect(isLessonActive()).toBe(true)
    setLessonActive(false)
    expect(seen).toEqual([true, false])
  })
})
