/**
 * Which nouns Der-Die-Das-Garderobe asks, and how fast. The nouns come from the learner's
 * current tracks (see `currentTrackIds`), so the game practises the words they are learning.
 */
import type { ContentBundle, VocabItem } from '../../content/schema'
import { isPlayable } from '../../learn/playable'
import type { Progress } from '../../learner/repository'

export type Article = 'der' | 'die' | 'das'
/** The rooms, in the order they are shown (left to right). */
export const ARTICLES: readonly Article[] = ['der', 'die', 'das']

/** A noun the game can ask: a vocab noun, which always has an article. */
export type Noun = VocabItem & { partOfSpeech: 'noun'; article: Article }

/** The time to sort the first noun. */
export const START_MS = 6_000
/** Each noun after the first gets this fraction of the previous one's time... */
export const SPEEDUP = 0.9
/** ...but never less than this. */
export const MIN_MS = 2_000
/** Nouns in a round (fewer when the current tracks have fewer). */
export const NOUNS_PER_ROUND = 20

/** The time to sort the `index`th noun of a round (0-based): it shrinks as the round goes on. */
export function timeLimit(index: number): number {
  return Math.max(MIN_MS, Math.round(START_MS * SPEEDUP ** Math.max(0, index)))
}

const isNoun = (v: VocabItem): v is Noun => v.partOfSpeech === 'noun' && v.article !== undefined

/**
 * The learner's current tracks: those they have started (a lesson started or completed)
 * and not finished. Before they have started any, or once every started track is finished,
 * it is the track of their next lesson (the first track, in course order, with a lesson left
 * to do); when the whole course is done, every track. Like Today's next lesson, only lessons
 * with a player count (`isPlayable`): a lesson with no player yet (a score lesson) can't be
 * done, so it never keeps a track unfinished.
 */
export function currentTrackIds(
  content: Pick<ContentBundle, 'tracks' | 'lessons'>,
  progress: readonly Pick<Progress, 'id' | 'status'>[],
): string[] {
  const status = new Map(progress.map((p) => [p.id, p.status]))
  const playable = new Set(content.lessons.filter(isPlayable).map((l) => l.id))
  const started = (id: string) => status.has(id)
  const done = (id: string) => status.get(id) === 'completed'
  const tracks = content.tracks.map((t) => ({ id: t.id, lessonIds: t.lessonIds.filter((id) => playable.has(id)) }))
  const inProgress = tracks.filter((t) => t.lessonIds.some(started) && !t.lessonIds.every(done))
  if (inProgress.length) return inProgress.map((t) => t.id)
  const next = tracks.find((t) => !t.lessonIds.every(done))
  return next ? [next.id] : tracks.map((t) => t.id)
}

/**
 * The nouns in the given tracks' lessons, in course order, each once. Nouns written the same
 * way are asked once (the first wins), so a card never has two right rooms.
 */
export function trackNouns(content: Pick<ContentBundle, 'tracks' | 'lessons' | 'vocab'>, trackIds: readonly string[]): Noun[] {
  const vocab = new Map(content.vocab.map((v) => [v.id, v]))
  const lessons = new Map(content.lessons.map((l) => [l.id, l]))
  const seen = new Set<string>()
  const nouns: Noun[] = []
  for (const track of content.tracks) {
    if (!trackIds.includes(track.id)) continue
    for (const lessonId of track.lessonIds) {
      for (const itemId of lessons.get(lessonId)?.itemIds ?? []) {
        const item = vocab.get(itemId)
        if (!item || !isNoun(item) || seen.has(item.de)) continue
        seen.add(item.de)
        nouns.push(item)
      }
    }
  }
  return nouns
}

/**
 * The nouns for a round: those of the current tracks, or, if those have none (e.g. a grammar
 * track), of the whole course. Shuffled with `random`, at most `NOUNS_PER_ROUND`.
 */
export function pickRoundNouns(
  content: Pick<ContentBundle, 'tracks' | 'lessons' | 'vocab'>,
  progress: readonly Pick<Progress, 'id' | 'status'>[],
  random: () => number,
  count = NOUNS_PER_ROUND,
): Noun[] {
  let pool = trackNouns(content, currentTrackIds(content, progress))
  if (pool.length === 0) pool = trackNouns(content, content.tracks.map((t) => t.id))
  const shuffled = [...pool]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(random() * (i + 1)))
    ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }
  return shuffled.slice(0, count)
}
