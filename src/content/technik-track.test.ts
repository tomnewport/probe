import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { loadContentFile } from './validate'
import type { ConversationNode, Lesson, VocabItem } from './schema'
import { prefixPairs, reachableNodes } from './track-helpers'

// The Technik track (#189, split out of #63): costume fittings (Kostüm), make-up and wigs (Maske)
// and props (Requisite), with Alex where a technician speaks.
const bundle = loadContentFile(fileURLToPath(new URL('../../content/bundle.json', import.meta.url)))
const track = bundle.tracks.find((t) => t.id === 'technik')!
const lessons = track.lessonIds.map((id) => bundle.lessons.find((l) => l.id === id)!)
const ofType = (type: Lesson['type']) => lessons.filter((l) => l.type === type)
const vocab = new Map(bundle.vocab.map((v) => [v.id, v]))
const conversations = new Map(bundle.conversations.map((c) => [c.id, c]))
const stories = new Map(bundle.stories.map((s) => [s.id, s]))
const audio = new Map(bundle.audio.map((a) => [a.id, a]))
const itemsOf = (id: string): VocabItem[] => lessons.find((l) => l.id === id)!.itemIds.map((i) => vocab.get(i)!)
const vocabItems = ofType('vocab').flatMap((l) => l.itemIds.map((id) => vocab.get(id)!))
// Items written for this track; the rest are reused from Ankommen (Anprobe, Maske, Requisit).
const own = vocabItems.filter((v) => /^(vocab|phrase)\.technik\./.test(v.id))
const treeOf = (lessonId: string) => {
  const lesson = lessons.find((l) => l.id === lessonId)!
  return reachableNodes(conversations, lesson.itemIds[0]).map((id) => conversations.get(id) as ConversationNode)
}

