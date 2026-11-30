import { START, hashFor, isTab, parseHash, type ScreenId } from './routes'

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
 * - A deep link to a screen other than Today gets Today inserted underneath it, so
 *   back goes to Today instead of out of the app.
 *
 * Calls `onChange` once at start-up (initial: true) and after every change of screen,
 * including back/forward and edited hashes.
 */
export function startNavigation(win: NavWindow, onChange: ScreenChange): Navigator {
  const { history, location } = win
  const url = (screen: ScreenId) => `${location.pathname}${location.search}${hashFor(screen)}`
  const write = (method: 'pushState' | 'replaceState', screen: ScreenId, aboveStart: boolean) =>
    history[method]({ probeScreen: screen, aboveStart } satisfies EntryState, '', url(screen))
  const entry = (): EntryState =>
    isEntryState(history.state) ? history.state : { probeScreen: current, aboveStart: false }

  let current = parseHash(location.hash) ?? START
  if (parseHash(location.hash) === null) {
    write('replaceState', START, false)
  } else if (!isEntryState(history.state)) {
    if (current === START) {
      write('replaceState', START, false)
    } else {
      // Fresh deep link: put Today underneath so back lands there.
      write('replaceState', START, false)
      write('pushState', current, true)
    }
  }

  // Back/forward, or a hash edited by hand or followed from a plain link.
  const sync = () => {
    let screen = parseHash(location.hash)
    if (screen === null) {
      screen = START
      write('replaceState', START, false)
    }
    if (screen === current) return
    current = screen
    onChange(screen, { initial: false })
  }
  win.addEventListener('popstate', sync)
  win.addEventListener('hashchange', sync)

  onChange(current, { initial: true })

  return {
    get current() {
      return current
    },
    navigate(target) {
      if (target !== current) {
        const { aboveStart } = entry()
        if (target === START && aboveStart) {
          // Return to the existing Today entry; popstate calls sync().
          history.back()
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
}
