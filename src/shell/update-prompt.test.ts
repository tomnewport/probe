// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { createUpdatePrompt } from './update-prompt'
import { isLessonActive, onLessonActiveChange, setLessonActive } from './lesson'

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
    const prompt = createUpdatePrompt(box)
    prompt.setLessonActive(true)
    prompt.needRefresh()
    expect(box.hidden).toBe(true)
    prompt.setLessonActive(false)
    expect(box.hidden).toBe(false)
  })

  it('hides an already visible prompt when a lesson starts', () => {
    const box = document.createElement('div')
    const prompt = createUpdatePrompt(box)
    prompt.needRefresh()
    prompt.setLessonActive(true)
    expect(box.hidden).toBe(true)
  })

  it('never moves focus', () => {
    const input = document.createElement('input')
    const box = document.createElement('div')
    box.append(document.createElement('button'))
    document.body.append(input, box)
    input.focus()
    const prompt = createUpdatePrompt(box)
    prompt.needRefresh()
    prompt.setLessonActive(true)
    prompt.setLessonActive(false)
    expect(document.activeElement).toBe(input)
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
