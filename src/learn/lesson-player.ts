/**
 * Plays a lesson end to end on the lesson screen: picks the exercise flow for the lesson's
 * type, runs it with the existing renderers, saves every answer as an attempt that feeds the
 * review scheduler, and when the last exercise is done marks the lesson completed and shows
 * the checkpoint.
 */
import type { ContentBundle, ConversationNode, GrammarPattern, Lesson, Scene, ScoreExcerpt, Story, VocabItem } from '../content/schema'
import type { LearnerRepository, NewAttempt } from '../learner/repository'
import { characterImageUrl } from '../characters/image'
import { contentUrl } from '../content/packs'
import type { CastEntry } from '../content/characters'
import { sceneFor, type LessonMedia, type LessonMediaService } from '../media/media'
import { createReactionHost, type ReactionHost } from '../media/character-reaction'
import { dayNumber } from '../today/goals'
import { FIRST_EXPOSURE_EXERCISE, recordReview } from '../learner/scheduler'
import { loadCheckpoint, renderCheckpoint, type Rewards } from '../progress/checkpoint'
import { lessonMood, pickRewardLine, renderReward, sceneCharacters, type RewardStill } from '../progress/reward'
import { loadModulePictures, renderModulePictures } from '../progress/module-pictures'
import { createGrammarChecker } from './grammar-check'
import { germanTexts } from './spelling'
import { createPromptPlayer, renderConversation, type ConversationAnswer, type PlayPrompt, type Recorder } from './conversation'
import type { SpeechNotice } from './speaking-prompt'
import type { Transcriber } from './speech-recognition'
import { createAudioPlayer, createPracticeSpeech, speakGerman, type AudioPlayer, type PlayAudio } from './first-exposure'
import { renderFlashcardLesson, seenItemIds, type FlashcardAnswer } from './flashcards'
import { renderPatternLesson, type VariationAnswer } from './pattern-variation'
import { renderScene, type SceneCast, type ScenePlayer } from './scene'
import { createGlossary, renderStoryLesson, type StoryAnswer } from './story'
import { markingCards, renderScoreMarkings } from './score-markings'
import { loadExcerpt, type LoadedExcerpt } from '../speed/find-the-place'
import { loadVideoFeed, type VideoFeed } from '../video-feed/model'
import type { PlayerHooks } from '../video-feed/play'
import { answeredInLesson, renderVideoStep, type VideoStep } from './video-step'

/** The content a lesson needs: the syllabus plus the records its exercises are made of (and reward lines, if any). */
export type LessonContent = Pick<ContentBundle, 'tracks' | 'lessons' | 'vocab' | 'grammar' | 'conversations' | 'stories' | 'audio'> &
  Partial<Pick<ContentBundle, 'lines' | 'scores'>>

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
> &
  Partial<Pick<LearnerRepository, 'setSetting'>>

/** Setting key for the day (see `dayNumber`) the host's signature reaction last played (#117). */
export const SIGNATURE_DAY_SETTING = 'reactionSignatureDay'

/** `exerciseType` of the attempts each exercise stores. */
export const LESSON_EXERCISES = {
  intro: FIRST_EXPOSURE_EXERCISE,
  'de-en': 'flashcard-de-en',
  'en-de': 'flashcard-en-de',
  variation: 'pattern-variation',
  conversation: 'conversation',
  'story-short': 'story-short',
  'story-open': 'story-open',
} as const

export const NOT_AVAILABLE = 'The exercises for this lesson aren’t available yet.'

/** Which exercises a lesson runs, worked out from its type and the records it lists. */
export type LessonFlow =
  | { kind: 'vocab'; items: VocabItem[] }
  | { kind: 'grammar'; pattern: GrammarPattern }
  | { kind: 'conversation'; nodes: readonly ConversationNode[]; startId: string }
  | { kind: 'story'; stories: Story[] }
  | { kind: 'score'; score: ScoreExcerpt }
  | { kind: 'unavailable'; message: string }

