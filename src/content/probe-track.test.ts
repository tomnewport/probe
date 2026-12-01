import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { loadContentFile } from './validate'
import type { Lesson, VocabItem } from './schema'
import { reachableNodes } from './track-helpers'

// The Probe track (#62): rehearsal stages, conductor and director instructions, and score references.
const bundle = loadContentFile(fileURLToPath(new URL('../../content/bundle.json', import.meta.url)))
const track = bundle.tracks.find((t) => t.id === 'probe')!
const lessons = track.lessonIds.map((id) => bundle.lessons.find((l) => l.id === id)!)
const lesson = (id: string) => lessons.find((l) => l.id === id)!
const ofType = (type: Lesson['type']) => lessons.filter((l) => l.type === type)
const vocab = new Map(bundle.vocab.map((v) => [v.id, v]))
const conversations = new Map(bundle.conversations.map((c) => [c.id, c]))
const stories = new Map(bundle.stories.map((s) => [s.id, s]))
const audio = new Map(bundle.audio.map((a) => [a.id, a]))
const itemsOf = (id: string): VocabItem[] => lesson(id).itemIds.map((i) => vocab.get(i)!)
const vocabItems = ofType('vocab').flatMap((l) => itemsOf(l.id))
const germanOf = (id: string) => itemsOf(id).map((v) => v.de)

