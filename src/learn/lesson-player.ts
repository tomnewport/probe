/**
 * Plays a lesson end to end on the lesson screen: picks the exercise flow for the lesson's
 * type, runs it with the existing renderers, saves every answer as an attempt that feeds the
 * review scheduler, and when the last exercise is done marks the lesson completed and shows
 * the checkpoint.
 */
import type { ContentBundle, ConversationNode, GrammarPattern, Lesson, Scene, ScoreExcerpt, VocabItem } from '../content/schema'
import type { LearnerRepository, NewAttempt } from '../learner/repository'
import type { LessonMedia, LessonMediaService } from '../media/media'
import { FIRST_EXPOSURE_EXERCISE, recordReview } from '../learner/scheduler'
import { loadCheckpoint, renderCheckpoint, type Rewards } from '../progress/checkpoint'
import { createPromptPlayer, renderConversation, type ConversationAnswer, type PlayPrompt, type Recorder } from './conversation'
import { createAudioPlayer, speakGerman, type AudioPlayer, type PlayAudio } from './first-exposure'
import { renderFlashcardLesson, seenItemIds, type FlashcardAnswer } from './flashcards'
import { renderPatternLesson, type VariationAnswer } from './pattern-variation'
import { renderScene, type SceneCast, type ScenePlayer } from './scene'
import { markingCards, renderScoreMarkings } from './score-markings'
import { loadExcerpt, type LoadedExcerpt } from '../speed/find-the-place'

/** The content a lesson needs: the syllabus plus the records its exercises are made of. */
export type LessonContent = Pick<ContentBundle, 'tracks' | 'lessons' | 'vocab' | 'grammar' | 'conversations' | 'audio'> &
  Partial<Pick<ContentBundle, 'scores'>>

/** What the lesson screen reads and writes. */
export type LessonRepository = Pick<
  LearnerRepository,
  | 'getProgress'
  | 'listProgress'
  | 'putProgress'
  | 'addAttempt'
  | 'listAttempts'
  | 'getReview'
  | 'putReview'
  | 'listDueReviews'
  | 'getSetting'
>

/** `exerciseType` of the attempts each exercise stores. */
export const LESSON_EXERCISES = {
  intro: FIRST_EXPOSURE_EXERCISE,
  'de-en': 'flashcard-de-en',
  'en-de': 'flashcard-en-de',
  variation: 'pattern-variation',
  conversation: 'conversation',
} as const

export const STORY_COMING_SOON = 'Story lessons are coming soon.'
export const NOT_AVAILABLE = 'The exercises for this lesson aren’t available yet.'

/** Which exercises a lesson runs, worked out from its type and the records it lists. */
export type LessonFlow =
  | { kind: 'vocab'; items: VocabItem[] }
  | { kind: 'grammar'; pattern: GrammarPattern }
  | { kind: 'conversation'; nodes: readonly ConversationNode[]; startId: string }
  | { kind: 'score'; score: ScoreExcerpt }
  | { kind: 'unavailable'; message: string }

/**
 * The exercise flow for a lesson: typed flashcards (with first exposure) for `vocab`, the
 * pattern-variation lesson for `grammar`, the conversation tree from the lesson's first node
 * for `conversation`, and the excerpt with tappable markings for `score` (one with marking
 * cards and an engraving). Stories aren't built yet; anything else, or a lesson whose records are
 * missing from the content, has no exercises.
 */
export function lessonFlow(lesson: Lesson, content: LessonContent): LessonFlow {
  switch (lesson.type) {
    case 'vocab': {
      const byId = new Map(content.vocab.map((v) => [v.id, v]))
      const items = lesson.itemIds.flatMap((id) => byId.get(id) ?? [])
      if (items.length) return { kind: 'vocab', items }
      break
    }
    case 'grammar': {
      const pattern = content.grammar.find((g) => g.id === lesson.itemIds[0])
      if (pattern) return { kind: 'grammar', pattern }
      break
    }
    case 'conversation': {
      const startId = lesson.itemIds[0]
      if (content.conversations.some((n) => n.id === startId)) {
        return { kind: 'conversation', nodes: content.conversations, startId }
      }
      break
    }
    case 'score': {
      const score = content.scores?.find((s) => s.id === lesson.itemIds[0])
      if (score?.svg && score.map && score.markings?.length) return { kind: 'score', score }
      break
    }
    case 'story':
      return { kind: 'unavailable', message: STORY_COMING_SOON }
  }
  return { kind: 'unavailable', message: NOT_AVAILABLE }
}

