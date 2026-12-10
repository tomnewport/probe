import { describe, expect, it } from 'vitest'
import { gradeTypedAnswer } from './grading'
import { ordinalMatcher, ordinalValue } from './ordinal'

const floor = { value: 2, noun: 'floor' }
const accepted = ['the second floor', 'second floor', '2nd floor']
const grade = ordinalMatcher(floor)

describe('ordinalValue', () => {
  it('reads bare numbers, numerals with a suffix and ordinal words, with an optional the and noun', () => {
    for (const form of ['2', '2nd', 'second', 'Second', 'second floor', 'the second floor', 'the 2nd floor', ' 2ND Floor. ', 'the second']) {
      expect(ordinalValue(form, 'floor'), form).toBe(2)
    }
    expect(ordinalValue('3rd floor', 'floor')).toBe(3)
    expect(ordinalValue('first', 'floor')).toBe(1)
    expect(ordinalValue('10th', 'floor')).toBe(10)
  })

  it('does not read other text, partial matches, other nouns or a bare number with a noun', () => {
    for (const form of ['', 'two', '2 floor', 'floor 2', 'second room', 'the second floor up', 'on the second floor', '22nd-ish', 'sec']) {
      expect(ordinalValue(form, 'floor'), form).toBeUndefined()
    }
    expect(ordinalValue('second floor')).toBeUndefined()
  })
})

describe('ordinalMatcher', () => {
  it('accepts the reported 2 and every listed equivalent for the KBB floor question (#171)', () => {
    for (const answer of ['2', '2nd', 'second', 'second floor', 'the second floor', '2nd floor']) {
      expect(grade(answer, accepted), answer).toBe('correct')
    }
    // Before #171 the shared rules rejected the reported answer.
    expect(gradeTypedAnswer('2', accepted)).toBe('wrong')
  })

  it('keeps other floors wrong, never almost, even one keystroke away', () => {
    for (const answer of ['1', '3', '1st', '3rd floor', '3nd floor', 'third', 'the first floor', '12', '20th']) {
      expect(grade(answer, accepted), answer).toBe('wrong')
    }
  })

  it('leaves non-ordinal answers to the shared rules', () => {
    expect(grade('the secnd floor', accepted)).toBe('almost')
    expect(grade('upstairs', accepted)).toBe('wrong')
    expect(grade('', accepted)).toBe('wrong')
  })

  it('is tied to the question’s value: the same answers are wrong for another ordinal', () => {
    expect(ordinalMatcher({ value: 3, noun: 'floor' })('2', ['the third floor'])).toBe('wrong')
    expect(ordinalMatcher({ value: 3, noun: 'floor' })('3rd', ['the third floor'])).toBe('correct')
  })
})
