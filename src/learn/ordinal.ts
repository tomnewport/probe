/**
 * Numeric and ordinal equivalents for story short answers (#171). A question that asks for an
 * ordinal (`Which floor is the KBB on?`) declares the expected value in its `ordinal` field,
 * and then `2`, `2nd`, `second`, `second floor` and `the 2nd floor` all count as correct
 * alongside its authored answers. Only that question and that value are affected: other
 * numbers, and other questions, still go through the shared `gradeTypedAnswer` rules.
 */
import { gradeTypedAnswer, normaliseAnswer } from './grading'
import type { Matcher } from './typed-answer'

/** An expected ordinal value, and the noun it may be followed by (`floor`). */
export interface OrdinalSpec {
  value: number
  noun?: string
}

const WORDS = [
  'first', 'second', 'third', 'fourth', 'fifth',
  'sixth', 'seventh', 'eighth', 'ninth', 'tenth',
]

/**
 * The ordinal value a normalised answer names, or `undefined` if it is not an ordinal form.
 * Forms: a bare number (`2`); or an optional `the`, then a numeral with any ordinal suffix
 * (`2nd`, even a mistyped `2rd`) or an ordinal word (`second`), then optionally the noun.
 */
export function ordinalValue(input: string, noun?: string): number | undefined {
  const text = normaliseAnswer(input)
  if (/^\d+$/.test(text)) return Number(text)
  const nounPart = noun === undefined ? '' : `(?: ${escape(normaliseAnswer(noun))})?`
  const match = new RegExp(`^(?:the )?(?:(\\d+)(?:st|nd|rd|th)|(${WORDS.join('|')}))${nounPart}$`).exec(text)
  if (match === null) return undefined
  return match[1] !== undefined ? Number(match[1]) : WORDS.indexOf(match[2]) + 1
}

/**
 * A matcher for a question with an expected ordinal: an ordinal form of the right value is
 * correct, one of any other value is wrong (never "almost", since `3nd floor` is a different
 * floor, not a typo), and anything else is graded by the shared rules.
 */
export function ordinalMatcher(spec: OrdinalSpec): Matcher {
  return (input, accepted) => {
    const value = ordinalValue(input, spec.noun)
    if (value !== undefined) return value === spec.value ? 'correct' : 'wrong'
    return gradeTypedAnswer(input, accepted)
  }
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
