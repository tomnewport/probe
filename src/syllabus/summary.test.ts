import { describe, expect, it } from 'vitest'
import type { Lesson, Track } from '../content/schema'
import { NO_PLAYER_TYPE } from '../learn/playable.test-support'
import { resolveRoute, summariseSyllabus } from './summary'

const lesson = (id: string): Lesson => ({ id, title: `Lesson ${id}`, type: 'vocab', itemIds: ['v'] })
const track = (id: string, lessonIds: string[]): Track => ({ id, title: `Track ${id}`, lessonIds })

const content = {
  tracks: [track('ankommen', ['a1', 'a2', 'a3']), track('probe', ['p1', 'p2']), track('grammar', ['g1'])],
  lessons: ['a1', 'a2', 'a3', 'p1', 'p2', 'g1'].map(lesson),
}

describe('summariseSyllabus', () => {
  it('lists every track in content order with lessons done / total', () => {
    const s = summariseSyllabus(content, [
      { id: 'a1', status: 'completed' },
      { id: 'a2', status: 'started' },
      { id: 'p2', status: 'completed' },
    ])
    expect(s.tracks.map((t) => [t.track.id, t.done, t.total])).toEqual([
      ['ankommen', 1, 3],
      ['probe', 1, 2],
      ['grammar', 0, 1],
    ])
    expect(s.tracks[0].lessons.map((l) => [l.lesson.id, l.status])).toEqual([
      ['a1', 'completed'],
      ['a2', 'started'],
      ['a3', 'not-started'],
    ])
  })

  it('gives the overall percentage of lessons done, rounded down', () => {
    expect(summariseSyllabus(content, []).percent).toBe(0)
    const s = summariseSyllabus(content, [{ id: 'a1', status: 'completed' }])
    expect([s.done, s.total, s.percent]).toEqual([1, 6, 16])
    const almost = summariseSyllabus(
      content,
      ['a1', 'a2', 'a3', 'p1', 'p2'].map((id) => ({ id, status: 'completed' as const })),
    )
    expect(almost.percent).toBe(83)
    const all = summariseSyllabus(
      content,
      content.lessons.map(({ id }) => ({ id, status: 'completed' as const })),
    )
    expect(all.percent).toBe(100)
  })

  it('picks up new tracks from content alone', () => {
    const more = {
      tracks: [...content.tracks, track('kantine', ['k1'])],
      lessons: [...content.lessons, lesson('k1')],
    }
    const s = summariseSyllabus(more, [{ id: 'k1', status: 'completed' }])
    expect(s.tracks.at(-1)).toMatchObject({ track: { id: 'kantine' }, done: 1, total: 1 })
    expect([s.done, s.total]).toEqual([1, 7])
  })

  it('ignores progress for other content and counts a shared lesson once overall', () => {
    const shared = {
      tracks: [track('one', ['x', 'y']), track('two', ['y'])],
      lessons: [lesson('x'), lesson('y')],
    }
    const s = summariseSyllabus(shared, [
      { id: 'y', status: 'completed' },
      { id: 'vocab.something', status: 'completed' },
    ])
    expect(s.tracks.map((t) => [t.done, t.total])).toEqual([
      [1, 2],
      [1, 1],
    ])
    expect([s.done, s.total, s.percent]).toEqual([1, 2, 50])
  })

  it('counts only playable lessons, so a track whose last lesson has no player reaches 100%', () => {
    const withScore = {
      tracks: [track('ankommen', ['a1', 'a2', 'score']), track('probe', ['p1'])],
      lessons: [
        lesson('a1'),
        lesson('a2'),
        { id: 'score', title: 'Markings', type: NO_PLAYER_TYPE, itemIds: ['s'] },
        lesson('p1'),
      ],
    }
    const s = summariseSyllabus(withScore, [
      { id: 'a1', status: 'completed' },
      { id: 'a2', status: 'completed' },
    ])
    expect(s.tracks[0]).toMatchObject({ done: 2, total: 2, comingSoon: 1 })
    expect(s.tracks[0].lessons.map((l) => [l.lesson.id, l.playable])).toEqual([
      ['a1', true],
      ['a2', true],
      ['score', false],
    ])
    expect(s.tracks[1]).toMatchObject({ done: 0, total: 1, comingSoon: 0 })
    expect([s.done, s.total, s.comingSoon, s.percent]).toEqual([2, 3, 1, 66])
    const all = summariseSyllabus(withScore, ['a1', 'a2', 'p1'].map((id) => ({ id, status: 'completed' as const })))
    expect(all.percent).toBe(100)
  })

  it('handles empty content', () => {
    expect(summariseSyllabus({ tracks: [], lessons: [] }, [])).toEqual({ tracks: [], done: 0, total: 0, comingSoon: 0, percent: 0 })
  })
})

describe('resolveRoute', () => {
  const s = summariseSyllabus(content, [])
  it('resolves the track list, a track and a lesson with its position', () => {
    expect(resolveRoute(s, [])).toEqual({ view: 'tracks' })
    expect(resolveRoute(s, ['probe'])).toMatchObject({ view: 'track', track: { track: { id: 'probe' } } })
    expect(resolveRoute(s, ['a2'])).toMatchObject({
      view: 'lesson',
      track: { track: { id: 'ankommen' } },
      lesson: { lesson: { id: 'a2' } },
      position: 2,
    })
  })

  it('falls back to the track list for unknown ids', () => {
    expect(resolveRoute(s, ['nope'])).toEqual({ view: 'tracks' })
  })
})
