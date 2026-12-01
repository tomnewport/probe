import type { ContentBundle } from '../content/schema'
import { setLessonActive } from '../shell/lesson'
import type { NavWindow } from '../shell/navigation'
import { nestedPath, parseHash, type ScreenId } from '../shell/routes'
import { pageTitle } from '../shell/shell'
import type { Minigame, RewardHook } from './minigame'
import { MINIGAMES } from './registry'
import { runMinigame, type MinigameRun } from './runner'

export interface SpeedOptions {
  /** The element inside the Speed screen, below its `h1`, that the views render into. */
  root: HTMLElement
  win: Pick<NavWindow, 'location' | 'addEventListener'>
  content: Promise<ContentBundle>
  games?: readonly Minigame[]
  random?: () => number
  now?: () => number
  /** The reward hook, called once each time a round ends. */
  onReward?: RewardHook
}

export interface Speed {
  /** Call whenever the shell shows a screen; returns when Speed has re-rendered. */
  onScreen(screen: ScreenId): Promise<void>
}

const SCREEN: ScreenId = 'speed'
export const speedHash = `#/${SCREEN}`
export const gameHash = (id: string) => `${speedHash}/${encodeURIComponent(id)}`

/**
 * The Speed screen (`#/speed`, reached from Today): every minigame, each playable in one
 * tap, and a game being played (`#/speed/<game id>`). The game reads the precached
 * content bundle, so it works offline. While a round is going the lesson is marked
 * active, so the reload prompt waits; leaving the screen stops the round.
 */
export function mountSpeed({
  root,
  win,
  content,
  games = MINIGAMES,
  random = Math.random,
  now = Date.now,
  onReward,
}: SpeedOptions): Speed {
  const doc = root.ownerDocument
  let token = 0
  let run: MinigameRun | null = null
  let renderedHash: string | null = null
  // Whether Speed is the screen the shell is showing. Until it is, a hash change to
  // `#/speed…` is the shell's to handle: it then calls onScreen, which renders once.
  let shown = false
  // Whether the shell has shown any screen yet (start-up moves no focus).
  let started = false

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
  }
  const link = (href: string, text: string, className?: string) => {
    const a = el('a', text, className)
    a.href = href
    return a
  }
  const screenLabel = () => root.closest('section')?.querySelector('h1')?.textContent?.trim() || 'Speed'
  const setTitle = (...labels: string[]) => {
    doc.title = pageTitle(...labels, screenLabel())
  }
  const stopRun = () => {
    run?.stop()
    run = null
    setLessonActive(false)
  }

  const listView = () => {
    if (games.length === 0) {
      root.replaceChildren(el('p', 'No games yet.'))
    } else {
      const list = el('ul', undefined, 'minigame-list')
      list.setAttribute('aria-label', 'Games')
      for (const game of games) {
        const item = el('li')
        const play = link(gameHash(game.id), 'Play', 'minigame-play')
        // The name starts with the visible label, then adds the game (WCAG 2.5.3).
        play.setAttribute('aria-label', `Play: ${game.title}`)
        item.append(el('span', game.title, 'minigame-title'), ' ', el('span', game.description, 'minigame-description'), play)
        list.append(item)
      }
      root.replaceChildren(el('p', 'Short bonus games. Each one is still practice.'), list)
    }
    setTitle()
    return null
  }

  const gameView = (game: Minigame, bundle: ContentBundle) => {
    const h2 = el('h2', game.title)
    h2.tabIndex = -1
    const area = el('div', undefined, 'minigame')
    root.replaceChildren(link(speedHash, 'All games', 'minigame-up'), h2, area)
    setTitle(game.title)
    const play = () => {
      setLessonActive(true)
      run = runMinigame({
        root: area,
        game,
        content: bundle,
        random,
        now,
        onReward,
        onEnd: ({ score }) => {
          run = null
          setLessonActive(false)
          const result = el('p', `Final score: ${score}`, 'minigame-result')
          result.tabIndex = -1
          const again = el('button', 'Play again', 'minigame-again')
          again.type = 'button'
          again.addEventListener('click', () => {
            play()
            h2.focus()
          })
          area.replaceChildren(result, again)
          result.focus()
        },
      })
      if (run.ended) {
        // The game couldn't start.
        run = null
        setLessonActive(false)
      }
    }
    play()
    return h2
  }

  const notFoundView = () => {
    root.replaceChildren(el('p', 'That game isn’t available.'), link(speedHash, 'All games', 'minigame-up'))
    setTitle()
    return null
  }

  /**
   * `focus`: 'target' moves focus to the view's heading (the game's `h2`, or the screen's
   * `h1` otherwise); 'game' moves it only to a game's `h2`, leaving the shell's focus on
   * the `h1` for the other views; 'none' leaves focus alone.
   */
  async function render(focus: 'target' | 'game' | 'none'): Promise<void> {
    const mine = ++token
    stopRun()
    renderedHash = win.location.hash
    let target: HTMLElement | null
    try {
      const bundle = await content
      if (mine !== token) return
      const [id] = nestedPath(win.location.hash)
      if (id === undefined) target = listView()
      else {
        const game = games.find((g) => g.id === id)
        target = game ? gameView(game, bundle) : notFoundView()
      }
    } catch {
      if (mine !== token) return
      root.replaceChildren(el('p', 'Games are unavailable right now.'))
      setTitle()
      target = null
    }
    if (focus === 'game' && target) target.focus()
    else if (focus === 'target') {
      const h = target ?? root.closest('section')?.querySelector<HTMLElement>('h1')
      if (h) {
        h.tabIndex = -1
        h.focus()
      }
    }
  }

  // Links between the list and a game, and back/forward between them.
  const onLocation = () => {
    if (!shown || parseHash(win.location.hash) !== SCREEN || win.location.hash === renderedHash) return
    void render('target')
  }
  win.addEventListener('popstate', onLocation)
  win.addEventListener('hashchange', onLocation)

  return {
    onScreen(screen) {
      const initial = !started
      started = true
      if (screen === SCREEN) {
        shown = true
        // Arriving at a game from another screen focuses the game, as a Play from the list does.
        return render(initial ? 'none' : 'game')
      }
      // Leaving Speed stops any round in progress.
      shown = false
      token++
      renderedHash = null
      if (run) stopRun()
      return Promise.resolve()
    },
  }
}
