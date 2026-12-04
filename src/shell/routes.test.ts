import { describe, expect, it } from 'vitest'
import { hashFor, isTab, movedHash, nestedPath, parseHash, TABS } from './routes'

describe('routes', () => {
  it('has the four tabs in order', () => {
    expect(TABS).toEqual(['today', 'syllabus', 'phrasebook', 'progress'])
  })

  it.each([
    ['', 'today'],
    ['#', 'today'],
    ['#/', 'today'],
    ['#/today', 'today'],
    ['#/syllabus', 'syllabus'],
    ['#/phrasebook', 'phrasebook'],
    ['#/progress', 'progress'],
    ['#/settings', 'settings'],
    ['#/speed', 'speed'],
    ['#/speed/dispo-uhr', 'speed'],
    ['#/reviews', 'reviews'],
    ['#/videos', 'videos'],
    ['#/syllabus/lesson-1', 'syllabus'],
    ['#/progress?x=1', 'progress'],
    ['#/nowhere', null],
    ['#/Syllabus', null],
    ['#/%E0', null],
    ['#/%', null],
    ['#/%73yllabus', 'syllabus'],
  ])('parses %j as %j', (hash, screen) => {
    expect(parseHash(hash)).toBe(screen)
  })

  it('round-trips every screen through its hash', () => {
    for (const screen of [...TABS, 'settings', 'speed', 'reviews', 'videos'] as const) {
      expect(parseHash(hashFor(screen))).toBe(screen)
    }
    expect(hashFor('today')).toBe('')
  })

  it('redirects the old video feed game to Liked videos (#161), and nothing else', () => {
    expect(movedHash('#/speed/video-feed')).toBe('#/videos')
    expect(movedHash('#/speed/video-feed/')).toBe('#/videos')
    expect(movedHash('#/speed/video-feed?x=1')).toBe('#/videos')
    expect(movedHash('#/speed')).toBeNull()
    expect(movedHash('#/speed/dispo-uhr')).toBeNull()
    expect(movedHash('#/videos')).toBeNull()
    expect(movedHash('')).toBeNull()
  })

  it('knows which screens are tabs', () => {
    expect(isTab('progress')).toBe(true)
    expect(isTab('settings')).toBe(false)
  })

  it.each([
    ['#/syllabus', []],
    ['#/syllabus/', []],
    ['#/syllabus/ankommen', ['ankommen']],
    ['#/syllabus/ankommen.pfoertner.vocab?x=1', ['ankommen.pfoertner.vocab']],
    ['#/syllabus/a%20b/c', ['a b', 'c']],
    ['#/syllabus/%E0%A4%A', []],
  ])('nestedPath(%j) is %j', (hash, path) => {
    expect(nestedPath(hash)).toEqual(path)
  })
})
