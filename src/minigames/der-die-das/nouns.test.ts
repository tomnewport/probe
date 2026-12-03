import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ContentBundle } from '../../content/schema'
import { NO_PLAYER_TYPE } from '../../learn/playable.test-support'
import { seededRandom } from '../registry'
import { currentTrackIds, MIN_MS, NOUNS_PER_ROUND, pickRoundNouns, START_MS, timeLimit, trackNouns } from './nouns'

const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../../content/bundle.json'), 'utf8')) as ContentBundle

const noun = (id: string, de: string, article: 'der' | 'die' | 'das') =>
  ({ id, de, en: [id], partOfSpeech: 'noun', article }) as const
const content = {
  tracks: [
    { id: 't1', title: 'One', lessonIds: ['l1', 'l2'] },
    { id: 't2', title: 'Two', lessonIds: ['l3'] },
    { id: 't3', title: 'Grammar', lessonIds: ['l4'] },
  ],
  lessons: [
    { id: 'l1', title: 'L1', type: 'vocab', itemIds: ['v.a', 'v.verb'] },
    { id: 'l2', title: 'L2', type: 'vocab', itemIds: ['v.b', 'v.a2'] },
    { id: 'l3', title: 'L3', type: 'vocab', itemIds: ['v.c'] },
    { id: 'l4', title: 'L4', type: 'grammar', itemIds: ['g.x'] },
  ],
  vocab: [
    noun('v.a', 'Pförtner', 'der'),
    { id: 'v.verb', de: 'proben', en: ['rehearse'], partOfSpeech: 'verb' },
    noun('v.b', 'Garderobe', 'die'),
    noun('v.a2', 'Pförtner', 'der'),
    noun('v.c', 'Licht', 'das'),
  ],
} as unknown as ContentBundle

describe('timeLimit', () => {
  it('starts at START_MS and gets shorter with every noun, down to MIN_MS', () => {
    expect(timeLimit(0)).toBe(START_MS)
    for (let i = 1; i < 40; i++) expect(timeLimit(i)).toBeLessThanOrEqual(timeLimit(i - 1))
    expect(timeLimit(1)).toBeLessThan(timeLimit(0))
    expect(timeLimit(NOUNS_PER_ROUND - 1)).toBeLessThan(START_MS / 2)
    expect(timeLimit(100)).toBe(MIN_MS)
  })
})

describe('currentTrackIds', () => {
  it('is the next lesson’s track before anything is started', () => {
    expect(currentTrackIds(content, [])).toEqual(['t1'])
  })
  it('is every started track that isn’t finished', () => {
    expect(currentTrackIds(content, [{ id: 'l3', status: 'started' }])).toEqual(['t2'])
    expect(
      currentTrackIds(content, [
        { id: 'l1', status: 'completed' },
        { id: 'l3', status: 'completed' },
        { id: 'l4', status: 'started' },
      ]),
    ).toEqual(['t1', 't3'])
  })
  it('moves on to the next track once the started ones are finished', () => {
    expect(
      currentTrackIds(content, [
        { id: 'l1', status: 'completed' },
        { id: 'l2', status: 'completed' },
      ]),
    ).toEqual(['t2'])
  })
  it('ignores lessons without a player, like Today’s next lesson', () => {
    const withScore = {
      ...content,
      tracks: [{ ...content.tracks[0], lessonIds: ['l1', 'l2', 's1'] }, ...content.tracks.slice(1)],
      lessons: [...content.lessons, { id: 's1', title: 'S1', type: NO_PLAYER_TYPE, itemIds: [] }],
    } as unknown as ContentBundle
    const t1Done = [
      { id: 'l1', status: 'completed' as const },
      { id: 'l2', status: 'completed' as const },
    ]
    expect(currentTrackIds(withScore, t1Done)).toEqual(['t2'])
    const all = ['l1', 'l2', 'l3', 'l4'].map((id) => ({ id, status: 'completed' as const }))
    expect(currentTrackIds(withScore, all)).toEqual(['t1', 't2', 't3'])
  })
  it('keeps a real track with a score lesson current until the score lesson is done too (#158)', () => {
    const lessons = new Map(bundle.lessons.map((l) => [l.id, l]))
    const isScore = (id: string) => lessons.get(id)?.type === 'score'
    const k = bundle.tracks.findIndex((t) => t.lessonIds.some(isScore))
    expect(k).toBeGreaterThanOrEqual(0) // some track has a score lesson
    expect(k + 1).toBeLessThan(bundle.tracks.length) // and a track after it
    const done = (ids: string[]) => ids.map((id) => ({ id, status: 'completed' as const }))
    const before = bundle.tracks.slice(0, k + 1).flatMap((t) => t.lessonIds)
    expect(currentTrackIds(bundle, done(before.filter((id) => !isScore(id))))).toEqual([bundle.tracks[k].id])
    expect(currentTrackIds(bundle, done(before))).toEqual([bundle.tracks[k + 1].id])
  })
  it('is every track once the course is done', () => {
    const all = ['l1', 'l2', 'l3', 'l4'].map((id) => ({ id, status: 'completed' as const }))
    expect(currentTrackIds(content, all)).toEqual(['t1', 't2', 't3'])
  })
})

describe('trackNouns', () => {
  it('takes only the nouns of the given tracks, in course order, each spelling once', () => {
    expect(trackNouns(content, ['t1']).map((n) => n.id)).toEqual(['v.a', 'v.b'])
    expect(trackNouns(content, ['t2', 't1']).map((n) => n.id)).toEqual(['v.a', 'v.b', 'v.c'])
  })
})

describe('pickRoundNouns', () => {
  it('asks only nouns from the current tracks', () => {
    const picked = pickRoundNouns(content, [{ id: 'l3', status: 'started' }], seededRandom(1))
    expect(picked.map((n) => n.id)).toEqual(['v.c'])
  })
  it('falls back to the whole course when the current tracks have no nouns', () => {
    const picked = pickRoundNouns(content, [{ id: 'l4', status: 'started' }], seededRandom(1))
    expect(picked.map((n) => n.id).sort()).toEqual(['v.a', 'v.b', 'v.c'])
  })
  it('takes at most NOUNS_PER_ROUND of the real first track’s nouns, shuffled, for a new learner', () => {
    const first = trackNouns(bundle, [bundle.tracks[0].id])
    const picked = pickRoundNouns(bundle, [], seededRandom(3))
    expect(picked).toHaveLength(Math.min(NOUNS_PER_ROUND, first.length))
    expect(new Set(picked.map((n) => n.id)).size).toBe(picked.length)
    for (const n of picked) expect(first).toContain(n)
    expect(picked.map((n) => n.id)).not.toEqual(first.slice(0, picked.length).map((n) => n.id))
    // The same seed gives the same round.
    expect(pickRoundNouns(bundle, [], seededRandom(3))).toEqual(picked)
  })
})
