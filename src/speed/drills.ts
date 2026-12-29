/**
 * The Speed drills that the Speed screen lists next to the minigames and Today's Speed card
 * offers: the listening drill and Find the place. Each is built from the content bundle and
 * mounted at `#/speed/<drill id>`, the same route shape as the minigames.
 */
import { contentUrl } from '../content/packs'
import type { ContentBundle, ScoreExcerpt, VocabItem } from '../content/schema'
import { createAudioPlayer, createPracticeSpeech, type PlayAudio } from '../learn/first-exposure'
import type { LearnerRepository } from '../learner/repository'
import { keepInAudioCache } from '../offline/audio-packs'
import { CALL_PREFIX } from '../minigames/requisiten-jagd/props'
import { LISTENING_DRILL_ANSWERS } from '../today/goals'
import { createBackstageNoise, DEFAULT_NOISE_LEVEL, type BackstageNoise, type NoiseLevel } from './backstage-noise'
import { loadExcerpt, renderFindThePlaceDrill, type LoadedExcerpt } from './find-the-place'
import { buildCallRound, playableRoles } from './inspizient-calls'
import { renderInspizientDrill } from './inspizient-drill'
import { renderListeningDrill } from './listening-drill'
import { renderMarkItInDrill } from './mark-it-in'
import { renderWhichEditionDrill } from './which-edition'

/** The parts of the content bundle the drills are built from. */
export type DrillContent = Pick<ContentBundle, 'vocab' | 'lines' | 'audio' | 'scores'> & Partial<Pick<ContentBundle, 'conversations'>>

export interface SpeedDrillContext {
  /** The element the drill renders into. */
  root: HTMLElement
  content: DrillContent
  /** Where each answer is stored as an attempt. */
  repo?: Pick<LearnerRepository, 'addAttempt'>
  random: () => number
  /** App base URL (`import.meta.env.BASE_URL`), for audio clips and score files. */
  base: string
  /** Fetches a score excerpt's files; defaults to `fetch`. */
  fetchFn?: (url: string) => Promise<Response>
  /** Plays a phrase; defaults to the bundle's clips with the speech fallback. */
  playAudio?: PlayAudio
  /** Makes the Inspizient drill's backstage noise; defaults to Web Audio noise. */
  createNoise?: (level: NoiseLevel) => BackstageNoise
  /** Called once when the drill has finished and shown its result. */
  onComplete(): void
  /** Called once if the drill fails after it started (e.g. its score can't be loaded). */
  onError(message: string): void
}

export interface SpeedDrillSession {
  /** Stops timers and audio, e.g. when the learner leaves mid-drill. */
  stop(): void
}

export interface SpeedDrill {
  /** Stable id, used in the route `#/speed/<id>`. Never change it once published. */
  id: string
  title: string
  description: string
  /** Whether the bundle has enough content to play the drill. */
  available(content: Partial<DrillContent>): boolean
  /** Starts the drill. Throws if it can't start. */
  start(ctx: SpeedDrillContext): SpeedDrillSession
}

/** Phrases per listening drill: one drill towards Today's listening goal. */
export const LISTENING_DRILL_PHRASES = LISTENING_DRILL_ANSWERS

