import { describe, expect, it } from 'vitest'
import { FakeWindow } from './fake-window'
import { startNavigation } from './navigation'
import type { ScreenId } from './routes'

function start(url?: string) {
  const win = new FakeWindow(url)
  const changes: [ScreenId, boolean][] = []
  const nav = startNavigation(win, (screen, { initial }) => changes.push([screen, initial]))
  return { win, nav, changes }
}

describe('startNavigation', () => {
  it('starts on Today at the base path without adding history', () => {
    const { win, nav, changes } = start('/probe/')
    expect(nav.current).toBe('today')
    expect(changes).toEqual([['today', true]])
    expect(win.stack).toEqual({ urls: ['/probe/'], index: 0 })
  })

  it('switching tabs does not grow history; back from any tab returns to Today', () => {
    const { win, nav, changes } = start()
    nav.navigate('syllabus')
    nav.navigate('phrasebook')
    nav.navigate('progress')
    expect(win.stack).toEqual({ urls: ['/probe/', '/probe/#/progress'], index: 1 })
    win.history.back()
    expect(nav.current).toBe('today')
    expect(win.location.hash).toBe('')
    expect(changes.at(-1)).toEqual(['today', false])
  })

  it('choosing Today from another tab goes back rather than adding an entry', () => {
    const { win, nav } = start()
    nav.navigate('syllabus')
    nav.navigate('today')
    expect(nav.current).toBe('today')
    expect(win.stack).toEqual({ urls: ['/probe/', '/probe/#/syllabus'], index: 0 })
  })

  it('a fresh deep link gets Today underneath it', () => {
    const { win, nav, changes } = start('/probe/#/phrasebook')
    expect(nav.current).toBe('phrasebook')
    expect(changes).toEqual([['phrasebook', true]])
    expect(win.stack).toEqual({ urls: ['/probe/', '/probe/#/phrasebook'], index: 1 })
    win.history.back()
    expect(nav.current).toBe('today')
  })

  it('reloading a deep link does not add history again', () => {
    const first = start('/probe/#/progress')
    const reloaded = new FakeWindow()
    reloaded.entries = first.win.entries
    reloaded.index = first.win.index
    reloaded.location = { ...first.win.location }
    startNavigation(reloaded, () => {})
    expect(reloaded.stack).toEqual(first.win.stack)
  })

  it('replaces an unknown route with Today', () => {
    const { win, nav } = start('/probe/#/nowhere')
    expect(nav.current).toBe('today')
    expect(win.stack).toEqual({ urls: ['/probe/'], index: 0 })
  })

  it('pushes Settings so back returns to where it was opened', () => {
    const { win, nav } = start()
    nav.navigate('syllabus')
    nav.navigate('settings')
    expect(win.stack.urls).toEqual(['/probe/', '/probe/#/syllabus', '/probe/#/settings'])
    win.history.back()
    expect(nav.current).toBe('syllabus')
    win.history.back()
    expect(nav.current).toBe('today')
  })

  it('follows plain hash links and hand-edited hashes', () => {
    const { win, nav, changes } = start()
    win.followHash('#/progress')
    expect(nav.current).toBe('progress')
    expect(changes.at(-1)).toEqual(['progress', false])
    win.followHash('#/bogus')
    expect(nav.current).toBe('today')
    expect(win.location.hash).toBe('')
  })

  it('re-selecting the current tab changes nothing but still notifies (to move focus)', () => {
    const { win, nav, changes } = start()
    nav.navigate('syllabus')
    const before = win.stack
    nav.navigate('syllabus')
    expect(win.stack).toEqual(before)
    expect(changes.at(-1)).toEqual(['syllabus', false])
  })

  it('keeps the query string and base path in URLs', () => {
    const { win, nav } = start('/probe/?utm=x')
    nav.navigate('syllabus')
    expect(win.stack.urls.at(-1)).toBe('/probe/?utm=x#/syllabus')
  })
})
