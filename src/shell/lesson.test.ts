import { describe, expect, it, vi } from 'vitest'
import { isLessonActive, isSessionShown, lessonProgress, onLessonActiveChange, onLessonProgressChange, sessionHeading, setLessonActive, setLessonEnded, setLessonProgress, setQuestionLine, setSessionHeading } from './lesson'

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

describe('session heading', () => {
  it('names the activity, with the question’s own line in place of the subtitle while it has one', () => {
    setSessionHeading({ title: 'At the stage door', subtitle: 'Ankommen' })
    expect(sessionHeading()).toEqual({ title: 'At the stage door', subtitle: 'Ankommen' })
    setQuestionLine('New word')
    expect(sessionHeading()).toEqual({ title: 'At the stage door', subtitle: 'New word' })
    setQuestionLine(null)
    expect(sessionHeading()!.subtitle).toBe('Ankommen')
    setQuestionLine('German → English')
    // A new activity starts without the last question's line.
    setSessionHeading({ title: 'Reviews' })
    expect(sessionHeading()).toEqual({ title: 'Reviews', subtitle: undefined })
  })
})

describe('end screen', () => {
  it('keeps the session screen, with the bar full, until the learner leaves', () => {
    setLessonActive(true)
    setSessionHeading({ title: 'Listening drill' })
    setLessonProgress({ done: 9, total: 10 })
    setQuestionLine('German → English')
    const changes = vi.fn()
    onLessonActiveChange(changes)
    setLessonEnded()
    expect(isLessonActive()).toBe(false)
    expect(isSessionShown()).toBe(true)
    expect(lessonProgress()).toEqual({ done: 10, total: 10 })
    expect(sessionHeading()).toEqual({ title: 'Listening drill', subtitle: undefined })
    expect(changes).toHaveBeenCalled()
    // Leaving the end screen ends the session screen.
    setLessonActive(false)
    expect(isSessionShown()).toBe(false)
    expect(lessonProgress()).toBeNull()
  })

  it('ends with Play again: a new run is active again', () => {
    setLessonActive(true)
    setLessonEnded()
    setLessonActive(true)
    expect(isLessonActive()).toBe(true)
    setLessonActive(false)
    expect(isSessionShown()).toBe(false)
  })
})