/**
 * The exercise flow for a lesson: typed flashcards (with first exposure) for `vocab`, the
 * pattern-variation lesson for `grammar`, the conversation tree from the lesson's first node
 * for `conversation`, the story reader for `story`, and the excerpt with tappable markings
 * for `score` (one with marking cards and an engraving). Anything else, or a lesson whose
 * records are missing from the content, has no exercises.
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
    case 'story': {
      const byId = new Map(content.stories.map((s) => [s.id, s]))
      const stories = lesson.itemIds.flatMap((id) => byId.get(id) ?? [])
      if (stories.length) return { kind: 'story', stories }
      break
    }
    case 'score': {
      const score = content.scores?.find((s) => s.id === lesson.itemIds[0])
      if (score?.svg && score.map && score.markings?.length) return { kind: 'score', score }
      break
    }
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

/**
 * A story answer as an attempt on the question, `<story id>#q<n>` (n from 1). A short answer
 * is correct when typed correctly; an open one unless self-graded "Missed". Story answers
 * aren't scheduled for review: a question makes no sense away from its story.
 */
export function storyAttempt(answer: StoryAnswer, at: number): NewAttempt {
  const itemId = `${answer.story.id}#q${answer.index + 1}`
  if (answer.kind === 'short') {
    return {
      itemId,
      exerciseType: LESSON_EXERCISES['story-short'],
      correct: answer.result.outcome === 'correct',
      answer: answer.result.input,
      responseMs: Math.max(0, answer.result.responseMs),
      at,
    }
  }
  return {
    itemId,
    exerciseType: LESSON_EXERCISES['story-open'],
    correct: answer.grade !== 'missed',
    answer: answer.text,
    responseMs: Math.max(0, answer.responseMs),
    at,
  }
}

/** Audio, recording and rewards for the lesson screen. All optional, so tests can leave them out. */
export interface LessonServices {
  /** App base URL; with it, lessons play the bundle's clips (falling back to speech synthesis). */
  base?: string
  /** Plays a word on a first-exposure card; defaults to the clips (with `base`) or speech synthesis. */
  playAudio?: PlayAudio
  /** Plays a conversation prompt or a story; defaults to the clips (with `base`) or speech synthesis. */
  playPrompt?: PlayPrompt
  /** Records spoken conversation replies, where the browser can. */
  recorder?: Recorder
  /** Turns spoken conversation replies into text to check, when online (`createSpeechTranscriber()`). */
  transcriber?: Transcriber
  /** The one-time privacy note before transcription (`loadSpeechNotice()`). */
  speechNotice?: SpeechNotice
  /** The cast (`content/cast.json`): speaker names for conversations and scenes, and pose images. */
  cast?: Promise<SceneCast | undefined>
  /** Plays a scene line; defaults to the clips (with `base`) or speech synthesis. */
  playLine?: PlayAudio & { stop?: () => void }
  /** Whether sound is on (the Sound setting); scene lines are silent when it is off. Defaults to on. */
  soundOn?: () => boolean | Promise<boolean>
  /** The checkpoint's chord, pulse and spoken reward line. */
  rewards?: Rewards
  /**
   * Character media (#116): the host's reactions and the checkpoint scenes are picked when the
   * lesson starts (using the track's cast) and prefetched once its first exercise is on screen.
   * The checkpoint plays the scene for how the lesson went (#109).
   */
  media?: LessonMediaService
  /**
   * The Character reactions setting (#117), read before each reaction. With `media`, the host
   * reacts during typed, grammar and first-exposure cards, and plays its signature at the
   * checkpoint once a day when the day's goal is complete. Off when absent.
   */
  reactionsOn?: () => boolean
  /** Skips scene entrance animations and shows the checkpoint reward and reactions without motion; defaults to `prefers-reduced-motion`. */
  reducedMotion?: boolean
  /** Random source for first-exposure options. */
  random?: () => number
  /** Epoch ms clock for attempts and completion. */
  now?: () => number
  /** Loads a score lesson's excerpt; defaults to fetching it from the content folder (with `base`). */
  loadExcerpt?: (score: ScoreExcerpt) => Promise<LoadedExcerpt>
  /**
   * Character videos (#136): `loadFeed` loads the published video posts, defaulting to
   * `content/video-feed.json` (with `base`). With neither, a lesson's videos are left out.
   */
  videos?: { loadFeed?: () => Promise<VideoFeed>; playerOptions?: PlayerHooks }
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
  /** The host character and checkpoint scenes picked for this lesson, if it has exercises and media. */
  media?: LessonMedia
  /** The host character's reactions (#117): on typed and first-exposure cards, and the checkpoint signature for any lesson. */
  reactions?: ReactionHost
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
  const reactsToCards = flow.kind === 'vocab' || flow.kind === 'grammar'
  let disposed = false
  const stops: (() => void)[] = []

