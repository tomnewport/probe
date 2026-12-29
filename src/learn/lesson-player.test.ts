// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ContentBundle, Lesson } from '../content/schema'
import { openLearnerRepository } from '../learner/idb'
import type { LearnerRepository } from '../learner/repository'
import { DAY_MS } from '../learner/scheduler'
import { mediaManifest } from '../media/media'
import {
  conversationAttempt,
  flashcardAttempt,
  lessonFlow,
  NOT_AVAILABLE,
  playLesson,
  SIGNATURE_DAY_SETTING,
  storyAttempt,
  variationAttempt,
  type LessonContent,
} from './lesson-player'
import type { PlayAudio } from './first-exposure'
import { deEnAnswers } from './vocab-answers'
import { dayNumber } from '../today/goals'
import { SESSION_LOG_SETTING } from '../today/session'

const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../content/bundle.json'), 'utf8')) as ContentBundle
const lessonById = (id: string) => bundle.lessons.find((l) => l.id === id)!
const lessonOfType = (type: Lesson['type']) => bundle.lessons.find((l) => l.type === type)!

// Noon on 1 Dec 2026.
const NOW = new Date(2026, 11, 1, 12).getTime()

const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
}

describe('lessonFlow', () => {
  it('runs flashcards over the lesson’s vocab items, in lesson order', () => {
    const lesson = lessonOfType('vocab')
    const flow = lessonFlow(lesson, bundle)
    expect(flow.kind).toBe('vocab')
    if (flow.kind === 'vocab') expect(flow.items.map((i) => i.id)).toEqual(lesson.itemIds)
  })

  it('runs the pattern-variation lesson for a grammar lesson’s pattern', () => {
    const lesson = lessonOfType('grammar')
    const flow = lessonFlow(lesson, bundle)
    expect(flow).toMatchObject({ kind: 'grammar', pattern: { id: lesson.itemIds[0] } })
  })

  it('runs the conversation tree from a conversation lesson’s first node', () => {
    const lesson = lessonOfType('conversation')
    expect(lessonFlow(lesson, bundle)).toMatchObject({ kind: 'conversation', startId: lesson.itemIds[0] })
  })

  it('runs the story reader over a story lesson’s stories, in lesson order', () => {
    const lesson = lessonOfType('story')
    const flow = lessonFlow(lesson, bundle)
    expect(flow.kind).toBe('story')
    if (flow.kind === 'story') expect(flow.stories.map((s) => s.id)).toEqual(lesson.itemIds)
  })

  it('has no exercises when the lesson’s records are missing, or for score lessons', () => {
    for (const type of ['vocab', 'grammar', 'conversation', 'story', 'score'] as const) {
      expect(lessonFlow({ id: 'x.1', title: 'X', type, itemIds: ['missing'] }, bundle)).toEqual({
        kind: 'unavailable',
        message: NOT_AVAILABLE,
      })
    }
  })
})

describe('answers as attempts', () => {
  const result = (outcome: 'correct' | 'wrong' | 'revealed') => ({ outcome, input: 'x', answer: 'y', responseMs: 1200 })

  it('stores flashcards by direction and first exposure separately, on the card id', () => {
    const typed = {
      kind: 'typed',
      id: 'v.a:en-de',
      itemId: 'v.a',
      direction: 'en-de',
      prompt: 'a',
      accepted: ['b'],
      promptLang: 'en',
      answerLang: 'de',
    } as const
    expect(flashcardAttempt({ card: typed, result: result('correct') }, NOW)).toEqual({
      cardId: 'v.a:en-de',
      attempt: { itemId: 'v.a', exerciseType: 'flashcard-en-de', correct: true, answer: 'x', responseMs: 1200, at: NOW },
    })
    const intro = { kind: 'intro', id: 'v.a:intro', itemId: 'v.a', prompt: 'a', options: ['b'], answer: 'b' } as const
    expect(flashcardAttempt({ card: intro, result: result('wrong') }, NOW)).toMatchObject({
      cardId: 'v.a:intro',
      attempt: { exerciseType: 'first-exposure', correct: false },
    })
  })

  it('stores pattern variations on their variation card', () => {
    const card = { kind: 'variation', id: 'g.p:one', itemId: 'g.p', prompt: 'p', accepted: ['a'] } as const
    expect(variationAttempt({ card, result: result('revealed') }, NOW)).toEqual({
      cardId: 'g.p:one',
      attempt: { itemId: 'g.p', exerciseType: 'pattern-variation', correct: false, answer: 'x', responseMs: 1200, at: NOW },
    })
  })

  it('stores self-graded conversation replies on the node; only Missed is wrong', () => {
    const node = bundle.conversations[0]
    const typed = { kind: 'typed', text: 'Hallo' } as const
    expect(conversationAttempt({ node, reply: typed, grade: 'understood', responseMs: 900 }, NOW)).toEqual({
      cardId: node.id,
      attempt: { itemId: node.id, exerciseType: 'conversation', correct: true, answer: 'Hallo', responseMs: 900, at: NOW },
    })
    const spoken = { kind: 'spoken', audio: new Blob() } as const
    const missed = conversationAttempt({ node, reply: spoken, grade: 'missed', responseMs: 900 }, NOW)
    expect(missed.attempt.correct).toBe(false)
    expect(missed.attempt).not.toHaveProperty('answer')
  })

  it('stores story answers on `<story id>#q<n>`: short by the typed verdict, open unless Missed', () => {
    const story = bundle.stories[0]
    const short = { kind: 'short', story, index: 0, question: story.questions[0], result: result('correct') } as const
    expect(storyAttempt(short, NOW)).toEqual({
      itemId: `${story.id}#q1`,
      exerciseType: 'story-short',
      correct: true,
      answer: 'x',
      responseMs: 1200,
      at: NOW,
    })
    expect(storyAttempt({ ...short, result: result('revealed') }, NOW).correct).toBe(false)
    const open = { kind: 'open', story, index: 2, question: story.questions[2], text: 'An answer.', grade: 'understood', responseMs: 5000 } as const
    expect(storyAttempt(open, NOW)).toEqual({
      itemId: `${story.id}#q3`,
      exerciseType: 'story-open',
      correct: true,
      answer: 'An answer.',
      responseMs: 5000,
      at: NOW,
    })
    expect(storyAttempt({ ...open, grade: 'missed' }, NOW).correct).toBe(false)
  })
})

