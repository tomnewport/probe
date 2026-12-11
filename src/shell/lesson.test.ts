import { describe, expect, it, vi } from 'vitest'
import { lessonProgress, onLessonProgressChange, setLessonActive, setLessonProgress } from './lesson'

describe('lesson progress', () => {
  it('keeps the count reported, clamped, and clears it when the lesson ends', () => {
    const listener = vi.fn()
    onLessonProgressChange(listener)
    setLessonProgress({ done: 2, total: 10 })
    setLessonActive(true)
    // Marking the lesson active (after its first question is shown) keeps the count.
    expect(lessonProgress()).toEqual({ done: 2, total: 10 })
    setLessonProgress({ done: 12, total: 10 })
    expect(lessonProgress()).toEqual({ done: 10, total: 10 })
    setLessonProgress({ done: 1, total: 0 })
    expect(lessonProgress()).toBeNull()
    setLessonProgress({ done: 3, total: 10 })
    setLessonActive(false)
    expect(lessonProgress()).toBeNull()
    expect(listener).toHaveBeenLastCalledWith(null)
  })
})