/** Fisher–Yates shuffle with an injectable random source. */
function shuffle<T>(values: readonly T[], random: () => number): T[] {
  const out = [...values]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * The phrases a listening drill can play: the bundle's vocab phrases and its spoken lines
 * (e.g. the Inspizient's calls), each as a phrase with its own audio clip. Requisiten-Jagd's
 * calls are left out: they are all the same question about a different noun.
 */
export function listeningPool({ vocab = [], lines = [] }: Partial<DrillContent>): VocabItem[] {
  const phrases = vocab.filter((v) => v.partOfSpeech === 'phrase')
  const spoken = lines.filter((line) => !line.id.startsWith(CALL_PREFIX)).map(
    (line): VocabItem => ({ id: line.id, de: line.de, en: [line.en], partOfSpeech: 'phrase', audioId: line.audioId }),
  )
  return [...phrases, ...spoken]
}

/** Engraved score excerpts, the ones the score drills can show. */
const engraved = ({ scores = [] }: Partial<DrillContent>) => scores.filter((s) => s.svg && s.map)

export const listeningDrill: SpeedDrill = {
  id: 'listening',
  title: 'Listening drill',
  description: 'Hear a rehearsal phrase and pick its meaning against the clock.',
  // Four distinct meanings are needed for the options.
  available: (content) => new Set(listeningPool(content).map((p) => p.en[0].trim().toLowerCase())).size >= 4,
  start(ctx) {
    const pool = listeningPool(ctx.content)
    const items = shuffle(pool, ctx.random).slice(0, LISTENING_DRILL_PHRASES)
    const player = ctx.playAudio
      ? null
      : createAudioPlayer({
          clips: ctx.content.audio,
          base: ctx.base,
          speak: createPracticeSpeech(),
          onPlayed: (url) => void keepInAudioCache(url),
        })
    const drill = renderListeningDrill(ctx.root, {
      items,
      distractors: pool,
      playAudio: ctx.playAudio ?? player!,
      repo: ctx.repo,
      random: ctx.random,
      onComplete: () => ctx.onComplete(),
    })
    return {
      stop() {
        drill.destroy()
        player?.stop()
      },
    }
  },
}

/**
 * A drill on one engraved excerpt, picked at random: loads it, then `render`s the drill. It
 * reports an error if the excerpt can't be loaded or gives the drill nothing to ask.
 */
const scoreDrill = (
  about: Pick<SpeedDrill, 'id' | 'title' | 'description'>,
  render: (root: HTMLElement, opts: ScoreDrillOptions) => { destroy(): void },
): SpeedDrill => ({
  ...about,
  available: (content) => engraved(content).length > 0,
  start(ctx) {
    const scores = engraved(ctx.content)
    if (scores.length === 0) throw new Error('No engraved score excerpt')
    const score = scores[Math.min(scores.length - 1, Math.floor(ctx.random() * scores.length))]
    const doc = ctx.root.ownerDocument
    const loading = doc.createElement('p')
    loading.textContent = 'Loading the score…'
    ctx.root.replaceChildren(loading)
    let stopped = false
    let drill: { destroy(): void } | null = null
    loadExcerpt(score, ctx.base, ctx.fetchFn)
      .then((excerpt) => {
        if (stopped) return
        ctx.root.replaceChildren()
        drill = render(ctx.root, { score, excerpt, repo: ctx.repo, random: ctx.random, onComplete: () => ctx.onComplete() })
      })
      .catch(() => {
        if (stopped) return
        ctx.onError('The score couldn’t be loaded.')
      })
    return {
      stop() {
        stopped = true
        drill?.destroy()
      },
    }
  },
})

interface ScoreDrillOptions extends Pick<SpeedDrillContext, 'repo' | 'random' | 'onComplete'> {
  score: ScoreExcerpt
  excerpt: LoadedExcerpt
}

/** Conversation clips to talk behind the calls: a few at random, none in the Inspizient's own voice. */
export function backstageVoices(content: Pick<DrillContent, 'conversations' | 'audio'>, base: string, random: () => number, count = 9): string[] {
  const files = new Map(content.audio.map((a) => [a.id, a.file]))
  const urls = (content.conversations ?? [])
    .filter((c) => c.characterId !== 'ines' && !/^Inspizient/i.test(c.speaker ?? ''))
    .flatMap((c) => (c.audioId && files.has(c.audioId) ? [`${base}${contentUrl(files.get(c.audioId)!)}`] : []))
  return Array.from({ length: Math.min(count, urls.length) }, () => urls.splice(Math.floor(random() * urls.length), 1)[0])
}

export const findThePlaceDrill = scoreDrill(
  { id: 'find-the-place', title: 'Find the place', description: 'Hear where the conductor wants to start and tap that bar.' },
  renderFindThePlaceDrill,
)

export const markItInDrill = scoreDrill(
  { id: 'mark-it-in', title: 'Mark it in', description: 'Pencil in the cuts, breaths and fermatas the conductor asks for.' },
  renderMarkItInDrill,
)

export const whichEditionDrill = scoreDrill(
  { id: 'which-edition', title: 'Which edition?', description: 'The conductor’s bar numbers aren’t yours: reply so you both find the place.' },
  renderWhichEditionDrill,
)

// The noise level the learner last chose, kept for Play again and later rounds while the app is open.
let inspizientNoiseLevel: NoiseLevel = DEFAULT_NOISE_LEVEL

export const inspizientDrill: SpeedDrill = {
  id: 'inspizient',
  title: 'Inspizient calls',
  description: 'Catch your call on the backstage tannoy, through the noise.',
  available: (content) => playableRoles(content.lines).length > 0,
  start(ctx) {
    const roles = playableRoles(ctx.content.lines)
    if (roles.length === 0) throw new Error('No Inspizient calls')
    const role = roles[Math.min(roles.length - 1, Math.floor(ctx.random() * roles.length))]
    const calls = buildCallRound(ctx.content.lines, role, ctx.random)
    const player = ctx.playAudio
      ? null
      : createAudioPlayer({ clips: ctx.content.audio, base: ctx.base, onPlayed: (url) => void keepInAudioCache(url) })
    const noise = (ctx.createNoise ?? ((level) => createBackstageNoise({ level, voices: backstageVoices(ctx.content, ctx.base, ctx.random) })))(inspizientNoiseLevel)
    const drill = renderInspizientDrill(ctx.root, {
      role,
      calls,
      playAudio: ctx.playAudio ?? player!,
      noise,
      onLevel: (level) => (inspizientNoiseLevel = level),
      repo: ctx.repo,
      onComplete: () => ctx.onComplete(),
    })
    return {
      stop() {
        drill.destroy()
        player?.stop()
      },
    }
  },
}

/** Every Speed drill, in the order the Speed screen lists them. */
export const SPEED_DRILLS: readonly SpeedDrill[] = [
  listeningDrill,
  findThePlaceDrill,
  inspizientDrill,
  markItInDrill,
  whichEditionDrill,
]
