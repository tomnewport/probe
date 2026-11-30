import type { NavWindow } from './navigation'

/** In-memory stand-in for window.history and window.location, for navigation tests. */
export class FakeWindow implements NavWindow {
  location = { pathname: '', search: '', hash: '' }
  entries: { state: unknown; url: string }[]
  index = 0
  history: NavWindow['history']
  private listeners: Record<string, (() => void)[]> = {}

  constructor(url = '/probe/') {
    this.entries = [{ state: null, url }]
    this.setLocation(url)
    const win = this
    this.history = {
      get state() {
        return win.entries[win.index].state
      },
      pushState(state, _, url) {
        win.entries = win.entries.slice(0, win.index + 1)
        win.entries.push({ state: structuredClone(state), url })
        win.index++
        win.setLocation(url)
      },
      replaceState(state, _, url) {
        win.entries[win.index] = { state: structuredClone(state), url }
        win.setLocation(url)
      },
      back() {
        if (win.index === 0) return
        win.index--
        win.setLocation(win.entries[win.index].url)
        win.fire('popstate')
      },
    }
  }

  addEventListener(type: string, listener: () => void) {
    ;(this.listeners[type] ??= []).push(listener)
  }

  /** As if the learner followed a plain `<a href="#...">` or edited the address bar. */
  followHash(hash: string) {
    this.history.pushState(null, '', `${this.location.pathname}${hash}`)
    this.fire('hashchange')
  }

  /** URLs of the history entries, and which one is current. */
  get stack() {
    return { urls: this.entries.map((e) => e.url), index: this.index }
  }

  private fire(type: string) {
    for (const listener of this.listeners[type] ?? []) listener()
  }

  private setLocation(url: string) {
    const u = new URL(url, 'https://example.test')
    this.location.pathname = u.pathname
    this.location.search = u.search
    this.location.hash = u.hash
  }
}
