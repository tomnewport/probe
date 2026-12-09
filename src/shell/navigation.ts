import { START, hashFor, isTab, movedHash, parseHash, type ScreenId } from './routes'

/** The parts of `window` the navigator uses, so tests can pass a fake. */
export interface NavWindow {
  location: { pathname: string; search: string; hash: string }
  history: {
    readonly state: unknown
    pushState(state: unknown, unused: string, url: string): void
    replaceState(state: unknown, unused: string, url: string): void
    back(): void
  }
  addEventListener(type: 'popstate' | 'hashchange', listener: () => void): void
}

/** Stored in each history entry the navigator writes. */
interface EntryState {
  probeScreen: ScreenId
  /** The entry directly below this one is the start screen (Today). */
  aboveStart: boolean
  /**
   * A nested route (such as `#/syllabus/<track id>`) followed from a link on the same
   * screen, so the entry directly below belongs to the same screen.
   */
  nested?: boolean
}

const isEntryState = (s: unknown): s is EntryState =>
  typeof s === 'object' && s !== null && 'probeScreen' in s && 'aboveStart' in s

export interface Navigator {
  readonly current: ScreenId
  /** Go to a screen, as when the learner picks it in the navigation. */
  navigate(screen: ScreenId): void
}

export type ScreenChange = (screen: ScreenId, opts: { initial: boolean }) => void

/**
 * History handling for the shell, following Android's bottom-navigation pattern:
 *
 * - Moving between tabs replaces the current entry, so the history never grows
 *   with tab switches. Back from any tab returns to Today; back from Today leaves
 *   the app.
 * - Settings (not a tab) is pushed on top, so back returns to where it was opened.
 *   Choosing a tab from Settings first pops Settings, then switches tabs as usual.
 * - A deep link to a screen other than Today gets Today inserted underneath it, so
 *   back goes to Today instead of out of the app.
 * - Links within a screen to its nested routes (`#/syllabus/<id>`) push entries, so
 *   back steps out one level. Choosing a tab first pops those entries, so the rules
 *   above still hold; re-selecting the current tab returns to its top level.
 *
 * Calls `onChange` once at start-up (initial: true) and after every change of screen,
 * including back/forward and edited hashes.
 */
export function startNavigation(win: NavWindow, onChange: ScreenChange): Navigator {
  const { history, location } = win
  const url = (screen: ScreenId) => `${location.pathname}${location.search}${hashFor(screen)}`
  const write = (method: 'pushState' | 'replaceState', screen: ScreenId, aboveStart: boolean) => {
    history[method]({ probeScreen: screen, aboveStart } satisfies EntryState, '', url(screen))
    lastHash = location.hash
  }
  const entry = (): EntryState =>
    isEntryState(history.state) ? history.state : { probeScreen: current, aboveStart: false }
  // A moved route (an old link or bookmark) is replaced by where it lives now, as a fresh entry.
  const redirect = () => {
    const moved = movedHash(location.hash)
    if (moved !== null) history.replaceState(null, '', `${location.pathname}${location.search}${moved}`)
  }
  redirect()
  // The hash the last event or write left us on; see the hashchange listener.
  let lastHash = location.hash

  let current = parseHash(location.hash) ?? START
  if (parseHash(location.hash) === null) {
    write('replaceState', START, false)
  } else if (!isEntryState(history.state)) {
    if (current === START) {
      write('replaceState', START, false)
    } else {
      // Fresh deep link: put Today underneath so back lands there, keeping any nested route.
      const deepLink = `${location.pathname}${location.search}${location.hash}`
      write('replaceState', START, false)
      history.pushState({ probeScreen: current, aboveStart: true } satisfies EntryState, '', deepLink)
    }
  }
  lastHash = location.hash

  // A screen chosen while a history.back() of ours was in flight, applied once the
  // pop lands (the last tap wins).
  let pending: ScreenId | null = null
  // A history.back() of ours is in flight: traversal is asynchronous in browsers, so
  // `current` is stale until popstate arrives and must not trigger a second back().
  let popping = false
  const back = () => {
    popping = true
    history.back()
  }

  // Back/forward, or a hash edited by hand or followed from a plain link.
  const sync = () => {
    popping = false
    redirect()
    let screen = parseHash(location.hash)
    if (screen === null) {
      screen = START
      write('replaceState', START, false)
    } else if (!isEntryState(history.state)) {
      // An entry from a plain link or the address bar: record it like one of ours,
      // keeping its URL (which may hold a nested route). A link within the current
      // screen goes one level deeper into it.
      const state: EntryState = { probeScreen: screen, aboveStart: current === START }
      if (screen === current && screen !== START) state.nested = true
      history.replaceState(state, '', `${location.pathname}${location.search}${location.hash}`)
    }
    lastHash = location.hash
    if (pending !== null) {
      const target = pending
      pending = null
      current = screen
      api.navigate(target)
      return
    }
    if (screen === current) return
    current = screen
    onChange(screen, { initial: false })
  }
  win.addEventListener('popstate', sync)
  // Browsers fire hashchange after popstate for the same traversal. Skip it when
  // popstate has already handled this hash, or a back() it started would run twice.
  win.addEventListener('hashchange', () => {
    if (location.hash !== lastHash) sync()
  })

  onChange(current, { initial: true })

  const api: Navigator = {
    get current() {
      return current
    },
    navigate(target) {
      if (popping) {
        // Still traversing from an earlier tap; sync() applies this once it lands.
        pending = target
        return
      }
      if (isTab(target) && entry().nested) {
        // In a nested route: pop back to the screen's own entry first; sync() then
        // carries on (popping again if needed) so the tab rules below still hold.
        pending = target
        back()
        return
      }
      if (target === current && location.hash !== hashFor(target)) {
        // Re-selecting the tab from a deep-linked nested route: show the screen's top level.
        write('replaceState', target, entry().aboveStart)
      }
      if (target !== current && !isTab(current) && isTab(target)) {
        // Leaving Settings for a tab: pop Settings first; sync() then switches tabs.
        pending = target
        back()
        return
      }
      if (target !== current) {
        const { aboveStart } = entry()
        if (target === START && aboveStart) {
          // Return to the existing Today entry; popstate calls sync().
          back()
          return
        }
        if (current === START || !isTab(target)) {
          write('pushState', target, current === START)
        } else {
          write('replaceState', target, target === START ? false : aboveStart)
        }
        current = target
      }
      onChange(current, { initial: false })
    },
  }
  return api
}
