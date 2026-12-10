import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { loadContentFile } from './validate'
import type { ConversationNode, Lesson, VocabItem } from './schema'
import { prefixPairs, reachableNodes } from './track-helpers'

// The Alltag track (#190, split out of #63): travel, housing, and the registration and tax words
// a guest meets, with Herr Berger and Frau Klose as the locals.
const bundle = loadContentFile(fileURLToPath(new URL('../../content/bundle.json', import.meta.url)))
const track = bundle.tracks.find((t) => t.id === 'alltag')!
const lessons = track.lessonIds.map((id) => bundle.lessons.find((l) => l.id === id)!)
const ofType = (type: Lesson['type']) => lessons.filter((l) => l.type === type)
const vocab = new Map(bundle.vocab.map((v) => [v.id, v]))
const conversations = new Map(bundle.conversations.map((c) => [c.id, c]))
const stories = new Map(bundle.stories.map((s) => [s.id, s]))
const audio = new Map(bundle.audio.map((a) => [a.id, a]))
const itemsOf = (id: string): VocabItem[] => lessons.find((l) => l.id === id)!.itemIds.map((i) => vocab.get(i)!)
const vocabItems = ofType('vocab').flatMap((l) => l.itemIds.map((id) => vocab.get(id)!))
// Items written for this track; the rest are reused (Reisekosten, Unterkunft, Schlüssel).
const own = vocabItems.filter((v) => /^(vocab|phrase)\.alltag\./.test(v.id))
const treeOf = (lessonId: string) => {
  const lesson = lessons.find((l) => l.id === lessonId)!
  return reachableNodes(conversations, lesson.itemIds[0]).map((id) => conversations.get(id) as ConversationNode)
}

// Wording that would turn a note into advice: telling the learner what to do or expect.
const ADVICE = /\b(you should|should|must|always|never|make sure|don't|do not|be sure|remember to|recommend|negotiate|insist|have to|need to)\b/i

describe('Alltag track', () => {
  it('follows Technik, before Grammatik, with Herr Berger and Frau Klose as its cast', () => {
    const ids = bundle.tracks.map((t) => t.id)
    // The plan's order: … Bühne, Vorstellung, Technik, Alltag, Kantine.
    expect(ids.indexOf('alltag')).toBe(ids.indexOf('technik') + 1)
    expect(ids.indexOf('alltag')).toBeLessThan(ids.indexOf('grammatik'))
    expect(track.cast).toEqual(['herr-berger', 'frau-klose'])
  })

  it('covers travel, housing, and registration and tax', () => {
    for (const area of ['reise', 'wohnung', 'papiere']) {
      expect(track.lessonIds.filter((id) => id.startsWith(`alltag.${area}.`)).length, area).toBeGreaterThanOrEqual(2)
    }
    const de = vocabItems.map((v) => v.de)
    expect(de).toEqual(expect.arrayContaining(['Hauptbahnhof', 'Zug', 'Gleis', 'Fahrkarte', 'Verspätung', 'umsteigen', 'Straßenbahn', 'Haltestelle']))
    expect(de).toEqual(expect.arrayContaining(['Wohnung', 'Vermieter', 'Miete', 'Nebenkosten', 'Kaution', 'Mietvertrag', 'Schlüssel']))
    expect(de).toEqual(expect.arrayContaining(['Anmeldung', 'Bürgeramt', 'Meldebescheinigung', 'Wohnungsgeberbestätigung', 'Finanzamt', 'Steuer-ID', 'Lohnsteuer', 'Krankenversicherung']))
  })

  it('has a vocab list of words and a phrase list', () => {
    const words = vocabItems.filter((v) => v.partOfSpeech !== 'phrase')
    const phrases = vocabItems.filter((v) => v.partOfSpeech === 'phrase')
    expect(words.length).toBeGreaterThanOrEqual(30)
    expect(phrases.length).toBeGreaterThanOrEqual(10)
    expect(itemsOf('alltag.phrasen').every((v) => v.partOfSpeech === 'phrase')).toBe(true)
  })

  it('labels the admin topics as vocabulary, not advice', () => {
    for (const id of ['alltag.papiere.vocab', 'alltag.papiere.gespraech']) {
      const lesson = lessons.find((l) => l.id === id)!
      expect(lesson.title, id).toMatch(/vocabulary, not advice/)
      expect(lesson.nativeCheck?.notes, id).toMatch(/vocabulary, not advice/)
    }
    expect(track.description).toMatch(/vocabulary, not advice/)
    for (const v of own) expect(v.notes ?? '', v.id).not.toMatch(ADVICE)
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

  it('has three conversation trees, one per area; each lesson lists exactly the nodes of one tree, root first', () => {
    const trees = ofType('conversation')
    expect(trees.map((l) => l.id)).toEqual(['alltag.reise.gespraech', 'alltag.wohnung.gespraech', 'alltag.papiere.gespraech'])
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

  it('has Herr Berger at the tram stop and Frau Klose at the flat, in their own voices, and the KBB for the papers', () => {
    const speakers = { 'alltag.reise.gespraech': ['Herr Berger', 'herr-berger'], 'alltag.wohnung.gespraech': ['Frau Klose', 'frau-klose'] }
    for (const [lessonId, [speaker, characterId]] of Object.entries(speakers)) {
      for (const node of treeOf(lessonId)) {
        expect(node.speaker, node.id).toBe(speaker)
        expect(node.characterId, node.id).toBe(characterId)
      }
    }
    // The KBB already speaks in Ankommen and Vorsingen, so the track adds no unmapped speaker.
    expect(treeOf('alltag.papiere.gespraech').every((n) => n.speaker === 'KBB')).toBe(true)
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
    expect(audio.get('audio.story.alltag.vermieterin')!.characterId).toBe('frau-klose')
  })

  it('notes a native-speaker check on every lesson', () => {
    for (const lesson of lessons) expect(lesson.nativeCheck?.status, lesson.id).toMatch(/^(pending|checked)$/)
  })
})