/** A renderer's answer as an attempt, with the review card it is for. */
export interface LessonAttempt {
  cardId: string
  attempt: NewAttempt
}

/**
 * An answer from the flashcard renderer as an attempt: a typed card in its direction, a
 * first-exposure card, or (in a review session) a grammar variation or conversation prompt,
 * stored as the same exercise as in their own lessons.
 */
export function flashcardAttempt({ card, result, conversation }: FlashcardAnswer, at: number): LessonAttempt {
  if (card.kind === 'conversation' && conversation) return conversationAttempt(conversation, at)
  const exerciseType = card.kind === 'typed' ? LESSON_EXERCISES[card.direction] : LESSON_EXERCISES[card.kind]
  return {
    cardId: card.id,
    attempt: {
      itemId: card.itemId,
      exerciseType,
      correct: result.outcome === 'correct',
      answer: result.input,
      responseMs: result.responseMs,
      at,
    },
  }
}

/** A pattern-variation answer as an attempt on the variation's card (`<pattern id>:<variation id>`). */
export function variationAttempt({ card, result }: VariationAnswer, at: number): LessonAttempt {
  return {
    cardId: card.id,
    attempt: {
      itemId: card.itemId,
      exerciseType: LESSON_EXERCISES.variation,
      correct: result.outcome === 'correct',
      answer: result.input,
      responseMs: result.responseMs,
      at,
    },
  }
}

/**
 * A self-graded conversation reply as an attempt on the prompt's node. "Understood" and
 * "Natural" count as correct, "Missed" as wrong. A typed reply is kept as the answer; a
 * recording isn't stored.
 */
export function conversationAttempt({ node, reply, grade, responseMs }: ConversationAnswer, at: number): LessonAttempt {
  return {
    cardId: node.id,
    attempt: {
      itemId: node.id,
      exerciseType: LESSON_EXERCISES.conversation,
      correct: grade !== 'missed',
      ...(reply.kind === 'typed' ? { answer: reply.text } : {}),
      responseMs: Math.max(0, responseMs),
      at,
    },
  }
}

/** Audio, recording and rewards for the lesson screen. All optional, so tests can leave them out. */
export interface LessonServices {
  /** App base URL; with it, lessons play the bundle's clips (falling back to speech synthesis). */
  base?: string
  /** Plays a word on a first-exposure card; defaults to the clips (with `base`) or speech synthesis. */
  playAudio?: PlayAudio
  /** Plays a conversation prompt; defaults to the clips (with `base`) or speech synthesis. */
  playPrompt?: PlayPrompt
  /** Records spoken conversation replies, where the browser can. */
  recorder?: Recorder
  /** The cast (`content/cast.json`): speaker names for conversations and scenes, and scene pose images. */
  cast?: Promise<SceneCast | undefined>
  /** Plays a scene line; defaults to the clips (with `base`) or speech synthesis. */
  playLine?: PlayAudio & { stop?: () => void }
  /** Whether sound is on (the Sound setting); scene lines are silent when it is off. Defaults to on. */
  soundOn?: () => boolean | Promise<boolean>
  /** Skips scene entrance animations; defaults to the `prefers-reduced-motion` media query. */
  reducedMotion?: boolean
  /** The checkpoint's chord and pulse. */
  rewards?: Rewards
  /**
   * Character media (#116): the host's reactions and the checkpoint scene are picked when the
   * lesson starts and prefetched once its first exercise is on screen.
   */
  media?: LessonMediaService
  /** Random source for first-exposure options. */
  random?: () => number
  /** Epoch ms clock for attempts and completion. */
  now?: () => number
  /** Loads a score lesson's excerpt; defaults to fetching it from the content folder (with `base`). */
  loadExcerpt?: (score: ScoreExcerpt) => Promise<LoadedExcerpt>
}

