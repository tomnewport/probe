import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { loadContentFile } from './validate'

// Checks on the authored grammar track in the real content bundle (#30), beyond what the
// schema enforces for every bundle.
const bundle = loadContentFile(fileURLToPath(new URL('../../content/bundle.json', import.meta.url)))
const track = bundle.tracks.find((t) => t.id === 'grammatik')!
const lessons = track.lessonIds.map((id) => bundle.lessons.find((l) => l.id === id)!)
const patternFor = (id: string) => bundle.grammar.find((g) => g.id === id)!

describe('grammar track content', () => {
  it('starts with the Sie-imperative, polite requests and dative after prepositions', () => {
    expect(track.lessonIds.slice(0, 3)).toEqual([
      'grammatik.sie-imperativ',
      'grammatik.hoefliche-bitten',
      'grammatik.dativ-praepositionen',
    ])
  })

  it('has at least 4 grammar lessons of one pattern each', () => {
    expect(lessons.length).toBeGreaterThanOrEqual(4)
    for (const lesson of lessons) {
      expect(lesson.type).toBe('grammar')
      expect(lesson.itemIds).toHaveLength(1)
      expect(patternFor(lesson.itemIds[0]).explanation).toBeTruthy()
    }
  })

  it('notes a native-speaker check on every lesson', () => {
    for (const lesson of lessons) expect(lesson.nativeCheck, lesson.id).toBeDefined()
  })

  it('accepts each answer with or without its final punctuation', () => {
    for (const lesson of lessons) {
      for (const v of patternFor(lesson.itemIds[0]).variations) {
        for (const answer of v.answers) {
          const bare = answer.replace(/[.!?]$/, '')
          if (bare !== answer) expect(v.answers, `${lesson.id}:${v.id}`).toContain(bare)
        }
        expect(new Set(v.answers).size, `${lesson.id}:${v.id} repeats an answer`).toBe(v.answers.length)
      }
    }
  })

  it('never uses an example sentence as a variation answer', () => {
    for (const lesson of lessons) {
      const pattern = patternFor(lesson.itemIds[0])
      const examples = new Set(pattern.examples.map((e) => e.de.replace(/[.!?]$/, '')))
      for (const v of pattern.variations) {
        for (const answer of v.answers) {
          expect(examples.has(answer.replace(/[.!?]$/, '')), `${lesson.id}:${v.id} repeats an example`).toBe(false)
        }
      }
    }
  })

  it('writes German as sentences: capitalised, with final punctuation on examples and first answers', () => {
    for (const lesson of lessons) {
      const pattern = patternFor(lesson.itemIds[0])
      const sentences = [...pattern.examples.map((e) => e.de), ...pattern.variations.map((v) => v.answers[0])]
      for (const s of sentences) expect(s, lesson.id).toMatch(/^[A-ZÄÖÜ].*[.!?]$/)
    }
  })
})