describe('Probe track', () => {
  it('follows Ankommen in the course', () => {
    const ids = bundle.tracks.map((t) => t.id)
    expect(ids.indexOf('probe')).toBe(ids.indexOf('ankommen') + 1)
  })

  it('covers the rehearsal stages, with the BO, KHP, OHP and GP abbreviations as used on the Dispo', () => {
    const stages = itemsOf('probe.ablauf.vocab')
    for (const [abbr, de] of [
      ['KHP', 'Klavierhauptprobe'],
      ['BO', 'Bühnenorchesterprobe'],
      ['OHP', 'Orchesterhauptprobe'],
      ['GP', 'Generalprobe'],
    ]) {
      const item = stages.find((v) => v.de === de)
      expect(item, de).toBeDefined()
      expect(item!.notes, de).toMatch(new RegExp(`^${abbr} on the Dispo:`))
    }
    expect(germanOf('probe.ablauf.vocab')).toEqual(expect.arrayContaining(['musikalische Probe', 'szenische Probe']))
  })

  it('has a conductor phrase list and a director phrase list, each with its own vocab lesson', () => {
    for (const who of ['dirigent', 'regie']) {
      expect(itemsOf(`probe.${who}.vocab`).length).toBeGreaterThanOrEqual(8)
      const phrases = itemsOf(`probe.${who}.phrasen`)
      expect(phrases.length).toBeGreaterThanOrEqual(10)
      for (const v of phrases) expect(v.partOfSpeech, v.id).toBe('phrase')
    }
    expect(germanOf('probe.dirigent.phrasen')).toEqual(expect.arrayContaining(['Nicht schleppen', 'Ich gebe Ihnen den Einsatz']))
    expect(germanOf('probe.regie.phrasen')).toEqual(expect.arrayContaining(['Bleiben Sie im Licht', 'Von der Bühne aus gesehen']))
  })

  it('includes score-reference words and phrases for each kind of anchor', () => {
    expect(germanOf('probe.partitur.vocab')).toEqual(
      expect.arrayContaining(['Takt', 'Ziffer', 'Buchstabe', 'Auftakt', 'Schlag', 'Seite', 'System', 'Ausgabe']),
    )
    expect(germanOf('probe.partitur.striche')).toEqual(expect.arrayContaining(['Strich', 'Fermate', 'Atemzeichen']))
    const refs = germanOf('probe.partitur.phrasen')
    expect(refs.length).toBeGreaterThanOrEqual(10)
    // Anchors vary: bar number, rehearsal figure, rehearsal letter, upbeat, beat, page and system.
    for (const anchor of [/\bTakt \d+/, /\bZiffer \d+/, /\bBuchstabe [A-Z]\b/, /\bAuftakt\b/, /^Auf drei$/, /\bSeite \d+, \w+ System$/]) {
      expect(refs.some((de) => anchor.test(de)), String(anchor)).toBe(true)
    }
  })

  it('gives every noun a plural or a note, and every card a distinct prompt in each direction', () => {
    for (const v of vocabItems.filter((v) => v.partOfSpeech === 'noun')) {
      expect(v.plural ?? v.notes, v.id).toBeDefined()
    }
    // Distinct within the track, and from Ankommen's cards, which a learner meets first.
    const ankommen = bundle.tracks.find((t) => t.id === 'ankommen')!
    const earlier = ankommen.lessonIds
      .map((id) => bundle.lessons.find((l) => l.id === id)!)
      .filter((l) => l.type === 'vocab')
      .flatMap((l) => l.itemIds.map((id) => vocab.get(id)!))
    for (const key of ['de', 'shown'] as const) {
      const values = [...earlier, ...vocabItems].map((v) => (key === 'de' ? v.de : v.en[0]))
      expect(values.filter((x, i) => values.indexOf(x) !== i), key).toEqual([])
    }
  })

  it('leaves final punctuation off phrases and marks phrases, and only phrases, with a phrase. id', () => {
    for (const v of vocabItems) {
      expect(v.partOfSpeech === 'phrase', v.id).toBe(v.id.startsWith('phrase.'))
      if (v.partOfSpeech !== 'phrase') continue
      expect(v.de, v.id).not.toMatch(/[.!?]$/)
      for (const en of v.en) expect(en, v.id).not.toMatch(/[.!?]$/)
    }
  })

  it('has a branching "Which edition?" conversation listing exactly its tree, with model answers', () => {
    const [tree] = ofType('conversation')
    const nodes = reachableNodes(conversations, tree.itemIds[0])
    expect([...tree.itemIds].sort()).toEqual([...nodes].sort())
    expect(conversations.get(tree.itemIds[0])!.replies!.length).toBeGreaterThan(1)
    for (const id of nodes) {
      expect(conversations.get(id)!.translation, id).toBeDefined()
      expect(conversations.get(id)!.modelAnswers.length, id).toBeGreaterThanOrEqual(2)
    }
  })

  it('only has the conductor confirm ("Ja, genau, …") what the learner\'s reply actually said', () => {
    const [tree] = ofType('conversation')
    for (const id of tree.itemIds) {
      for (const reply of conversations.get(id)!.replies ?? []) {
        const confirmed = /^Ja, genau, ([^.]+)\./.exec(conversations.get(reply.next)!.prompt)?.[1]
        if (confirmed) expect(reply.label, `${id} -> ${reply.next}`).toContain(confirmed)
      }
    }
  })

  it('has listening items for the final rehearsals, a musical rehearsal and a staging rehearsal', () => {
    const listening = ofType('story').flatMap((l) => l.itemIds.map((id) => stories.get(id)!))
    expect(listening.map((s) => s.id)).toEqual([
      'story.probe.endproben',
      'story.probe.musikalisch',
      'story.probe.szenisch',
    ])
    for (const story of listening) {
      const clip = audio.get(story.audioId!)
      expect(clip, story.id).toBeDefined()
      expect(clip!.file).toMatch(/^audio\/probe\//)
      expect(clip!.transcript).toBe(story.paragraphs.join(' '))
      expect(story.questions.some((q) => q.kind === 'short'), story.id).toBe(true)
    }
    const finals = stories.get('story.probe.endproben')!.paragraphs.join(' ')
    for (const stage of ['Klavierhauptprobe', 'BO', 'Orchesterhauptprobe', 'Generalprobe']) expect(finals).toContain(stage)
  })

  it('notes a pending native-speaker check on every lesson until someone has reviewed it', () => {
    for (const l of lessons) expect(l.nativeCheck?.status, l.id).toMatch(/^(pending|checked)$/)
  })
})
