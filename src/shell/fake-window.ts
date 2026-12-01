import type { NavWindow } from './navigation'

export interface FakeWindowOptions {
  /**
   * Behave like a browser: `back()` only queues the traversal (run it with `flush()`),
   * and traversals or followed links between different hashes fire `popstate` then
   * `hashchange`. By default `back()` is synchronous and fires only `popstate`.
   */
  deferBack?: boolean
}

/** In-memory stand-in for window.history and window.location, for navigation tests. */
export class FakeWindow implements NavWindow {
  location = { pathname: '', search: '', hash: '' }
  entries: { state: unknown; url: string }[]
  index = 0
  /** Set when back() runs past the first entry, which in a browser leaves the app. */
  exited = false
  history: NavWindow['history']
  private listeners: Record<string, (() => void)[]> = {}
  private readonly deferBack: boolean
  private queued = 0

  constructor(url = '/probe/', { deferBack = false }: FakeWindowOptions = {}) {
    this.deferBack = deferBack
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
        if (win.deferBack) win.queued++
        else win.traverseBack()
      },
    }
  }

  addEventListener(type: string, listener: () => void) {
    ;(this.listeners[type] ??= []).push(listener)
  }

  /** As if the learner followed a plain `<a href="#...">` or edited the address bar. */
  followHash(hash: string) {
    this.history.pushState(null, '', `${this.location.pathname}${hash}`)
    if (this.deferBack) this.fire('popstate')
    this.fire('hashchange')
  }

  /**
   * Like `followHash`, but as a browser dispatches its own events: pending promise
   * callbacks run after each listener returns (a microtask checkpoint), before the
   * next listener is called. Use it when the order of async work across listeners matters.
   */
  async followHashAsync(hash: string) {
    this.history.pushState(null, '', `${this.location.pathname}${hash}`)
    if (this.deferBack) await this.fireAsync('popstate')
    await this.fireAsync('hashchange')
  }

  /** Run the traversals queued by `back()` in deferred mode, one at a time. */
  flush() {
    while (this.queued > 0) {
      this.queued--
      this.traverseBack()
    }
  }

  private traverseBack() {
    if (this.index === 0) {
      this.exited = true
      return
    }
    const oldHash = this.location.hash
    this.index--
    this.setLocation(this.entries[this.index].url)
    this.fire('popstate')
    if (this.deferBack && this.location.hash !== oldHash) this.fire('hashchange')
  }

  /** URLs of the history entries, and which one is current. */
  get stack() {
    return { urls: this.entries.map((e) => e.url), index: this.index }
  }

  private fire(type: string) {
    for (const listener of this.listeners[type] ?? []) listener()
  }

  private async fireAsync(type: string) {
    for (const listener of [...(this.listeners[type] ?? [])]) {
      listener()
      for (let i = 0; i < 20; i++) await Promise.resolve()
    }
  }

  private setLocation(url: string) {
    const u = new URL(url, 'https://example.test')
    this.location.pathname = u.pathname
    this.location.search = u.search
    this.location.hash = u.hash
  }
}