describe('playLesson', () => {
  let repo: LearnerRepository
  let root: HTMLElement
  let n = 0
  beforeEach(async () => {
    document.body.innerHTML = '<div id="lesson"></div>'
    root = document.getElementById('lesson')!
    repo = await openLearnerRepository({ factory: new IDBFactory(), now: () => NOW, newId: () => `id-${++n}` })
  })

  const input = () => root.querySelector('input') as HTMLInputElement
  const prompt = () => root.querySelector('.flashcards-prompt')?.textContent ?? ''
  /** Types an answer a key at a time, stopping once it is accepted (before any final punctuation). */
  const type = (text: string) => {
    const field = input()
    for (const ch of text) {
      if (!field.isConnected || field.readOnly) return
      field.value += ch
      field.dispatchEvent(new Event('input', { bubbles: true }))
    }
  }
  const buttonNamed = (name: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)!

  // A small vocab lesson: one item the learner has seen, one they haven't.
  const vocabContent = (): LessonContent => ({
    ...bundle,
    tracks: [{ id: 't', title: 'Track', lessonIds: ['t.words', 't.next'] }],
    lessons: [
      { id: 't.words', title: 'Words', type: 'vocab', itemIds: ['vocab.pfoertner', 'vocab.probe'] },
      { id: 't.next', title: 'Next', type: 'grammar', itemIds: [bundle.grammar[0].id] },
    ],
  })
  const item = (id: string) => bundle.vocab.find((v) => v.id === id)!
  const german = (id: string) => {
    const v = item(id)
    return v.article ? `${v.article} ${v.de}` : v.de
  }
  /** Answers the card on screen: right, or with "I don't know" then Continue. */
  const answerVocab = (right: boolean) => {
    const v = bundle.vocab.find((i) => prompt() === german(i.id) || prompt() === deEnAnswers(i)[0])!
    if (root.querySelector('.multiple-choice-option')) {
      buttonNamed(v.en[0]).click()
      buttonNamed('Continue')?.click()
      return
    }
    if (!right) {
      buttonNamed("I don't know").click()
      buttonNamed('Continue').click()
      return
    }
    type(prompt() === german(v.id) ? deEnAnswers(v)[0] : german(v.id))
    buttonNamed('Continue')?.click()
  }

  it('keeps a correct compound on its first-exposure card until Continue', async () => {
    const content = vocabContent()
    content.lessons[0].itemIds = ['vocab.probebuehne']
    const session = playLesson({ root, lesson: content.lessons[0], content, repo, now: () => NOW, playAudio: () => {} })
    await session.ready

    expect(prompt()).toBe('die Probebühne')
    expect(root.querySelector('.word-part')).toBeNull()
    buttonNamed('rehearsal stage').click()
    expect(input()).toBeNull()
    expect(root.querySelector('.word-part')).toBeNull()
    buttonNamed('Continue').click()
    expect(input()).not.toBeNull()
    expect(root.querySelector('.word-part')).toBeNull()
    session.dispose()
  })

  it('runs a vocab lesson: first exposure for unseen items, then typed cards both ways; saves and schedules every answer', async () => {
    await repo.addAttempt({ itemId: 'vocab.pfoertner', exerciseType: 'listening', correct: true, responseMs: 1, at: NOW - DAY_MS })
    await repo.putProgress({ id: 't.words', status: 'started' })
    const rewards = { chord: vi.fn(), pulse: vi.fn() }
    const onComplete = vi.fn()
    const session = playLesson({ root, lesson: vocabContent().lessons[0], content: vocabContent(), repo, now: () => NOW, rewards, onComplete, playAudio: () => {} })
    await session.ready
    // Only the unseen item is introduced.
    expect(root.querySelector('.flashcards-direction')?.textContent).toBe('New word')
    expect(prompt()).toBe(german('vocab.probe'))
    answerVocab(true)
    expect(prompt()).toBe(german('vocab.pfoertner'))
    answerVocab(false) // pfoertner DE→EN, missed and requeued
    while (root.querySelector('input')) answerVocab(true)
    await session.finished

    const attempts = await repo.listAttempts({ from: NOW - 1 })
    expect(attempts.map((a) => [a.cardId, a.exerciseType, a.correct])).toEqual([
      ['vocab.probe:intro', 'first-exposure', true],
      ['vocab.pfoertner:de-en', 'flashcard-de-en', false],
      ['vocab.probe:de-en', 'flashcard-de-en', true],
      ['vocab.pfoertner:en-de', 'flashcard-en-de', true],
      ['vocab.probe:en-de', 'flashcard-en-de', true],
      ['vocab.pfoertner:de-en', 'flashcard-de-en', true],
    ])
    // Typed cards are scheduled for later; first exposure isn't.
    expect((await repo.listReviews()).map((r) => r.id).sort()).toEqual([
      'vocab.pfoertner:de-en',
      'vocab.pfoertner:en-de',
      'vocab.probe:de-en',
      'vocab.probe:en-de',
    ])
    expect((await repo.getReview('vocab.probe:de-en'))?.due).toBe(NOW + DAY_MS)
    expect(await repo.listDueReviews(NOW)).toEqual([])

    // Completed, and the checkpoint shows the lesson's result and today's session with Continue.
    expect(await repo.getProgress('t.words')).toMatchObject({ status: 'completed', completedAt: NOW })
    const heading = root.querySelector('.checkpoint h2') as HTMLElement
    expect(heading.textContent).toBe('Lesson complete')
    expect(document.activeElement).toBe(heading)
    expect(onComplete).toHaveBeenCalledWith(heading)
    expect(root.querySelector('.checkpoint-result')?.textContent).toMatch(/^5 of 6 right · /)
    // Back to Today, or straight on to the next step.
    expect([...root.querySelectorAll('.checkpoint a')].map((a) => a.className)).toEqual(['session-continue', 'session-end-again'])
    expect(rewards.chord).toHaveBeenCalledOnce()
  })

  it('keeps the first completion time when a lesson is repeated', async () => {
    await repo.putProgress({ id: 't.words', status: 'completed', completedAt: NOW - DAY_MS })
    await repo.addAttempt({ itemId: 'vocab.pfoertner', exerciseType: 'x', correct: true, responseMs: 1, at: 0 })
    await repo.addAttempt({ itemId: 'vocab.probe', exerciseType: 'x', correct: true, responseMs: 1, at: 0 })
    const session = playLesson({ root, lesson: vocabContent().lessons[0], content: vocabContent(), repo, now: () => NOW })
    await session.ready
    while (root.querySelector('input')) answerVocab(true)
    await session.finished
    expect(await repo.getProgress('t.words')).toMatchObject({ status: 'completed', completedAt: NOW - DAY_MS })
  })

  it('unlocks the module picture on its last lesson, without awarding it again on a replay', async () => {
    const content = vocabContent()
    for (const id of ['vocab.pfoertner', 'vocab.probe']) {
      await repo.addAttempt({ itemId: id, exerciseType: 'listening', correct: true, responseMs: 1, at: 0 })
    }
    await repo.putProgress({ id: 't.next', status: 'completed', completedAt: NOW - DAY_MS })
    const opts = { root, lesson: content.lessons[0], content, repo, now: () => NOW }
    const first = playLesson(opts)
    await first.ready
    while (root.querySelector('input')) answerVocab(true)
    await first.finished
    expect(root.querySelector('.module-pictures h3')?.textContent).toBe('Picture unlocked')
    expect(root.querySelector('.module-picture h4')?.textContent).toBe('Track')
    expect(await repo.getSetting('module-picture.t')).toBe(true)
    first.dispose()
    const again = playLesson(opts)
    await again.ready
    while (root.querySelector('input')) answerVocab(true)
    await again.finished
    expect(root.querySelector('.module-pictures')).toBeNull()
    expect(await repo.getSetting('module-picture.t')).toBe(true)
  })

  it('runs a grammar lesson’s pattern variations and saves each on its variation card', async () => {
    const lesson = lessonOfType('grammar')
    const pattern = bundle.grammar.find((g) => g.id === lesson.itemIds[0])!
    const session = playLesson({ root, lesson, content: bundle, repo, now: () => NOW })
    await session.ready
    buttonNamed('Start variations').click()
    while (root.querySelector('input')) type(pattern.variations.find((v) => v.prompt === prompt())!.answers[0])
    await session.finished
    const attempts = await repo.listAttempts()
    expect(attempts.map((a) => a.cardId)).toEqual(pattern.variations.map((v) => `${pattern.id}:${v.id}`))
    expect(attempts.every((a) => a.exerciseType === 'pattern-variation' && a.correct)).toBe(true)
    expect(await repo.listReviews()).toHaveLength(pattern.variations.length)
    expect(root.querySelector('.checkpoint h2')?.textContent).toBe('Lesson complete')
    expect(await repo.getProgress(lesson.id)).toMatchObject({ status: 'completed' })
  })

  it('runs a conversation lesson with self-grading and saves each graded reply', async () => {
    const lesson = lessonOfType('conversation')
    const playPrompt = Object.assign(async () => {}, { stop: vi.fn() })
    const session = playLesson({ root, lesson, content: bundle, repo, now: () => NOW, playPrompt })
    await session.ready
    expect(root.querySelector('.conversation-prompt')?.textContent).toBe(bundle.conversations.find((c) => c.id === lesson.itemIds[0])!.prompt)
    const asked: string[] = []
    while (root.querySelector('.conversation-reply')) {
      asked.push(root.querySelector('.conversation-prompt')!.textContent!)
      root.querySelector<HTMLTextAreaElement>('.conversation-reply textarea')!.value = 'Ja'
      root.querySelector<HTMLFormElement>('.conversation-reply')!.requestSubmit()
      buttonNamed('Understood').click()
      root.querySelector<HTMLButtonElement>('.conversation-branch')?.click()
      await settle()
    }
    await session.finished
    const attempts = await repo.listAttempts()
    expect(attempts).toHaveLength(asked.length)
    expect(attempts.every((a) => a.exerciseType === 'conversation' && a.correct && a.answer === 'Ja')).toBe(true)
    expect(attempts[0].cardId).toBe(lesson.itemIds[0])
    expect(root.querySelector('.checkpoint h2')?.textContent).toBe('Lesson complete')
  })

  it('runs a story lesson: saves each answer as an attempt (not a review), then completes with the checkpoint', async () => {
    // Fixture content, so the test doesn't depend on the published stories.
    const content: LessonContent = {
      ...bundle,
      tracks: [{ id: 't', title: 'Track', lessonIds: ['t.story'] }],
      lessons: [{ id: 't.story', title: 'Reading', type: 'story', itemIds: ['story.test'] }],
      stories: [
        {
          id: 'story.test',
          title: 'Ein Test',
          paragraphs: ['Die Probe ist um zehn.'],
          glossary: { probe: 'rehearsal' },
          questions: [
            { prompt: 'When is the rehearsal?', kind: 'short', answers: ['at ten', 'ten'] },
            { prompt: 'Say what happens.', kind: 'open', answers: ['There is a rehearsal at ten.', 'The rehearsal is at ten.'] },
          ],
        },
      ],
    }
    const playPrompt = Object.assign(vi.fn(() => Promise.resolve()), { stop: vi.fn() })
    const session = playLesson({ root, lesson: content.lessons[0], content, repo, now: () => NOW, playPrompt })
    await session.ready
    expect(root.querySelector('.story-title')?.textContent).toBe('Ein Test')
    buttonNamed('Probe').click()
    expect(root.querySelector('.story-gloss')?.textContent).toBe('Probe: rehearsal')
    buttonNamed('Listen').click()
    expect(playPrompt).toHaveBeenCalledWith({ audioId: undefined, text: 'Die Probe ist um zehn.' })

    type('at ten')
    buttonNamed('Continue').click()
    root.querySelector('textarea')!.value = 'It is at ten.'
    root.querySelector('form')!.requestSubmit()
    buttonNamed('Natural').click()
    await session.finished

    const attempts = await repo.listAttempts()
    expect(attempts.map((a) => [a.itemId, a.exerciseType, a.correct, a.answer])).toEqual([
      ['story.test#q1', 'story-short', true, 'at ten'],
      ['story.test#q2', 'story-open', true, 'It is at ten.'],
    ])
    expect(await repo.listReviews()).toEqual([])
    expect(await repo.getProgress('t.story')).toMatchObject({ status: 'completed', completedAt: NOW })
    expect(root.querySelector('.checkpoint h2')?.textContent).toBe('Lesson complete')
  })

  it('keeps answers already saved when the learner leaves mid-lesson, and the lesson stays started', async () => {
    await repo.putProgress({ id: 't.words', status: 'started' })
    const playAudio = Object.assign(() => Promise.resolve(), { stop: vi.fn() })
    const session = playLesson({ root, lesson: vocabContent().lessons[0], content: vocabContent(), repo, now: () => NOW, playAudio })
    await session.ready
    answerVocab(true) // both items are new: two first-exposure cards
    answerVocab(true)
    answerVocab(true) // first typed card
    session.dispose()
    expect(playAudio.stop).toHaveBeenCalled()
    await settle()
    expect((await repo.listAttempts()).map((a) => a.cardId)).toEqual(['vocab.pfoertner:intro', 'vocab.probe:intro', 'vocab.pfoertner:de-en'])
    expect(await repo.getReview('vocab.pfoertner:de-en')).toBeDefined()
    expect(await repo.getProgress('t.words')).toMatchObject({ status: 'started' })
  })

  const scene = (de: string) => ({
    characters: [{ characterId: 'karl', pose: 'neutral' as const }],
    lines: [{ characterId: 'karl', de, en: 'English' }],
  })
  const sceneLine = () => root.querySelector('.scene-line')?.textContent

  it('shows a lesson’s scene before its exercises, then runs them as before', async () => {
    const content = vocabContent()
    content.lessons[0] = { ...content.lessons[0], scene: scene('Guten Morgen!') }
    const playLine = vi.fn<PlayAudio>()
    const session = playLesson({ root, lesson: content.lessons[0], content, repo, now: () => NOW, playAudio: () => {}, playLine, reducedMotion: true })
    await session.ready
    expect(sceneLine()).toBe('Guten Morgen!')
    expect(root.querySelector('.flashcards')).toBeNull()
    await settle()
    expect(playLine).toHaveBeenCalledWith({ audioId: undefined, text: 'Guten Morgen!' })
    buttonNamed('Continue').click()
    await settle()
    expect(root.querySelector('.scene')).toBeNull()
    expect(root.querySelector('.flashcards-direction')?.textContent).toBe('New word')
    // The scene is not an answer.
    expect(await repo.listAttempts()).toEqual([])
  })

  it('goes straight to the exercises when the scene is skipped', async () => {
    const content = vocabContent()
    content.lessons[0] = { ...content.lessons[0], scene: scene('Hallo!') }
    const session = playLesson({ root, lesson: content.lessons[0], content, repo, playAudio: () => {}, playLine: vi.fn<PlayAudio>(), reducedMotion: true })
    await session.ready
    buttonNamed('Skip scene').click()
    await settle()
    expect(root.querySelector('.flashcards-direction')?.textContent).toBe('New word')
  })

  it('keeps scene lines silent when sound is off', async () => {
    const content = vocabContent()
    content.lessons[0] = { ...content.lessons[0], scene: scene('Hallo!') }
    const playLine = vi.fn<PlayAudio>()
    const session = playLesson({ root, lesson: content.lessons[0], content, repo, playLine, soundOn: () => false, reducedMotion: true })
    await session.ready
    await settle()
    expect(playLine).not.toHaveBeenCalled()
  })

  it('stops the scene and never starts the exercises when the learner leaves mid-scene', async () => {
    const content = vocabContent()
    content.lessons[0] = { ...content.lessons[0], scene: scene('Hallo!') }
    const playLine = Object.assign(vi.fn<PlayAudio>(), { stop: vi.fn() })
    const session = playLesson({ root, lesson: content.lessons[0], content, repo, playAudio: () => {}, playLine, reducedMotion: true })
    await session.ready
    playLine.stop.mockClear()
    session.dispose()
    await settle()
    expect(playLine.stop).toHaveBeenCalled()
    expect(root.querySelector('.scene')).toBeNull()
    expect(root.querySelector('.flashcards')).toBeNull()
  })

  it('shows a grammar pattern’s scene before its lesson, after the lesson’s own', async () => {
    const lesson = { ...lessonOfType('grammar'), scene: scene('Erst die Stunde.') }
    const content = { ...bundle, grammar: bundle.grammar.map((g) => (g.id === lesson.itemIds[0] ? { ...g, scene: scene('Dann das Muster.') } : g)) }
    const session = playLesson({ root, lesson, content, repo, playLine: vi.fn<PlayAudio>(), reducedMotion: true })
    await session.ready
    expect(sceneLine()).toBe('Erst die Stunde.')
    buttonNamed('Continue').click()
    await settle()
    expect(sceneLine()).toBe('Dann das Muster.')
    expect(document.activeElement).toBe(buttonNamed('Continue'))
    buttonNamed('Continue').click()
    await settle()
    expect(buttonNamed('Start variations')).toBeDefined()
  })

  it('shows a conversation prompt’s scene before that prompt', async () => {
    const lesson = lessonOfType('conversation')
    const startId = lesson.itemIds[0]
    const content = { ...bundle, conversations: bundle.conversations.map((c) => (c.id === startId ? { ...c, scene: scene('Moment, bitte.') } : c)) }
    const playPrompt = Object.assign(vi.fn(async () => {}), { stop: vi.fn() })
    const session = playLesson({ root, lesson, content, repo, playPrompt, playLine: vi.fn<PlayAudio>(), reducedMotion: true })
    await session.ready
    expect(sceneLine()).toBe('Moment, bitte.')
    expect(root.querySelector('.conversation-prompt')).toBeNull()
    expect(playPrompt).not.toHaveBeenCalled()
    buttonNamed('Continue').click()
    await settle()
    expect(root.querySelector('.scene')).toBeNull()
    expect(root.querySelector('.conversation-prompt')?.textContent).toBe(content.conversations.find((c) => c.id === startId)!.prompt)
  })

  it('plays the example scene in Ankommen: Karl greets Mira at the stage door', () => {
    const lesson = lessonById('ankommen.pfoertner.vocab')
    expect(lesson.scene?.characters.map((c) => c.characterId)).toEqual(['karl', 'mira'])
    expect(new Set(lesson.scene?.lines.map((l) => l.characterId))).toEqual(new Set(['karl', 'mira']))
    expect(lesson.nativeCheck?.status).toBe('pending')
    expect(lesson.nativeCheck?.notes).toMatch(/scene/)
  })

  it('picks the lesson’s character media at start and prefetches it once the first exercise is on screen', async () => {
    const picked = { hostId: 'karl', scenes: { triumphant: 'scene-1' }, ids: ['reaction-karl-teaching-001', 'scene-1'] }
    const media = { pick: vi.fn(() => picked), prefetch: vi.fn() }
    const lesson = vocabContent().lessons[0]
    const session = playLesson({ root, lesson, content: vocabContent(), repo, now: () => NOW, playAudio: () => {}, media })
    expect(media.pick).toHaveBeenCalledWith(lesson, { cast: undefined })
    expect(session.media).toBe(picked)
    expect(media.prefetch).not.toHaveBeenCalled()
    await session.ready
    expect(input() ?? root.querySelector('.multiple-choice-option')).not.toBeNull()
    await settle()
    expect(media.prefetch).toHaveBeenCalledOnce()
    expect(media.prefetch).toHaveBeenCalledWith(picked.ids)
    session.dispose()
  })

  it('picks and prefetches media for a story lesson, which has a player since the story reader (#32)', async () => {
    const picked = { hostId: 'karl', scenes: { triumphant: 'scene-1' }, ids: ['scene-1'] }
    const media = { pick: vi.fn(() => picked), prefetch: vi.fn() }
    const lesson = lessonOfType('story')
    const session = playLesson({ root, lesson, content: bundle, repo, now: () => NOW, playAudio: () => {}, media })
    expect(session.flow.kind).toBe('story')
    const cast = bundle.tracks.find((t) => t.lessonIds.includes(lesson.id))?.cast
    expect(media.pick).toHaveBeenCalledWith(lesson, { cast })
    await session.ready
    await settle()
    expect(media.prefetch).toHaveBeenCalledWith(picked.ids)
    session.dispose()
  })

  it('neither picks nor prefetches media for a lesson without exercises, and a failing prefetch changes nothing', async () => {
    const media = { pick: vi.fn(), prefetch: vi.fn() }
    // A score lesson whose excerpt is missing has no player: it shows "not available".
    const noPlayer: Lesson = { id: 'x.score', title: 'X', type: 'score', itemIds: ['missing'] }
    const unavailable = playLesson({ root, lesson: noPlayer, content: bundle, repo, media })
    expect(unavailable.flow.kind).toBe('unavailable')
    await unavailable.ready
    await settle()
    expect(root.textContent).toContain(NOT_AVAILABLE)
    expect(media.pick).not.toHaveBeenCalled()
    expect(media.prefetch).not.toHaveBeenCalled()
    unavailable.dispose()
    root.replaceChildren()

    const failing = {
      pick: () => ({ hostId: 'karl', scenes: { triumphant: 's' }, ids: ['s'] }),
      prefetch: vi.fn(() => {
        throw new Error('offline')
      }),
    }
    const session = playLesson({ root, lesson: vocabContent().lessons[0], content: vocabContent(), repo, now: () => NOW, playAudio: () => {}, media: failing })
    await session.ready
    await settle()
    expect(failing.prefetch).toHaveBeenCalledOnce()
    expect(root.textContent).not.toContain(NOT_AVAILABLE)
    session.dispose()
  })

  describe('checkpoint reward (#109)', () => {
    const TRIUMPHANT = 'stage-door-karl-vera-001'
    const COMEDIC = 'dinner-berger-karl-001'
    const castContent = (): LessonContent => {
      const c = vocabContent()
      return {
        ...c,
        tracks: [{ ...c.tracks[0], cast: ['karl', 'mira'] }],
        lines: [
          { id: 'line.reward.karl', speaker: 'Pförtner', characterId: 'karl', de: 'Na bitte!', en: 'There you go!', reward: true },
          { id: 'line.reward.mira', speaker: 'Mira', characterId: 'mira', de: 'Super!', en: 'Great!', reward: true },
        ],
      }
    }
    const fakeMedia = () => {
      const released: string[] = []
      return {
        released,
        pick: vi.fn(() => ({ hostId: 'karl', scenes: { triumphant: TRIUMPHANT, comedic: COMEDIC }, ids: [TRIUMPHANT, COMEDIC] })),
        prefetch: vi.fn(),
        played: vi.fn(),
        resolve: vi.fn(async (id: string) => ({
          entry: mediaManifest.entries.find((e) => e.id === id)!,
          src: `blob:${id}`,
          poster: `/probe/${id}.webp`,
          release: () => released.push(id),
        })),
      }
    }
    const cast = Promise.resolve([{ characterId: 'karl', images: { poses: { reward: { src: 'characters/karl-reward.webp?v=1', alt: 'Karl, reward pose' } } } }] as never)
    const finish = async (misses: number) => {
      const media = fakeMedia()
      const rewards = { chord: vi.fn(), pulse: vi.fn(), line: vi.fn(), stop: vi.fn() }
      const lesson = castContent().lessons[0]
      const session = playLesson({ root, lesson, content: castContent(), repo, now: () => NOW, playAudio: () => {}, media, rewards, cast, base: '/probe/', reducedMotion: false, random: () => 0 })
      await session.ready
      answerVocab(true)
      answerVocab(true)
      for (let i = 0; i < misses; i++) answerVocab(false)
      while (root.querySelector('input')) answerVocab(true)
      await session.finished
      return { media, rewards, session, lesson }
    }

    it('picks the scenes with the track’s cast at lesson start', async () => {
      const { media, lesson, session } = await finish(0)
      expect(media.pick).toHaveBeenCalledWith(lesson, { cast: ['karl', 'mira'] })
      session.dispose()
    })

    it('plays the triumphant scene under the heading after a good lesson, and speaks a reward line', async () => {
      const { media, rewards, session } = await finish(0)
      const card = root.querySelector<HTMLElement>('.checkpoint h2 + .checkpoint-reward')!
      expect(card).not.toBeNull()
      await vi.waitFor(() => expect(card.querySelector('video')).not.toBeNull())
      expect(card.dataset.scene).toBe(TRIUMPHANT)
      expect(media.resolve).toHaveBeenCalledWith(TRIUMPHANT)
      expect(media.played).toHaveBeenCalledWith(TRIUMPHANT)
      // The rest of the checkpoint is there regardless.
      expect(root.querySelector('.checkpoint .session-continue')).not.toBeNull()
      expect(document.activeElement).toBe(root.querySelector('.checkpoint h2'))
      // A line by one of the scene's characters (Karl or Maestra Vera): Karl's.
      expect(rewards.line).toHaveBeenCalledWith({ audioId: undefined, text: 'Na bitte!' })
      expect(rewards.chord).toHaveBeenCalledOnce()

      // Tapping skips the reward and stops the line; leaving frees the scene.
      card.click()
      expect(rewards.stop).toHaveBeenCalledOnce()
      session.dispose()
      expect(media.released).toEqual([TRIUMPHANT])
    })

    it('plays the comedic scene when under 80% was right first time', async () => {
      const { media, session } = await finish(2)
      const card = root.querySelector<HTMLElement>('.checkpoint-reward')!
      await vi.waitFor(() => expect(card.querySelector('video')).not.toBeNull())
      expect(card.dataset.scene).toBe(COMEDIC)
      expect(media.played).toHaveBeenCalledWith(COMEDIC)
      session.dispose()
    })

    it('judges a non-final story lesson’s mood by its answers: comedic when it went badly, triumphant when it went well', async () => {
      const storyContent = (): LessonContent => ({
        ...castContent(),
        tracks: [{ id: 't', title: 'Track', lessonIds: ['t.story', 't.words'], cast: ['karl', 'mira'] }],
        lessons: [{ id: 't.story', title: 'Reading', type: 'story', itemIds: ['story.test'] }, vocabContent().lessons[0]],
        stories: [
          {
            id: 'story.test',
            title: 'Ein Test',
            paragraphs: ['Die Probe ist um zehn.'],
            glossary: {},
            questions: [
              { prompt: 'When is the rehearsal?', kind: 'open', answers: ['It is at ten.', 'At ten.'] },
              { prompt: 'Where is it?', kind: 'open', answers: ['It is on stage.', 'On stage.'] },
            ],
          },
        ],
      })
      const playStory = async (grade: 'Missed' | 'Natural') => {
        const media = fakeMedia()
        const content = storyContent()
        const session = playLesson({ root, lesson: content.lessons[0], content, repo, now: () => NOW, playPrompt: Object.assign(() => Promise.resolve(), { stop: vi.fn() }), media, cast, base: '/probe/', reducedMotion: false })
        await session.ready
        while (root.querySelector('textarea')) {
          root.querySelector('textarea')!.value = 'Keine Ahnung.'
          root.querySelector('form')!.requestSubmit()
          buttonNamed(grade).click()
        }
        await session.finished
        const card = root.querySelector<HTMLElement>('.checkpoint-reward')!
        await vi.waitFor(() => expect(card.querySelector('video')).not.toBeNull())
        session.dispose()
        root.replaceChildren()
        return card.dataset.scene
      }
      expect(await playStory('Missed')).toBe(COMEDIC)
      expect(await playStory('Natural')).toBe(TRIUMPHANT)
    })

    it('shows the character’s reward still when no scene can play', async () => {
      const media = fakeMedia()
      media.resolve.mockResolvedValue(null as never)
      const session = playLesson({ root, lesson: castContent().lessons[0], content: castContent(), repo, now: () => NOW, playAudio: () => {}, media, cast, base: '/probe/', reducedMotion: false })
      await session.ready
      while (root.querySelector('input, .multiple-choice-option')) answerVocab(true)
      await session.finished
      const card = root.querySelector<HTMLElement>('.checkpoint-reward')!
      await vi.waitFor(() => expect(card.querySelector('img')).not.toBeNull())
      expect(card.querySelector('img')!.getAttribute('src')).toBe('/probe/characters/karl-reward.webp?v=1')
      session.dispose()
    })

    it('shows no reward card without media, and nothing breaks', async () => {
      const session = playLesson({ root, lesson: castContent().lessons[0], content: castContent(), repo, now: () => NOW, playAudio: () => {} })
      await session.ready
      while (root.querySelector('input, .multiple-choice-option')) answerVocab(true)
      await session.finished
      expect(root.querySelector('.checkpoint h2')?.textContent).toBe('Lesson complete')
      expect(root.querySelector('.checkpoint-reward')).toBeNull()
    })
  })

  describe('character reactions (#117)', () => {
    const HOST = 'frau-klose'
    // The character always turns up when due here (it has APPEAR_CHANCE in the app).
    beforeEach(() => void vi.spyOn(Math, 'random').mockReturnValue(0))
    afterEach(() => vi.restoreAllMocks())
    const oneLessonContent = (): LessonContent => {
      const c = vocabContent()
      // One lesson in the course, so finishing it completes the day's goal (a lessons day).
      return { ...c, tracks: [{ ...c.tracks[0], lessonIds: ['t.words'] }] }
    }
    const fakeMedia = (resolveMedia?: (id: string) => Promise<unknown>) => ({
      pick: vi.fn(() => ({ hostId: HOST, scenes: {}, ids: [] })),
      prefetch: vi.fn(),
      resolve: vi.fn(
        resolveMedia ??
          (async (id: string) => {
            const entry = mediaManifest.entries.find((e) => e.id === id)!
            return { entry, src: `/probe/${entry.src}`, poster: `/probe/${entry.poster}`, release: () => undefined }
          }),
      ),
    })
    const reaction = () => root.querySelector<HTMLElement>('.character-reaction')
    /** Daily minutes of 5 (one lesson and one drill), and the drill done earlier today. */
    const reachGoal = async () => {
      await repo.setSetting('dailyMinutes', 5)
      await repo.setSetting(SESSION_LOG_SETTING, JSON.stringify({ day: dayNumber(NOW), speed: 1, reviews: 0, bonus: 0, video: 0 }))
    }
    const start = async (opts: { reactionsOn?: () => boolean; media?: ReturnType<typeof fakeMedia>; reducedMotion?: boolean; content?: LessonContent } = {}) => {
      const content = opts.content ?? vocabContent()
      const media = opts.media ?? fakeMedia()
      const session = playLesson({
        root,
        lesson: content.lessons[0],
        content,
        repo,
        now: () => NOW,
        playAudio: () => {},
        media: media as never,
        reactionsOn: 'reactionsOn' in opts ? opts.reactionsOn : () => true,
        reducedMotion: opts.reducedMotion ?? false,
      })
      await session.ready
      await settle()
      return { session, media }
    }

    it('teaches on a first-exposure card, low on the right just above the answer options', async () => {
      const { session } = await start()
      expect(session.reactions?.hostId).toBe(HOST)
      const slot = root.querySelector<HTMLElement>('.flashcards-card > .reaction-slot')!
      expect(slot.nextElementSibling?.matches('.multiple-choice')).toBe(true)
      expect(reaction()?.dataset).toMatchObject({ intent: 'teaching', character: HOST })
      expect(reaction()?.getAttribute('aria-hidden')).toBe('true')
      // The options are still focused: the reaction never takes input.
      expect(document.activeElement?.classList.contains('multiple-choice-option')).toBe(true)
      session.dispose()
    })

    it('has the slot just above the input on typed cards, and approves the third right answer in a row', async () => {
      // Off for the first-exposure cards, so teaching doesn't use up the lesson's one appearance.
      let on = false
      const { session } = await start({ reactionsOn: () => on })
      answerVocab(true)
      answerVocab(true)
      on = true
      await settle()
      const slot = root.querySelector<HTMLElement>('.flashcards-card > .reaction-slot')!
      expect(slot.nextElementSibling?.matches('.typed-answer')).toBe(true)
      expect(reaction()).toBeNull()
      answerVocab(true)
      answerVocab(true)
      await settle()
      expect(reaction()).toBeNull()
      answerVocab(true)
      await settle()
      expect(reaction()?.dataset.intent).toBe('approval')
      session.dispose()
    })

    it('disapproves only on the second miss of a card', async () => {
      // On only for the misses, so nothing else uses up the lesson's one appearance.
      let on = false
      const { session } = await start({ reactionsOn: () => on })
      answerVocab(true)
      answerVocab(true)
      const missed = prompt()
      on = true
      answerVocab(false)
      await settle()
      expect(reaction()).toBeNull()
      on = false
      while (prompt() !== missed) answerVocab(true)
      on = true
      answerVocab(false)
      await settle()
      expect(reaction()?.dataset.intent).toBe('disapproval')
      session.dispose()
    })

    it('shows the poster frame under reduced motion', async () => {
      const { session } = await start({ reducedMotion: true })
      expect(reaction()?.querySelector('.character-reaction-poster')).not.toBeNull()
      session.dispose()
    })

    it('shows nothing when Character reactions is off, or without the setting', async () => {
      const off = await start({ reactionsOn: () => false })
      expect(reaction()).toBeNull()
      expect(off.media.resolve).not.toHaveBeenCalled()
      off.session.dispose()
      root.replaceChildren()
      const absent = await start({ reactionsOn: undefined })
      expect(absent.session.reactions).toBeUndefined()
      expect(root.querySelector('.reaction-slot')).toBeNull()
      absent.session.dispose()
    })

    it('carries on as before when a reaction isn’t cached and the device is offline', async () => {
      const { session } = await start({ media: fakeMedia(async () => null) })
      expect(reaction()).toBeNull()
      while (root.querySelector('input, .multiple-choice-option')) answerVocab(true)
      await session.finished
      expect(root.querySelector('.checkpoint h2')?.textContent).toBe('Lesson complete')
    })

    it('plays the signature at the checkpoint once a day, when the day’s activities are done', async () => {
      await reachGoal()
      const content = oneLessonContent()
      const first = await start({ content })
      while (root.querySelector('input, .multiple-choice-option')) answerVocab(true)
      await first.session.finished
      await settle()
      const signature = root.querySelector<HTMLElement>('.checkpoint h2 + .reaction-slot .character-reaction')
      expect(signature?.dataset.intent).toBe('signature')
      expect(typeof (await repo.getSetting(SIGNATURE_DAY_SETTING))).toBe('number')

      // The same lesson again later that day: the goal is still complete, but no second signature.
      root.replaceChildren()
      const second = await start({ content })
      while (root.querySelector('input, .multiple-choice-option')) answerVocab(true)
      await second.session.finished
      await settle()
      expect(root.querySelector('.character-reaction[data-intent="signature"]')).toBeNull()
    })

    it('plays the signature when the day’s activities are done after a story lesson, with no reactions during the story', async () => {
      await reachGoal()
      const content: LessonContent = {
        ...vocabContent(),
        tracks: [{ id: 't', title: 'Track', lessonIds: ['t.story'] }],
        lessons: [{ id: 't.story', title: 'Reading', type: 'story', itemIds: ['story.test'] }],
        stories: [
          {
            id: 'story.test',
            title: 'Ein Test',
            paragraphs: ['Die Probe ist um zehn.'],
            glossary: {},
            questions: [{ prompt: 'When is the rehearsal?', kind: 'open', answers: ['It is at ten.', 'At ten.'] }],
          },
        ],
      }
      const media = fakeMedia()
      const session = playLesson({
        root,
        lesson: content.lessons[0],
        content,
        repo,
        now: () => NOW,
        playPrompt: Object.assign(() => Promise.resolve(), { stop: vi.fn() }),
        media: media as never,
        reactionsOn: () => true,
        reducedMotion: false,
      })
      await session.ready
      expect(session.reactions?.hostId).toBe(HOST)
      expect(root.querySelector('.reaction-slot')).toBeNull()
      root.querySelector('textarea')!.value = 'It is at ten.'
      root.querySelector('form')!.requestSubmit()
      buttonNamed('Natural').click()
      await session.finished
      await settle()
      const signature = root.querySelector<HTMLElement>('.checkpoint h2 + .reaction-slot .character-reaction')
      expect(signature?.dataset.intent).toBe('signature')
      expect(typeof (await repo.getSetting(SIGNATURE_DAY_SETTING))).toBe('number')
      session.dispose()
    })
  })

  it('gives every lesson in the course the flow for its type', () => {
    // Every lesson in the course resolves to the exercises for its type.
    for (const lesson of bundle.lessons) {
      const flow = lessonFlow(lesson, bundle)
      expect(flow.kind, lesson.id).toBe(lesson.type)
    }
    expect(lessonById('ankommen.pfoertner.vocab').type).toBe('vocab')
  })
})
