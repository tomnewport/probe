// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { createUpdatePrompt, UPDATE_ANNOUNCEMENT, type LessonState } from './update-prompt'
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
    const prompt = createUpdatePrompt(box, document.createElement('p'))
    expect(box.hidden).toBe(true)
    prompt.needRefresh()
    expect(box.hidden).toBe(false)
  })

  it('is held back during a lesson and shown when it ends', () => {
    const box = document.createElement('div')
    const lesson = fakeLesson()
    const prompt = createUpdatePrompt(box, document.createElement('p'), lesson.state)
    lesson.set(true)
    prompt.needRefresh()
    expect(box.hidden).toBe(true)
    lesson.set(false)
    expect(box.hidden).toBe(false)
  })

  it('hides an already visible prompt when a lesson starts', () => {
    const box = document.createElement('div')
    const lesson = fakeLesson()
    const prompt = createUpdatePrompt(box, document.createElement('p'), lesson.state)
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
    const prompt = createUpdatePrompt(box, document.createElement('p'), lesson.state)
    prompt.needRefresh()
    lesson.set(true)
    lesson.set(false)
    expect(document.activeElement).toBe(input)
  })

  it('starts held back when a lesson is already active', () => {
    const box = document.createElement('div')
    const prompt = createUpdatePrompt(box, document.createElement('p'), fakeLesson(true).state)
    prompt.needRefresh()
    expect(box.hidden).toBe(true)
  })

  it('follows the real lesson state by default', () => {
    const box = document.createElement('div')
    const prompt = createUpdatePrompt(box, document.createElement('p'))
    setLessonActive(true)
    prompt.needRefresh()
    expect(box.hidden).toBe(true)
    setLessonActive(false)
    expect(box.hidden).toBe(false)
  })

  it('announces the prompt through a live region only while it is shown', () => {
    const box = document.createElement('div')
    const announcer = document.createElement('p')
    const lesson = fakeLesson()
    const prompt = createUpdatePrompt(box, announcer, lesson.state)
    expect(announcer.textContent).toBe('')
    prompt.needRefresh()
    expect(announcer.textContent).toBe(UPDATE_ANNOUNCEMENT)
  })

  it('stays silent during a lesson and announces once the lesson ends', () => {
    const box = document.createElement('div')
    const announcer = document.createElement('p')
    const lesson = fakeLesson(true)
    const prompt = createUpdatePrompt(box, announcer, lesson.state)
    prompt.needRefresh()
    expect(announcer.textContent).toBe('')
    lesson.set(false)
    expect(announcer.textContent).toBe(UPDATE_ANNOUNCEMENT)
    // Cleared when hidden again, so the next appearance is announced afresh.
    lesson.set(true)
    expect(announcer.textContent).toBe('')
    lesson.set(false)
    expect(announcer.textContent).toBe(UPDATE_ANNOUNCEMENT)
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
