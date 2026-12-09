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

  describe('moved routes (#161)', () => {
    it('opens Liked videos from an old link to the video feed game, with Today underneath', () => {
      const { win, nav, changes } = start('/probe/#/speed/video-feed')
      expect(nav.current).toBe('videos')
      expect(changes).toEqual([['videos', true]])
      expect(win.stack).toEqual({ urls: ['/probe/', '/probe/#/videos'], index: 1 })
      win.history.back()
      expect(nav.current).toBe('today')
    })

    it('redirects a followed link to the video feed game, without leaving it in history', () => {
      const { win, nav, changes } = start('/probe/')
      nav.navigate('speed')
      win.followHash('#/speed/video-feed')
      expect(nav.current).toBe('videos')
      expect(changes.at(-1)).toEqual(['videos', false])
      expect(win.stack.urls).toEqual(['/probe/', '/probe/#/speed', '/probe/#/videos'])
    })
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

  it('choosing a tab from Settings pops Settings first, so back still returns to Today', () => {
    const { win, nav, changes } = start()
    nav.navigate('syllabus')
    nav.navigate('settings')
    nav.navigate('progress')
    expect(nav.current).toBe('progress')
    expect(changes.at(-1)).toEqual(['progress', false])
    expect(win.stack.index).toBe(1)
    expect(win.stack.urls.slice(0, 2)).toEqual(['/probe/', '/probe/#/progress'])
    win.history.back()
    expect(nav.current).toBe('today')
    expect(win.stack.index).toBe(0)
  })

  it('choosing Today then a tab from Settings does not grow history', () => {
    const { win, nav } = start()
    nav.navigate('syllabus')
    nav.navigate('settings')
    nav.navigate('today')
    expect(nav.current).toBe('today')
    expect(win.stack.index).toBe(0)
    nav.navigate('phrasebook')
    expect(win.stack).toEqual({ urls: ['/probe/', '/probe/#/phrasebook'], index: 1 })
    win.history.back()
    expect(nav.current).toBe('today')
    expect(win.stack.index).toBe(0)
  })

  it('choosing the tab Settings was opened from returns to that entry', () => {
    const { win, nav, changes } = start()
    nav.navigate('syllabus')
    nav.navigate('settings')
    nav.navigate('syllabus')
    expect(nav.current).toBe('syllabus')
    expect(changes.at(-1)).toEqual(['syllabus', false])
    expect(win.stack.index).toBe(1)
  })

  it('choosing a tab from a deep-linked Settings lands above Today', () => {
    const { win, nav } = start('/probe/#/settings')
    nav.navigate('syllabus')
    expect(win.stack).toEqual({ urls: ['/probe/', '/probe/#/syllabus'], index: 1 })
    win.history.back()
    expect(nav.current).toBe('today')
  })

  it('records entries from plain links so the tab rules still apply', () => {
    const { win, nav } = start()
    win.followHash('#/progress')
    expect(win.history.state).toEqual({ probeScreen: 'progress', aboveStart: true })
    nav.navigate('today')
    expect(nav.current).toBe('today')
    expect(win.stack.index).toBe(0)
  })

  it('keeps a nested route in the URL when recording a plain-link entry', () => {
    const { win, nav } = start()
    win.followHash('#/syllabus/lesson-1')
    expect(nav.current).toBe('syllabus')
    expect(win.stack.urls.at(-1)).toBe('/probe/#/syllabus/lesson-1')
    expect(win.history.state).toEqual({ probeScreen: 'syllabus', aboveStart: true })
  })

  describe('nested routes', () => {
    it('keeps a nested route when a fresh deep link gets Today underneath', () => {
      const { win, nav } = start('/probe/#/syllabus/ankommen')
      expect(nav.current).toBe('syllabus')
      expect(win.stack).toEqual({ urls: ['/probe/', '/probe/#/syllabus/ankommen'], index: 1 })
      win.history.back()
      expect(nav.current).toBe('today')
    })

    it('marks links within the current screen as nested, so back steps out one level', () => {
      const { win, nav, changes } = start()
      nav.navigate('syllabus')
      const before = changes.length
      win.followHash('#/syllabus/ankommen')
      expect(win.history.state).toEqual({ probeScreen: 'syllabus', aboveStart: false, nested: true })
      win.followHash('#/syllabus/lesson-1')
      expect(changes).toHaveLength(before)
      win.history.back()
      expect(win.location.hash).toBe('#/syllabus/ankommen')
      expect(nav.current).toBe('syllabus')
    })

    it('choosing another tab pops nested entries first, so back still returns to Today', () => {
      const { win, nav, changes } = start()
      nav.navigate('syllabus')
      win.followHash('#/syllabus/ankommen')
      win.followHash('#/syllabus/lesson-1')
      nav.navigate('progress')
      expect(nav.current).toBe('progress')
      expect(changes.at(-1)).toEqual(['progress', false])
      expect(win.stack.index).toBe(1)
      expect(win.location.hash).toBe('#/progress')
      win.history.back()
      expect(nav.current).toBe('today')
    })

    it('re-selecting the tab returns to its top level', () => {
      const { win, nav, changes } = start()
      nav.navigate('syllabus')
      win.followHash('#/syllabus/ankommen')
      win.followHash('#/syllabus/lesson-1')
      nav.navigate('syllabus')
      expect(win.stack.index).toBe(1)
      expect(win.location.hash).toBe('#/syllabus')
      expect(changes.at(-1)).toEqual(['syllabus', false])
    })

    it('re-selecting the tab from a deep-linked nested route shows its top level', () => {
      const { win, nav } = start('/probe/#/syllabus/ankommen')
      nav.navigate('syllabus')
      expect(win.stack).toEqual({ urls: ['/probe/', '/probe/#/syllabus'], index: 1 })
      win.history.back()
      expect(nav.current).toBe('today')
    })

    it('Settings opened from a nested route returns there', () => {
      const { win, nav } = start()
      nav.navigate('syllabus')
      win.followHash('#/syllabus/ankommen')
      nav.navigate('settings')
      win.history.back()
      expect(win.location.hash).toBe('#/syllabus/ankommen')
    })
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

  describe('with asynchronous back(), as in browsers', () => {
    function startDeferred(url?: string) {
      const win = new FakeWindow(url, { deferBack: true })
      const changes: [ScreenId, boolean][] = []
      const nav = startNavigation(win, (screen, { initial }) => changes.push([screen, initial]))
      return { win, nav, changes }
    }

    it('a single Today tap from a tab goes back once', () => {
      const { win, nav, changes } = startDeferred()
      nav.navigate('syllabus')
      nav.navigate('today')
      win.flush()
      expect(nav.current).toBe('today')
      expect(win.stack.index).toBe(0)
      expect(win.exited).toBe(false)
      expect(changes.at(-1)).toEqual(['today', false])
    })

    it('a double tap on Today from a tab does not leave the app', () => {
      const { win, nav, changes } = startDeferred()
      nav.navigate('syllabus')
      nav.navigate('today')
      nav.navigate('today')
      win.flush()
      expect(win.exited).toBe(false)
      expect(nav.current).toBe('today')
      expect(win.stack).toEqual({ urls: ['/probe/', '/probe/#/syllabus'], index: 0 })
      expect(changes.at(-1)).toEqual(['today', false])
    })

    it('a double tap on a tab from a deep-linked Settings ends on that tab', () => {
      const { win, nav, changes } = startDeferred('/probe/#/settings')
      nav.navigate('syllabus')
      nav.navigate('syllabus')
      win.flush()
      expect(win.exited).toBe(false)
      expect(nav.current).toBe('syllabus')
      expect(changes.at(-1)).toEqual(['syllabus', false])
      expect(win.stack).toEqual({ urls: ['/probe/', '/probe/#/syllabus'], index: 1 })
      win.history.back()
      win.flush()
      expect(nav.current).toBe('today')
    })

    it('the last tap wins while a pop is in flight', () => {
      const { win, nav } = startDeferred()
      nav.navigate('syllabus')
      nav.navigate('settings')
      nav.navigate('progress')
      nav.navigate('phrasebook')
      win.flush()
      expect(nav.current).toBe('phrasebook')
      expect(win.stack.index).toBe(1)
      expect(win.stack.urls.slice(0, 2)).toEqual(['/probe/', '/probe/#/phrasebook'])
    })

    it('pops each nested level once when popstate and hashchange both fire', () => {
      const { win, nav, changes } = startDeferred()
      nav.navigate('syllabus')
      win.followHash('#/syllabus/ankommen')
      win.followHash('#/syllabus/lesson-1')
      nav.navigate('today')
      win.flush()
      expect(win.exited).toBe(false)
      expect(nav.current).toBe('today')
      expect(win.stack.index).toBe(0)
      expect(changes.at(-1)).toEqual(['today', false])
    })

    it('a tab chosen from a nested route lands above Today', () => {
      const { win, nav } = startDeferred()
      nav.navigate('syllabus')
      win.followHash('#/syllabus/ankommen')
      nav.navigate('phrasebook')
      win.flush()
      expect(nav.current).toBe('phrasebook')
      expect(win.stack.index).toBe(1)
      expect(win.location.hash).toBe('#/phrasebook')
    })

    it('handles popstate followed by hashchange for back and for plain links', () => {
      const { win, nav, changes } = startDeferred()
      win.followHash('#/progress')
      expect(nav.current).toBe('progress')
      expect(changes.filter(([s]) => s === 'progress')).toHaveLength(1)
      nav.navigate('today')
      win.flush()
      expect(nav.current).toBe('today')
      expect(win.stack.index).toBe(0)
      expect(changes.filter(([s]) => s === 'today')).toHaveLength(2)
    })
  })
})
