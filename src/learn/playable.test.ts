import { describe, expect, it } from 'vitest'
import { LessonType } from '../content/schema'
import { isPlayable } from './playable'

describe('isPlayable', () => {
  it('plays vocab, grammar and conversation lessons, not stories or scores yet', () => {
    expect(LessonType.options.filter((type) => isPlayable({ type }))).toEqual(['vocab', 'grammar', 'conversation'])
  })
})
