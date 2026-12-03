import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LessonType, type ContentBundle } from '../content/schema'
import { lessonFlow } from './lesson-player'
import { isPlayable } from './playable'

const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../content/bundle.json'), 'utf8')) as ContentBundle

describe('isPlayable', () => {
  it('plays every lesson type, scores included (#158)', () => {
    expect(LessonType.options.filter((type) => isPlayable({ type }))).toEqual(LessonType.options)
    expect(isPlayable({ type: 'score' })).toBe(true)
  })

  it('offers the bundle’s score lessons, each with an excerpt to play (#158)', () => {
    const scores = bundle.lessons.filter((l) => l.type === 'score')
    expect(scores.length).toBeGreaterThan(0)
    for (const lesson of scores) {
      expect(isPlayable(lesson), lesson.id).toBe(true)
      expect(lessonFlow(lesson, bundle).kind, lesson.id).toBe('score')
    }
  })

  it('accepts only lessons in the bundle that the lesson page can play', () => {
    // Keeps isPlayable() and lessonFlow() in step, so Today never points at a lesson with no exercises.
    const playable = bundle.lessons.filter(isPlayable)
    expect(playable.length).toBeGreaterThan(0)
    for (const lesson of playable) expect(lessonFlow(lesson, bundle).kind, lesson.id).not.toBe('unavailable')
  })
})
