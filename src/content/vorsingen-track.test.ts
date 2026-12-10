import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { loadContentFile } from './validate'
import type { ConversationNode, Lesson, VocabItem } from './schema'
import { prefixPairs, reachableNodes } from './track-helpers'

// The Vorsingen track (#186, split out of #63): getting an audition, the audition itself and
// the contract words that follow.
const bundle = loadContentFile(fileURLToPath(new URL('../../content/bundle.json', import.meta.url)))
const track = bundle.tracks.find((t) => t.id === 'vorsingen')!
const lessons = track.lessonIds.map((id) => bundle.lessons.find((l) => l.id === id)!)
const ofType = (type: Lesson['type']) => lessons.filter((l) => l.type === type)
const vocab = new Map(bundle.vocab.map((v) => [v.id, v]))
const conversations = new Map(bundle.conversations.map((c) => [c.id, c]))
const stories = new Map(bundle.stories.map((s) => [s.id, s]))
const audio = new Map(bundle.audio.map((a) => [a.id, a]))
const itemsOf = (id: string): VocabItem[] => lessons.find((l) => l.id === id)!.itemIds.map((i) => vocab.get(i)!)
const vocabItems = ofType('vocab').flatMap((l) => l.itemIds.map((id) => vocab.get(id)!))
// Items written for this track; the rest are reused (Fach, Korrepetitor, Klavierauszug, Vertrag).
const own = vocabItems.filter((v) => /^(vocab|phrase)\.vorsingen\./.test(v.id))

// Wording that would turn a note into advice: telling the learner what to do or expect.
const ADVICE = /\b(you should|should|must|always|never|make sure|don't|do not|be sure|remember to|recommend|negotiate|insist)\b/i

describe('Vorsingen track', () => {
  it('sits after Probe, with Mira and Maestra Vera as its cast', () => {
    const ids = bundle.tracks.map((t) => t.id)
    expect(ids.indexOf('vorsingen')).toBe(ids.indexOf('probe') + 1)
    expect(track.cast).toEqual(['mira', 'maestra-vera'])
  })

  it('covers getting an audition, the audition itself and the contract words', () => {
    for (const area of ['bewerbung', 'termin', 'vorsingen', 'vertrag']) {
      expect(track.lessonIds.some((id) => id.startsWith(`vorsingen.${area}.`)), area).toBe(true)
    }
    const de = vocabItems.map((v) => v.de)
    expect(de).toEqual(expect.arrayContaining(['Vorsingen', 'Vorsingtermin', 'Einladung', 'Operndirektor', 'Fach']))
    expect(de).toEqual(expect.arrayContaining(['Arie', 'sich einsingen', 'vom Blatt singen', 'Dialog', 'Korrepetitor', 'Absage']))
    expect(de).toEqual(expect.arrayContaining(['Vertrag', 'Gastvertrag', 'Gage', 'Abendgage', 'Spielzeit', 'Provision']))
    // The panel's short ending, from the plan's field check.
    expect(de).toEqual(expect.arrayContaining(['Danke, das reicht', 'Wir melden uns bei Ihnen']))
  })

  it('has a vocab list of words and a phrase list', () => {
    const words = vocabItems.filter((v) => v.partOfSpeech !== 'phrase')
    const phrases = vocabItems.filter((v) => v.partOfSpeech === 'phrase')
    expect(words.length).toBeGreaterThanOrEqual(20)
    expect(phrases.length).toBeGreaterThanOrEqual(10)
    expect(itemsOf('vorsingen.phrasen').every((v) => v.partOfSpeech === 'phrase')).toBe(true)
  })

  it('labels the contract and fee words as vocabulary, not advice', () => {
    const contract = lessons.find((l) => l.id === 'vorsingen.vertrag.vocab')!
    expect(contract.title).toMatch(/vocabulary, not advice/)
    expect(contract.nativeCheck?.notes).toMatch(/vocabulary, not advice/)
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

  it('has two conversation trees, phoning the KBB and the panel; each lesson lists exactly the nodes of one tree, root first', () => {
    const trees = ofType('conversation')
    expect(trees.map((l) => l.id)).toEqual(['vorsingen.termin.anruf', 'vorsingen.vorsingen.gespraech'])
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
    expect(conversations.get('conv.vorsingen.anruf')!.speaker).toBe('KBB')
    // The panel is Maestra Vera, in her own voice.
    const panel = reachableNodes(conversations, 'conv.vorsingen.panel').map((id) => conversations.get(id)!)
    for (const node of panel.filter((n) => n.speaker === 'Dirigentin')) expect(node.characterId, node.id).toBe('maestra-vera')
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
