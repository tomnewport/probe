import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { loadContentFile } from './validate'
import type { ConversationNode, Lesson, VocabItem } from './schema'
import { prefixPairs, reachableNodes } from './track-helpers'

// The Vorstellung track (#188, split out of #63): show night, from the Inspizient's calls to the
// curtain call and the Abendspielleiter's notes.
const bundle = loadContentFile(fileURLToPath(new URL('../../content/bundle.json', import.meta.url)))
const track = bundle.tracks.find((t) => t.id === 'vorstellung')!
const lessons = track.lessonIds.map((id) => bundle.lessons.find((l) => l.id === id)!)
const ofType = (type: Lesson['type']) => lessons.filter((l) => l.type === type)
const vocab = new Map(bundle.vocab.map((v) => [v.id, v]))
const conversations = new Map(bundle.conversations.map((c) => [c.id, c]))
const stories = new Map(bundle.stories.map((s) => [s.id, s]))
const audio = new Map(bundle.audio.map((a) => [a.id, a]))
const itemsOf = (id: string): VocabItem[] => lessons.find((l) => l.id === id)!.itemIds.map((i) => vocab.get(i)!)
const vocabItems = ofType('vocab').flatMap((l) => l.itemIds.map((id) => vocab.get(id)!))
// Items written for this track; the rest are reused from Probe, Bühne and Wagner.
const own = vocabItems.filter((v) => /^(vocab|phrase)\.vorstellung\./.test(v.id))

describe('Vorstellung track', () => {
  it('sits after Bühne, with Ines and Mira as its cast', () => {
    const ids = bundle.tracks.map((t) => t.id)
    expect(ids.indexOf('vorstellung')).toBe(ids.indexOf('buehne') + 1)
    expect(track.cast).toEqual(['ines', 'mira'])
  })

  it("covers the Inspizient's calls, the Abendspielleiter's notes, curtain calls and toi, toi, toi", () => {
    const de = vocabItems.map((v) => v.de)
    expect(de).toEqual(expect.arrayContaining(['Inspizient', 'Durchsage', 'ausrufen', 'Bitte zur Bühne', 'Sie sind gleich dran']))
    expect(de).toEqual(expect.arrayContaining(['Abendspielleiter', 'Kritik', 'Danke, ich achte darauf']))
    expect(de).toEqual(expect.arrayContaining(['Schlussapplaus', 'Applausordnung', 'sich verbeugen', 'Vorhang', 'Solovorhang']))
    expect(de).toContain('Toi, toi, toi')
  })

  it('reuses the shared stage words instead of duplicating them', () => {
    const ids = lessons.flatMap((l) => l.itemIds)
    expect(ids).toEqual(expect.arrayContaining(['vocab.inspizient', 'vocab.buehne.vorhang', 'vocab.buehne.lautsprecher', 'vocab.buehne.kritik']))
    const others = bundle.vocab.filter((v) => !own.includes(v))
    for (const v of own) expect(others.filter((o) => o.de === v.de).map((o) => o.id), v.id).toEqual([])
  })

  it('has a vocab list of words and a phrase list', () => {
    const words = vocabItems.filter((v) => v.partOfSpeech !== 'phrase')
    const phrases = vocabItems.filter((v) => v.partOfSpeech === 'phrase')
    expect(words.length).toBeGreaterThanOrEqual(20)
    expect(phrases.length).toBeGreaterThanOrEqual(15)
    for (const id of ['vorstellung.durchsagen.phrasen', 'vorstellung.phrasen']) {
      expect(itemsOf(id).every((v) => v.partOfSpeech === 'phrase'), id).toBe(true)
    }
  })

  it('gives every noun a plural or a note, and every new card a distinct prompt in each direction', () => {
    for (const v of vocabItems.filter((v) => v.partOfSpeech === 'noun')) expect(v.plural ?? v.notes, v.id).toBeDefined()
    for (const v of own) {
      expect(new Set(v.en).size, v.id).toBe(v.en.length)
      expect(prefixPairs(v.en), v.id).toEqual([])
      expect(bundle.vocab.filter((o) => o !== v && o.en[0] === v.en[0]).map((o) => o.id), v.id).toEqual([])
      expect(bundle.vocab.filter((o) => o !== v && o.de === v.de).map((o) => o.id), v.id).toEqual([])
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

  it('has two conversation trees, with Ines and with Mira; each lesson lists exactly the nodes of one tree, root first', () => {
    const trees = ofType('conversation')
    expect(trees.map((l) => l.id)).toEqual(['vorstellung.inspizienz.gespraech', 'vorstellung.applaus.gespraech'])
    const speakers: Record<string, string> = { 'vorstellung.inspizienz.gespraech': 'ines', 'vorstellung.applaus.gespraech': 'mira' }
    for (const lesson of trees) {
      const nodes = reachableNodes(conversations, lesson.itemIds[0])
      expect(lesson.itemIds[0], lesson.id).toBe(nodes[0])
      expect([...lesson.itemIds].sort(), lesson.id).toEqual([...nodes].sort())
      expect(nodes.some((id) => (conversations.get(id)!.replies?.length ?? 0) > 1), lesson.id).toBe(true)
      for (const id of nodes) {
        const node = conversations.get(id) as ConversationNode
        expect(node.characterId, id).toBe(speakers[lesson.id])
        expect(node.translation, id).toBeDefined()
        expect(node.modelAnswers.length, id).toBeGreaterThanOrEqual(2)
      }
    }
  })

  it('has listening items: the calls in Ines’s voice and the notes with the curtain-call order, each with a gloss for every word', () => {
    const listening = ofType('story').flatMap((l) => l.itemIds.map((id) => stories.get(id)!))
    expect(listening.map((s) => s.id)).toEqual(['story.vorstellung.durchsagen', 'story.vorstellung.notizen'])
    expect(audio.get('audio.story.vorstellung.durchsagen')!.characterId).toBe('ines')
    // The Applausordnung drill (plan) can draw on this text: the order is read out once.
    expect(stories.get('story.vorstellung.notizen')!.paragraphs.join(' ')).toMatch(/Applausordnung.*Zuerst.*dann.*dann.*Zum Schluss/)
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
