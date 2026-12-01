import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { loadContentFile } from './validate'
import type { ConversationNode, Lesson } from './schema'
import { normaliseAnswer } from '../learn/grading'

// The Ankommen track (#61): vocab, phrases, conversation trees and listening items for the first day.
const bundle = loadContentFile(fileURLToPath(new URL('../../content/bundle.json', import.meta.url)))
const track = bundle.tracks.find((t) => t.id === 'ankommen')!
const lessons = track.lessonIds.map((id) => bundle.lessons.find((l) => l.id === id)!)
const ofType = (type: Lesson['type']) => lessons.filter((l) => l.type === type)
const vocab = new Map(bundle.vocab.map((v) => [v.id, v]))
const conversations = new Map(bundle.conversations.map((c) => [c.id, c]))
const stories = new Map(bundle.stories.map((s) => [s.id, s]))
const audio = new Map(bundle.audio.map((a) => [a.id, a]))
const vocabItems = ofType('vocab').flatMap((l) => l.itemIds.map((id) => vocab.get(id)!))

/**
 * Pairs of accepted answers for one item where one is a strict prefix of the other, after
 * normalisation. A typed answer is accepted on the keystroke that matches, so the longer form
 * could never be typed in full: the rest would spill into the next card. The one exception is
 * a longer form that only adds final punctuation (`…Moment` and `…Moment!`, as grammar answers
 * list both): the typed-answer field clears a field holding only `.`, `!`, `?` or spaces, so
 * that punctuation never spills into the next card.
 */
function prefixPairs(answers: readonly string[]): string[] {
  const norm = answers.map(normaliseAnswer)
  const onlyAddsFinalPunctuation = (a: string, b: string) => /^[\s.!?]+$/.test(b.slice(a.length))
  return norm.flatMap((a) =>
    norm.filter((b) => b !== a && b.startsWith(a) && !onlyAddsFinalPunctuation(a, b)).map((b) => `${a} < ${b}`),
  )
}

/** Node ids reachable from `root` through replies, `root` first. */
function reachable(root: string): string[] {
  const seen: string[] = []
  const visit = (id: string) => {
    if (seen.includes(id)) return
    seen.push(id)
    for (const r of conversations.get(id)?.replies ?? []) visit(r.next)
  }
  visit(root)
  return seen
}

describe('Ankommen track', () => {
  it('starts with the stage door and covers the stage door, the Dispo and the KBB', () => {
    expect(track.lessonIds[0]).toBe('ankommen.pfoertner.vocab')
    for (const area of ['pfoertner', 'dispo', 'kbb']) {
      expect(track.lessonIds.some((id) => id.startsWith(`ankommen.${area}.`))).toBe(true)
    }
  })

  it('has a vocab list of words and a phrase list', () => {
    const phrases = vocabItems.filter((v) => v.partOfSpeech === 'phrase' && v.id.startsWith('phrase.'))
    const words = vocabItems.filter((v) => v.partOfSpeech !== 'phrase')
    expect(words.length).toBeGreaterThanOrEqual(20)
    expect(phrases.length).toBeGreaterThanOrEqual(10)
    expect(ofType('vocab').some((l) => l.itemIds.every((id) => id.startsWith('phrase.')))).toBe(true)
  })

  it('gives every noun a plural or a note, and every card a distinct prompt in each direction', () => {
    for (const v of vocabItems.filter((v) => v.partOfSpeech === 'noun')) {
      expect(v.plural ?? v.notes, v.id).toBeDefined()
    }
    const shownEn = vocabItems.map((v) => v.en[0])
    expect(new Set(shownEn).size).toBe(shownEn.length)
    const de = vocabItems.map((v) => v.de)
    expect(new Set(de).size).toBe(de.length)
  })

  it('leaves final punctuation off phrases, so the typed EN→DE answer is accepted as it is typed', () => {
    for (const v of vocabItems.filter((v) => v.partOfSpeech === 'phrase')) {
      expect(v.de, v.id).not.toMatch(/[.!?]$/)
      for (const en of v.en) expect(en, v.id).not.toMatch(/[.!?]$/)
    }
  })

  it('marks phrases, and only phrases, with a phrase. id', () => {
    for (const v of vocabItems) expect(v.partOfSpeech === 'phrase', v.id).toBe(v.id.startsWith('phrase.'))
  })

  it('has no accepted answer that is a prefix of another for the same item, across the bundle', () => {
    for (const v of bundle.vocab) expect(prefixPairs(v.en), v.id).toEqual([])
    for (const story of bundle.stories) {
      for (const q of story.questions.filter((q) => q.kind === 'short')) {
        expect(prefixPairs(q.answers), `${story.id}: ${q.prompt}`).toEqual([])
      }
    }
    for (const pattern of bundle.grammar) {
      for (const v of pattern.variations) expect(prefixPairs(v.answers), `${pattern.id}:${v.id}`).toEqual([])
    }
  })

  it('has at least two conversation trees; each lesson lists exactly the nodes of one tree, root first', () => {
    const trees = ofType('conversation')
    expect(trees.length).toBeGreaterThanOrEqual(2)
    for (const lesson of trees) {
      const nodes = reachable(lesson.itemIds[0])
      expect([...lesson.itemIds].sort(), lesson.id).toEqual([...nodes].sort())
      // A tree branches: some node offers more than one reply.
      expect(nodes.some((id) => (conversations.get(id)!.replies?.length ?? 0) > 1), lesson.id).toBe(true)
      for (const id of nodes) {
        const node = conversations.get(id) as ConversationNode
        expect(node.translation, id).toBeDefined()
        expect(node.modelAnswers.length, id).toBeGreaterThanOrEqual(2)
      }
    }
    // No node belongs to two trees.
    const all = trees.flatMap((l) => l.itemIds)
    expect(new Set(all).size).toBe(all.length)
  })

  it('has listening items: stories with TTS audio whose transcript is the story text', () => {
    const listening = ofType('story').flatMap((l) => l.itemIds.map((id) => stories.get(id)!))
    expect(listening.length).toBeGreaterThanOrEqual(2)
    for (const story of listening) {
      const clip = audio.get(story.audioId!)
      expect(clip, story.id).toBeDefined()
      expect(clip!.transcript).toBe(story.paragraphs.join(' '))
      expect(story.questions.some((q) => q.kind === 'short'), story.id).toBe(true)
    }
  })

  it('notes a native-speaker check on every lesson', () => {
    for (const lesson of lessons) expect(lesson.nativeCheck, lesson.id).toBeDefined()
  })
})