describe('Technik track', () => {
  it('sits after the other scenario tracks, before Grammatik, with Alex as its cast', () => {
    const ids = bundle.tracks.map((t) => t.id)
    expect(ids.indexOf('technik')).toBeLessThan(ids.indexOf('grammatik'))
    expect(ids.indexOf('technik')).toBeGreaterThan(ids.indexOf('probe'))
    // The plan's order: … Bühne, Vorstellung, Technik, Alltag, Kantine.
    if (ids.includes('vorstellung')) expect(ids.indexOf('technik')).toBe(ids.indexOf('vorstellung') + 1)
    expect(track.cast).toEqual(['alex'])
  })

  it('covers Kostüm (fittings), Maske and Requisite', () => {
    for (const area of ['kostuem', 'maske', 'requisite']) {
      expect(track.lessonIds.filter((id) => id.startsWith(`technik.${area}.`)).length, area).toBeGreaterThanOrEqual(2)
    }
    const de = vocabItems.map((v) => v.de)
    expect(de).toEqual(expect.arrayContaining(['Anprobe', 'Kostüm', 'Gewandmeister', 'Ankleider', 'Umzug', 'eng', 'weit']))
    expect(de).toEqual(expect.arrayContaining(['Maske', 'Maskenbildner', 'schminken', 'abschminken', 'Perücke', 'Allergie']))
    expect(de).toEqual(expect.arrayContaining(['Requisit', 'Requisite', 'Requisiteur', 'Requisitentisch', 'zerbrechlich']))
  })

  it('has a vocab list of words and a phrase list', () => {
    const words = vocabItems.filter((v) => v.partOfSpeech !== 'phrase')
    const phrases = vocabItems.filter((v) => v.partOfSpeech === 'phrase')
    expect(words.length).toBeGreaterThanOrEqual(20)
    expect(phrases.length).toBeGreaterThanOrEqual(10)
    expect(itemsOf('technik.phrasen').every((v) => v.partOfSpeech === 'phrase')).toBe(true)
  })

  it('gives every noun a plural or a note, and every new card a distinct prompt in each direction', () => {
    for (const v of vocabItems.filter((v) => v.partOfSpeech === 'noun')) expect(v.plural ?? v.notes, v.id).toBeDefined()
    const others = bundle.vocab.filter((v) => !own.includes(v))
    for (const v of own) {
      expect(new Set(v.en).size, v.id).toBe(v.en.length)
      expect(prefixPairs(v.en), v.id).toEqual([])
      expect([...own, ...others].filter((o) => o !== v && o.en[0] === v.en[0]).map((o) => o.id), v.id).toEqual([])
      expect([...own, ...others].filter((o) => o !== v && o.de === v.de).map((o) => o.id), v.id).toEqual([])
    }
  })

  it('leaves final punctuation off phrases, gives each reviewed alternatives, and marks phrases, and only phrases, with a phrase. id', () => {
    for (const v of vocabItems) {
      expect(v.partOfSpeech === 'phrase', v.id).toBe(v.id.startsWith('phrase.'))
      if (v.partOfSpeech !== 'phrase') continue
      expect(v.de, v.id).not.toMatch(/[.!?]$/)
      for (const en of v.en) expect(en, v.id).not.toMatch(/[.!?]$/)
      expect(v.alternatives?.en?.length, v.id).toBeGreaterThan(0)
    }
  })

  it('has three conversation trees, one per department; each lesson lists exactly the nodes of one tree, root first', () => {
    const trees = ofType('conversation')
    expect(trees.map((l) => l.id)).toEqual(['technik.kostuem.anprobe', 'technik.maske.gespraech', 'technik.requisite.gespraech'])
    for (const lesson of trees) {
      const nodes = reachableNodes(conversations, lesson.itemIds[0])
      expect(lesson.itemIds[0], lesson.id).toBe(nodes[0])
      expect([...lesson.itemIds].sort(), lesson.id).toEqual([...nodes].sort())
      expect(nodes.some((id) => (conversations.get(id)!.replies?.length ?? 0) > 1), lesson.id).toBe(true)
      for (const id of nodes) {
        const node = conversations.get(id) as ConversationNode
        expect(node.translation, id).toBeDefined()
        expect(node.modelAnswers.length, id).toBeGreaterThanOrEqual(2)
      }
    }
    expect(treeOf('technik.kostuem.anprobe').every((n) => n.speaker === 'Gewandmeisterin')).toBe(true)
    expect(treeOf('technik.maske.gespraech').every((n) => n.speaker === 'Maskenbildner')).toBe(true)
  })

  it('has Alex, the stage technician, speak at the props handover in their own voice', () => {
    const nodes = treeOf('technik.requisite.gespraech')
    for (const node of nodes) {
      expect(node.speaker, node.id).toBe('Technik')
      expect(node.characterId, node.id).toBe('alex')
    }
    expect(nodes[0].prompt).toMatch(/Alex von der Technik/)
  })

  it('has listening items: stories with TTS audio whose transcript is the story text, and a gloss for every word', () => {
    const listening = ofType('story').flatMap((l) => l.itemIds.map((id) => stories.get(id)!))
    expect(listening.length).toBeGreaterThanOrEqual(2)
    for (const story of listening) {
      const clip = audio.get(story.audioId!)
      expect(clip?.source, story.id).toBe('tts')
      expect(clip!.transcript).toBe(story.paragraphs.join(' '))
      expect(story.questions.some((q) => q.kind === 'short'), story.id).toBe(true)
      for (const q of story.questions.filter((q) => q.kind === 'short')) expect(prefixPairs(q.answers), q.prompt).toEqual([])
      const words = story.paragraphs.join(' ').toLowerCase().match(/\p{L}+(?:-\p{L}+)*/gu)!
      for (const word of words) expect(story.glossary?.[word], `${story.id}: ${word}`).toBeDefined()
    }
  })

  it('notes a native-speaker check on every lesson', () => {
    for (const lesson of lessons) expect(lesson.nativeCheck?.status, lesson.id).toMatch(/^(pending|checked)$/)
  })
})