  // Writes run one after another, so a card's schedule is read after its previous write.
  let writes: Promise<unknown> = Promise.resolve()
  const answers: { correct: boolean; responseMs: number }[] = []
  const cards: { cardId: string; correct: boolean }[] = []
  const save = ({ cardId, attempt }: LessonAttempt) => {
    // A first-exposure answer introduces the word rather than testing it, so the host doesn't react to it.
    // Only vocab and grammar cards have a slot for the host; other lessons get just the checkpoint signature.
    if (reactsToCards && attempt.exerciseType !== LESSON_EXERCISES.intro) reactions?.handle({ type: 'answer', itemId: cardId, correct: attempt.correct })
    answers.push(attempt)
    cards.push({ cardId, correct: attempt.correct })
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
      // The reward card goes under the heading; the rest of the checkpoint is already usable.
      const hasModulePicture = await showModulePicture(heading, existing?.status !== 'completed').catch(() => false)
      if (!disposed && !hasModulePicture) await showReward(heading).catch((error: unknown) => console.warn('Could not show the checkpoint reward', error))
      if (!disposed) await showSignature(heading, data.session.reached).catch(() => undefined)
      opts.onComplete?.(heading)
    } finally {
      resolveFinished()
    }
  }

  const showModulePicture = async (heading: HTMLElement, firstCompletion: boolean): Promise<boolean> => {
    if (!firstCompletion) return false
    const [progress, cast] = await Promise.all([repo.listProgress(), opts.cast?.catch(() => undefined)])
    if (disposed) return false
    const pictures = (await loadModulePictures(content, progress, cast, repo)).filter((p) =>
      p.newlyUnlocked && content.tracks.find((t) => t.id === p.track.id)?.lessonIds.includes(lesson.id),
    )
    if (disposed) return false
    if (!pictures.length) return false
    heading.after(renderModulePictures(doc, pictures, { base: opts.base, kind: 'unlock' }))
    // Keep the ordinary scene as a fallback when the cast artwork is unavailable.
    return pictures.some((picture) => picture.image !== undefined)
  }

  /**
   * Character videos (#136), placed before or after the exercises. The feed is loaded when the
   * lesson starts. Each answer is a listening-comprehension attempt (not a review) and counts
   * towards the checkpoint. On an unfinished lesson, a video whose questions were already answered
   * replays without them.
   */
  const lessonVideos = flow.kind === 'unavailable' ? [] : lesson.videos ?? []
  const loadFeed = opts.videos?.loadFeed ?? (opts.base !== undefined ? () => loadVideoFeed(opts.base!) : undefined)
  const videoFeed = lessonVideos.length > 0 && loadFeed ? loadFeed().catch(() => undefined) : undefined
  let videoStep: VideoStep | undefined
  stops.push(() => videoStep?.stop())
  const runVideos = async (placement: 'before' | 'after', autofocus: boolean): Promise<void> => {
    const refs = lessonVideos.filter((v) => v.placement === placement)
    if (!refs.length || !videoFeed) return
    const [feed, attempts, progress] = await Promise.all([
      videoFeed,
      repo.listAttempts().catch(() => []),
      repo.getProgress(lesson.id).catch(() => undefined),
    ])
    const resuming = progress?.status !== 'completed'
    for (const ref of refs) {
      if (disposed) return new Promise(() => {})
      const post = feed?.posts.find((p) => p.id === ref.postId)
      await new Promise<void>((resolve) => {
        videoStep = renderVideoStep({
          root,
          post,
          base: opts.base ?? '',
          answered: resuming && post !== undefined && answeredInLesson(post, attempts),
          autofocus,
          now,
          playerOptions: opts.videos?.playerOptions,
          onAnswer: (attempt) => {
            answers.push(attempt)
            cards.push({ cardId: attempt.itemId, correct: attempt.correct })
            const saved = writes.then(() => repo.addAttempt(attempt))
            writes = saved.catch((error: unknown) => console.warn('Could not save a lesson answer', error))
            return saved.then(() => undefined)
          },
          onDone: resolve,
        })
        resolveShown()
      })
      autofocus = true
    }
    // Disposed mid-video: never go on.
    if (disposed) return new Promise(() => {})
  }
  /** The exercises are done: any videos placed after them, then the checkpoint. */
  const exercisesDone = async () => {
    if (lessonVideos.some((v) => v.placement === 'after')) {
      root.replaceChildren()
      await runVideos('after', true).catch((error: unknown) => console.warn('Could not show a lesson video', error))
    }
    if (!disposed) await complete()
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

  /**
   * The checkpoint's character reward (#109): the scene picked at lesson start for how the lesson
   * went, placed under the heading at once and filled when it resolves, plus a spoken line by one
   * of its characters. Nothing here waits on the network.
   */
  const showReward = async (heading: HTMLElement) => {
    const sceneId = media && sceneFor(media, lessonMood(cards))
    if (!sceneId || !opts.media) return
    opts.media.played?.(sceneId)
    const castEntries = (await opts.cast?.catch(() => undefined)) as readonly Partial<CastEntry>[] | undefined
    if (disposed) return
    const stills = new Map<string, RewardStill>()
    for (const c of castEntries ?? []) {
      const still = c.images?.poses?.reward
      if (c.characterId && still && opts.base !== undefined) stills.set(c.characterId, { src: characterImageUrl(opts.base, still.src), alt: still.alt })
    }
    const reward = renderReward(doc, {
      sceneId,
      manifest: opts.media.manifest,
      resolve: opts.media.resolve?.bind(opts.media),
      stills,
      reducedMotion: opts.reducedMotion,
      onSkip: () => opts.rewards?.stop?.(),
    })
    heading.after(reward.element)
    stops.push(() => reward.stop())
    const line = pickRewardLine(content.lines ?? [], sceneCharacters(sceneId, opts.media.manifest), opts.random)
    if (line) {
      opts.rewards?.line?.({ audioId: line.audioId, text: line.de })
      stops.push(() => opts.rewards?.stop?.())
    }
  }

  /**
   * The host's signature reaction (#117), once a day when the day's goal is complete: on the
   * right just under the checkpoint heading, clear of the next-lesson link.
   */
  const showSignature = async (heading: HTMLElement, goalComplete: boolean) => {
    if (!reactions || !goalComplete) return
    const stored = await repo.getSetting(SIGNATURE_DAY_SETTING).catch(() => undefined)
    if (disposed) return
    heading.after(reactions.slot)
    reactions.goalComplete(dayNumber(now()), typeof stored === 'number' ? stored : undefined)
  }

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
      await runVideos('before', !first)
    }
    switch (flow.kind) {
      case 'vocab': {
        const seen = seenItemIds(await repo.listAttempts())
        if (disposed) return
        const playAudio = opts.playAudio ?? (opts.base !== undefined ? createAudioPlayer({ clips: content.audio, base: opts.base }) : undefined)
        stops.push(() => (playAudio as Partial<AudioPlayer> | undefined)?.stop?.())
        const session = renderFlashcardLesson(root, {
          items: flow.items,
          isSeen: (id) => seen.has(id),
          distractors: content.vocab,
          playAudio,
          random: opts.random,
          reactionSlot: reactions?.slot,
          onCard: (card) => reactions?.handle({ type: card.kind === 'intro' ? 'first-exposure' : 'item' }),
          onAnswer: (answer) => save(flashcardAttempt(answer, now())),
          onComplete: () => void exercisesDone(),
        })
        stops.push(session.dispose)
        return
      }
      case 'grammar':
        renderPatternLesson(root, {
          pattern: flow.pattern,
          reactionSlot: reactions?.slot,
          onCard: () => reactions?.handle({ type: 'item' }),
          onAnswer: (answer) => save(variationAttempt(answer, now())),
          onComplete: () => void exercisesDone(),
        })
        return
      case 'conversation': {
        const cast = await opts.cast?.catch(() => undefined)
        if (disposed) return
        const playPrompt = opts.playPrompt ?? (opts.base !== undefined ? createPromptPlayer({ clips: content.audio, base: opts.base }) : undefined)
        stops.push(() => playPrompt?.stop?.())
        // A reply still being recorded releases the microphone.
        if (opts.recorder) stops.push(() => void opts.recorder?.stop().catch(() => undefined))
        stops.push(() => opts.transcriber?.abort())
        renderConversation(root, {
          nodes: flow.nodes,
          startId: flow.startId,
          cast,
          playPrompt,
          recorder: opts.recorder,
          transcriber: opts.transcriber,
          speechNotice: opts.speechNotice,
          checkGrammar: createGrammarChecker({ vocab: content.vocab, texts: germanTexts(content) }),
          playScene: (scene, card) => playScene(scene, card, true),
          onAnswer: (answer) => save(conversationAttempt(answer, now())),
          onComplete: () => void exercisesDone(),
        })
        return
      }
      case 'story': {
        const playStory = opts.playPrompt ?? (opts.base !== undefined
          ? createPromptPlayer({ clips: content.audio, base: opts.base, speak: createPracticeSpeech() })
          : undefined)
        stops.push(() => playStory?.stop?.())
        renderStoryLesson(root, {
          stories: flow.stories,
          gloss: createGlossary(content.vocab),
          playStory,
          onAnswer: (answer) => {
            const attempt = storyAttempt(answer, now())
            answers.push(attempt)
            // Each question is asked once, so the checkpoint mood is the share answered correctly.
            cards.push({ cardId: attempt.itemId, correct: attempt.correct })
            writes = writes
              .then(() => repo.addAttempt(attempt))
              .catch((error: unknown) => console.warn('Could not save a lesson answer', error))
          },
          onComplete: () => void exercisesDone(),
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
        const clip = content.audio.find((audio) => audio.id === flow.score.audioId)
        const playback = clip && opts.base !== undefined
          ? { url: `${opts.base.replace(/\/?$/, '/')}${contentUrl(clip.file)}`, source: clip.source }
          : undefined
        const scorePlayer = renderScoreMarkings(root, {
          score: flow.score,
          excerpt,
          cards,
          repo,
          playAudio,
          playback,
          stopSpokenAudio: () => (playAudio as Partial<AudioPlayer>).stop?.(),
          now,
          onDone: () => void exercisesDone(),
        })
        stops.push(scorePlayer.dispose)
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

  const trackCast = content.tracks.find((t) => t.lessonIds.includes(lesson.id))?.cast
  const media = flow.kind === 'unavailable' ? undefined : opts.media?.pick(lesson, { cast: trackCast })
  // Every lesson with media has a host: it plays the signature at the checkpoint whatever the
  // lesson kind. Only vocab and grammar cards give it a slot during the exercises.
  const reactions: ReactionHost | undefined =
    media && opts.media && opts.reactionsOn
      ? createReactionHost(doc, {
          hostId: media.hostId,
          manifest: opts.media.manifest,
          resolve: opts.media.resolve?.bind(opts.media),
          enabled: opts.reactionsOn,
          reducedMotion: opts.reducedMotion,
          onSignature: (day) => void repo.setSetting?.(SIGNATURE_DAY_SETTING, day).catch(() => undefined),
        })
      : undefined
  if (reactions) stops.push(() => reactions.dispose())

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
    reactions,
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
