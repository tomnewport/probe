import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { loadContentFile } from './validate'
import type { ConversationNode, Lesson, VocabItem } from './schema'
import { prefixPairs, reachableNodes } from './track-helpers'

// The Kantine track (#191, split out of #63): ordering and paying at the counter, and small talk
// with colleagues, including du and Sie (#6).
const bundle = loadContentFile(fileURLToPath(new URL('../../content/bundle.json', import.meta.url)))
const track = bundle.tracks.find((t) => t.id === 'kantine')!
const lessons = track.lessonIds.map((id) => bundle.lessons.find((l) => l.id === id)!)
const ofType = (type: Lesson['type']) => lessons.filter((l) => l.type === type)
const vocab = new Map(bundle.vocab.map((v) => [v.id, v]))
const conversations = new Map(bundle.conversations.map((c) => [c.id, c]))
const stories = new Map(bundle.stories.map((s) => [s.id, s]))
const audio = new Map(bundle.audio.map((a) => [a.id, a]))
const itemsOf = (id: string): VocabItem[] => lessons.find((l) => l.id === id)!.itemIds.map((i) => vocab.get(i)!)
const vocabItems = ofType('vocab').flatMap((l) => l.itemIds.map((id) => vocab.get(id)!))
// Items written for this track; the rest are reused from Ankommen, Vorsingen and Technik.
const own = vocabItems.filter((v) => /^(vocab|phrase)\.kantine\./.test(v.id))
const treeOf = (lessonId: string) => {
  const lesson = lessons.find((l) => l.id === lessonId)!
  return reachableNodes(conversations, lesson.itemIds[0]).map((id) => conversations.get(id) as ConversationNode)
}

describe('Kantine track', () => {
  it('is the last scenario track, before Grammatik, with Ben and Mira as its cast', () => {
    const ids = bundle.tracks.map((t) => t.id)
    // The plan's order: … Bühne, Vorstellung, Technik, Alltag, Kantine.
    expect(ids.indexOf('kantine')).toBe(ids.indexOf('grammatik') - 1)
    expect(ids.indexOf('kantine')).toBeGreaterThan(ids.indexOf('technik'))
    if (ids.includes('alltag')) expect(ids.indexOf('kantine')).toBe(ids.indexOf('alltag') + 1)
    expect(track.cast).toEqual(['ben', 'mira'])
  })

  it('covers ordering and paying at the counter', () => {
    const de = vocabItems.map((v) => v.de)
    expect(de).toEqual(expect.arrayContaining(['Kantine', 'Theke', 'Tagesgericht', 'Tablett', 'Kasse', 'bar zahlen', 'mit Karte zahlen']))
    expect(de).toEqual(expect.arrayContaining(['Ich hätte gern das Tagesgericht', 'Was macht das', 'Kann ich mit Karte zahlen', 'Ich zahle bar']))
  })

  it('covers colleague small talk, with du and Sie', () => {
    const de = vocabItems.map((v) => v.de)
    expect(de).toEqual(expect.arrayContaining(['Kollege', 'Ensemble', 'Gast', 'duzen', 'siezen', 'das Du anbieten', 'per du sein']))
    expect(de).toEqual(expect.arrayContaining(['Mahlzeit', 'Ist hier noch frei', 'Wollen wir uns duzen', 'Schönen Feierabend']))
  })

  it('reuses the shared words instead of duplicating them', () => {
    const ids = lessons.flatMap((l) => l.itemIds)
    expect(ids).toEqual(expect.arrayContaining(['vocab.technik.tablett', 'vocab.vorsingen.ensemble', 'vocab.gast']))
    const others = bundle.vocab.filter((v) => !own.includes(v))
    for (const v of own) expect(others.filter((o) => o.de === v.de).map((o) => o.id), v.id).toEqual([])
  })

  it('has a vocab list of words and a phrase list', () => {
    const words = vocabItems.filter((v) => v.partOfSpeech !== 'phrase')
    const phrases = vocabItems.filter((v) => v.partOfSpeech === 'phrase')
    expect(words.length).toBeGreaterThanOrEqual(20)
    expect(phrases.length).toBeGreaterThanOrEqual(15)
    for (const id of ['kantine.bestellen.phrasen', 'kantine.smalltalk.phrasen']) {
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

  it('has two conversation trees, at the counter and with Ben; each lesson lists exactly the nodes of one tree, root first', () => {
    const trees = ofType('conversation')
    expect(trees.map((l) => l.id)).toEqual(['kantine.theke.gespraech', 'kantine.ben.gespraech'])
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
  })

  it('has the counter staff, who have no character sheet, order and take payment, cash or card', () => {
    const nodes = treeOf('kantine.theke.gespraech')
    for (const node of nodes) {
      expect(node.speaker, node.id).toBe('Kantine')
      expect(node.characterId, node.id).toBeUndefined()
    }
    const text = nodes.map((n) => n.prompt).join(' ')
    expect(text).toMatch(/Bar oder mit Karte/)
    expect(text).toMatch(/Leider nur bar/)
  })

  it('has Ben switch from Sie to du after offering it, in his own voice', () => {
    const nodes = treeOf('kantine.ben.gespraech')
    for (const node of nodes) expect(node.characterId, node.id).toBe('ben')
    expect(nodes[0].prompt).toMatch(/\bSie\b/)
    expect(nodes.filter((n) => /Wollen wir uns duzen/.test(n.prompt)).length).toBeGreaterThan(0)
    const du = conversations.get('conv.kantine.ben-du')!
    expect(du.prompt).toMatch(/\bdeine?\b/)
    expect(du.prompt).not.toMatch(/\b(Sie|Ihre?)\b/)
  })

  it('has listening items: the menu in Mira’s voice, with prices, and a message from Ben, each with a gloss for every word', () => {
    const listening = ofType('story').flatMap((l) => l.itemIds.map((id) => stories.get(id)!))
    expect(listening.map((s) => s.id)).toEqual(['story.kantine.speiseplan', 'story.kantine.nachricht'])
    expect(audio.get('audio.story.kantine.speiseplan')!.characterId).toBe('mira')
    expect(audio.get('audio.story.kantine.nachricht')!.characterId).toBe('ben')
    // The Kantinen-Kasse minigame (plan) can draw on the menu: each dish is read out with its price.
    expect(stories.get('story.kantine.speiseplan')!.paragraphs.join(' ').match(/\d+,\d\d Euro/g)).toHaveLength(4)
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
