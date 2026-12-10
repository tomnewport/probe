import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { loadContentFile } from './validate'
import type { ConversationNode, Lesson, VocabItem } from './schema'
import { prefixPairs, reachableNodes } from './track-helpers'
import { gradeTypedAnswer } from '../learn/grading'

// The Bühne track (#187, split out of #63): stage and orchestra rehearsals (BO, KHP/OHP, GP) on
// stage, with the pit, the monitors, the set, the light and notes from the house.
const bundle = loadContentFile(fileURLToPath(new URL('../../content/bundle.json', import.meta.url)))
const track = bundle.tracks.find((t) => t.id === 'buehne')!
const lessons = track.lessonIds.map((id) => bundle.lessons.find((l) => l.id === id)!)
const ofType = (type: Lesson['type']) => lessons.filter((l) => l.type === type)
const vocab = new Map(bundle.vocab.map((v) => [v.id, v]))
const conversations = new Map(bundle.conversations.map((c) => [c.id, c]))
const stories = new Map(bundle.stories.map((s) => [s.id, s]))
const audio = new Map(bundle.audio.map((a) => [a.id, a]))
const itemsOf = (id: string): VocabItem[] => lessons.find((l) => l.id === id)!.itemIds.map((i) => vocab.get(i)!)
const germanOf = (id: string) => itemsOf(id).map((v) => v.de)
const vocabItems = ofType('vocab').flatMap((l) => l.itemIds.map((id) => vocab.get(id)!))
// Items written for this track; the rest are reused from Probe.
const own = vocabItems.filter((v) => /^(vocab|phrase)\.buehne\./.test(v.id))
const probe = bundle.tracks.find((t) => t.id === 'probe')!
const probeItemIds = new Set(probe.lessonIds.flatMap((id) => bundle.lessons.find((l) => l.id === id)!.itemIds))

describe('Bühne track', () => {
  it('follows Probe (after Vorsingen, when it is there), with Ines, Maestra Vera and Nico as its cast', () => {
    const ids = bundle.tracks.map((t) => t.id)
    const before = ids.includes('vorsingen') ? 'vorsingen' : 'probe'
    expect(ids.indexOf('buehne')).toBe(ids.indexOf(before) + 1)
    expect(track.cast).toEqual(['ines', 'maestra-vera', 'nico'])
  })

  it('reuses the Probe track’s rehearsal-stage words instead of duplicating them', () => {
    for (const id of ['vocab.buehnenorchesterprobe', 'vocab.klavierhauptprobe', 'vocab.orchesterhauptprobe', 'vocab.generalprobe']) {
      expect(itemsOf('buehne.ablauf.vocab').map((v) => v.id), id).toContain(id)
      expect(probeItemIds.has(id), id).toBe(true)
    }
    for (const v of vocabItems.filter((v) => !own.includes(v))) expect(probeItemIds.has(v.id), v.id).toBe(true)
  })

  it('covers the stage rehearsals, the pit and monitors, the set and light, and notes from the house', () => {
    expect(germanOf('buehne.ablauf.vocab')).toEqual(
      expect.arrayContaining(['Bühnenorchesterprobe', 'Klavierhauptprobe', 'Orchesterhauptprobe', 'Generalprobe', 'Hauptprobe']),
    )
    expect(germanOf('buehne.graben.vocab')).toEqual(expect.arrayContaining(['Orchestergraben', 'Monitor', 'Lautsprecher', 'Verzögerung']))
    expect(germanOf('buehne.buehnenbild.vocab')).toEqual(expect.arrayContaining(['Bühnenbild', 'Vorhang', 'Gasse', 'Scheinwerfer', 'Verfolger', 'Umbau']))
    expect(germanOf('buehne.kritik.vocab')).toEqual(expect.arrayContaining(['Kritik', 'Zuschauerraum', 'Regiepult']))
  })

  it('has a vocab list of words, a stage phrase list and a score-reference phrase list', () => {
    const words = vocabItems.filter((v) => v.partOfSpeech !== 'phrase')
    expect(words.length).toBeGreaterThanOrEqual(30)
    for (const id of ['buehne.phrasen', 'buehne.partitur.phrasen']) {
      expect(itemsOf(id).length, id).toBeGreaterThanOrEqual(10)
      expect(itemsOf(id).every((v) => v.partOfSpeech === 'phrase'), id).toBe(true)
    }
    // Score references anchored on a rehearsal figure, a bar, a letter and an upbeat.
    const refs = germanOf('buehne.partitur.phrasen')
    for (const anchor of [/\bZiffer \d+/, /\bTakt \d+/, /\bTakte (vor|nach) /, /\bBuchstabe [A-Z]\b/, /\bAuftakt\b/]) {
      expect(refs.some((de) => anchor.test(de)), String(anchor)).toBe(true)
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

  it('has two conversation trees, the conductor at the BO and the director’s notes; each lesson lists exactly the nodes of one tree, root first', () => {
    const trees = ofType('conversation')
    expect(trees.map((l) => l.id)).toEqual(['buehne.bo.gespraech', 'buehne.kritik.gespraech'])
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
    const speakers = (root: string) => new Set(reachableNodes(conversations, root).map((id) => conversations.get(id)!.characterId))
    expect(speakers('conv.buehne.bo')).toEqual(new Set(['maestra-vera']))
    expect(speakers('conv.buehne.kritik')).toEqual(new Set(['nico']))
    // The conductor's restart is a score reference.
    expect(conversations.get('conv.buehne.bo-weiter')!.prompt).toMatch(/Takte vor Ziffer \d+/)
  })

  it('has listening items: a stage manager’s call and notes from the director, with TTS audio and a gloss for every word', () => {
    const listening = ofType('story').flatMap((l) => l.itemIds.map((id) => stories.get(id)!))
    expect(listening.map((s) => s.id)).toEqual(['story.buehne.vor-der-bo', 'story.buehne.kritik'])
    expect(listening.map((s) => audio.get(s.audioId!)?.characterId)).toEqual(['ines', 'nico'])
    for (const story of listening) {
      const clip = audio.get(story.audioId!)!
      expect(clip.source, story.id).toBe('tts')
      expect(clip.file).toMatch(/^audio\/buehne\//)
      expect(clip.transcript).toBe(story.paragraphs.join(' '))
      expect(story.questions.some((q) => q.kind === 'short'), story.id).toBe(true)
      for (const q of story.questions.filter((q) => q.kind === 'short')) expect(prefixPairs(q.answers), q.prompt).toEqual([])
      const words = story.paragraphs.join(' ').toLowerCase().match(/\p{L}+(?:-\p{L}+)*/gu)!
      for (const word of words) expect(story.glossary?.[word], `${story.id}: ${word}`).toBeDefined()
    }
  })

  it('accepts the story’s own German answers, article included', () => {
    const cases: [string, number, string][] = [
      ['story.buehne.vor-der-bo', 2, 'im Zuschauerraum'],
      ['story.buehne.kritik', 1, 'Klavierhauptprobe'],
      ['story.buehne.kritik', 2, 'einen Meter'],
      ['story.buehne.kritik', 3, '16.30'],
    ]
    for (const [storyId, n, answer] of cases) {
      const story = stories.get(storyId)!
      expect(story.paragraphs.join(' '), `${storyId}: "${answer}"`).toContain(answer)
      expect(gradeTypedAnswer(answer, story.questions[n - 1].answers), `${storyId} question ${n}`).toBe('correct')
    }
  })

  it('notes a native-speaker check on every lesson', () => {
    for (const lesson of lessons) expect(lesson.nativeCheck?.status, lesson.id).toMatch(/^(pending|checked)$/)
  })
})