export interface LessonPlayerOptions extends LessonServices {
  /** Where the exercises, then the checkpoint, are rendered. */
  root: HTMLElement
  lesson: Lesson
  content: LessonContent
  repo: LessonRepository
  /** Called once the checkpoint is shown, with its heading (already focused). */
  onComplete?: (heading: HTMLElement) => void
}

export interface LessonSession {
  flow: LessonFlow
  /** The host character and checkpoint scene picked for this lesson, if it has exercises and media. */
  media?: LessonMedia
  /** Resolves once the first exercise (or the scene introducing it) is on screen. */
  ready: Promise<void>
  /** Resolves when the checkpoint is shown, or when the session is disposed first. */
  finished: Promise<void>
  /** Stops audio and ignores anything still running; already saved answers stay saved. */
  dispose(): void
}

/**
 * Runs a lesson's exercises into `root`. Each answer is saved straight away (in order) as an
 * attempt through `recordReview`, so leaving mid-lesson loses nothing and reviews come due
 * later. When the last exercise is done, the lesson is marked completed (keeping the first
 * `completedAt`) and the checkpoint replaces the exercises.
 */
export function playLesson(opts: LessonPlayerOptions): LessonSession {
  const { root, lesson, content, repo } = opts
  const doc = root.ownerDocument
  const now = opts.now ?? (() => Date.now())
  const flow = lessonFlow(lesson, content)
  let disposed = false
  const stops: (() => void)[] = []

  // Writes run one after another, so a card's schedule is read after its previous write.
  let writes: Promise<unknown> = Promise.resolve()
  const answers: { correct: boolean; responseMs: number }[] = []
  const save = ({ cardId, attempt }: LessonAttempt) => {
    answers.push(attempt)
    writes = writes
      .then(() => recordReview(repo, cardId, attempt))
      .catch((error: unknown) => console.warn('Could not save a lesson answer', error))
  }

  let resolveFinished: () => void = () => {}
  const finished = new Promise<void>((resolve) => (resolveFinished = resolve))

  const complete = async () => {
    try {
      await writes
      const existing = await repo.getProgress(lesson.id)
      await repo.putProgress({ id: lesson.id, status: 'completed', completedAt: existing?.completedAt ?? now() })
      if (disposed) return
      const data = await loadCheckpoint(content, repo, answers, now())
      if (disposed) return
      const heading = renderCheckpoint(root, data, { rewards: opts.rewards })
      heading.focus()
      opts.onComplete?.(heading)
    } finally {
      resolveFinished()
    }
  }

  // Scenes: the lesson's own, then (for a grammar lesson) the pattern's, before the exercises;
  // a conversation prompt's scene is shown by the conversation before that prompt.
  let resolveShown: () => void = () => {}
  const shown = new Promise<void>((resolve) => (resolveShown = resolve))
  let scenePlayer: ScenePlayer | undefined
  let playLine: (PlayAudio & { stop?: () => void }) | undefined
  const playScene = async (scene: Scene, into: HTMLElement, autofocus: boolean): Promise<void> => {
    const cast = await opts.cast?.catch(() => undefined)
    if (disposed) return new Promise(() => {})
    playLine ??=
      opts.playLine ??
      (opts.base !== undefined ? createAudioPlayer({ clips: content.audio, base: opts.base }) : (word) => speakGerman(word.text))
    const player = renderScene(into, {
      scene,
      cast,
      base: opts.base,
      playLine,
      soundOn: opts.soundOn,
      reducedMotion: opts.reducedMotion,
      autofocus,
    })
    scenePlayer = player
    resolveShown()
    await player.done
    // Disposed mid-scene: never go on to the exercise.
    if (disposed) return new Promise(() => {})
  }
  stops.push(() => {
    scenePlayer?.dispose()
    playLine?.stop?.()
  })

  const start = async () => {
    if (flow.kind !== 'unavailable') {
      const scenes = [lesson.scene, flow.kind === 'grammar' ? flow.pattern.scene : undefined]
      let first = true
      for (const scene of scenes) {
        if (!scene) continue
        // The first scene is shown with the lesson heading focused; a later one takes focus.
        await playScene(scene, root, !first)
        first = false
      }
    }
    switch (flow.kind) {
      case 'vocab': {
        const seen = seenItemIds(await repo.listAttempts())
        if (disposed) return
        const playAudio = opts.playAudio ?? (opts.base !== undefined ? createAudioPlayer({ clips: content.audio, base: opts.base }) : undefined)
        stops.push(() => (playAudio as Partial<AudioPlayer> | undefined)?.stop?.())
        renderFlashcardLesson(root, {
          items: flow.items,
          isSeen: (id) => seen.has(id),
          distractors: content.vocab,
          playAudio,
          random: opts.random,
          onAnswer: (answer) => save(flashcardAttempt(answer, now())),
          onComplete: () => void complete(),
        })
        return
      }
      case 'grammar':
        renderPatternLesson(root, {
          pattern: flow.pattern,
          onAnswer: (answer) => save(variationAttempt(answer, now())),
          onComplete: () => void complete(),
        })
        return
      case 'conversation': {
        const cast = await opts.cast?.catch(() => undefined)
        if (disposed) return
        const playPrompt = opts.playPrompt ?? (opts.base !== undefined ? createPromptPlayer({ clips: content.audio, base: opts.base }) : undefined)
        stops.push(() => playPrompt?.stop?.())
        // A reply still being recorded releases the microphone.
        if (opts.recorder) stops.push(() => void opts.recorder?.stop().catch(() => undefined))
        renderConversation(root, {
          nodes: flow.nodes,
          startId: flow.startId,
          cast,
          playPrompt,
          recorder: opts.recorder,
          playScene: (scene, card) => playScene(scene, card, true),
          onAnswer: (answer) => save(conversationAttempt(answer, now())),
          onComplete: () => void complete(),
        })
        return
      }
      case 'score': {
        const load = opts.loadExcerpt ?? (opts.base !== undefined ? (s: ScoreExcerpt) => loadExcerpt(s, opts.base!) : undefined)
        if (!load) throw new Error('No way to load the excerpt')
        const excerpt = await load(flow.score)
        if (disposed) return
        const cards = markingCards(flow.score, excerpt.map.markings, content.vocab)
        if (!cards.length) throw new Error(`Score ${flow.score.id} has no tappable markings`)
        const playAudio = opts.playAudio ?? createAudioPlayer({ clips: content.audio, base: opts.base ?? '' })
        stops.push(() => (playAudio as Partial<AudioPlayer>).stop?.())
        renderScoreMarkings(root, {
          score: flow.score,
          excerpt,
          cards,
          repo,
          playAudio,
          now,
          onDone: () => void complete(),
        })
        return
      }
      case 'unavailable': {
        const p = doc.createElement('p')
        p.textContent = flow.message
        root.append(p)
        resolveFinished()
        return
      }
    }
  }

  const media = flow.kind === 'unavailable' ? undefined : opts.media?.pick(lesson)

  const started = start().then(
    () => {
      // The first exercise is on screen (after any scenes): warm the cache for the reactions and the checkpoint scene.
      if (media && !disposed) void Promise.resolve().then(() => opts.media?.prefetch(media.ids)).catch(() => undefined)
    },
    () => {
      const p = doc.createElement('p')
      p.textContent = NOT_AVAILABLE
      root.replaceChildren(p)
    },
  )
  const ready = Promise.race([started, shown])

  return {
    flow,
    media,
    ready,
    finished,
    dispose() {
      if (disposed) return
      disposed = true
      for (const stop of stops) stop()
      resolveFinished()
    },
  }
}
