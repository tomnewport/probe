import type { CastEntry } from '../content/characters'
import type { ContentBundle } from '../content/schema'
import { SPEED_DRILLS, type SpeedDrill, type SpeedDrillContext, type SpeedDrillSession } from '../speed/drills'
import { setLessonActive, setSessionHeading } from '../shell/lesson'
import type { NavWindow } from '../shell/navigation'
import { movedHash, nestedPath, parseHash, type ScreenId } from '../shell/routes'
import { pageTitle } from '../shell/shell'
import type { Minigame, MinigameRepository, RewardHook } from './minigame'
import { MINIGAMES } from './registry'
import type { ReactionHost } from '../media/character-reaction'
import { runMinigame, type MinigameRun } from './runner'
import type { SessionPlan } from '../today/session'
import { sessionView } from '../today/session-view'

export interface SpeedOptions {
  /** The element inside the Speed screen, below its `h1`, that the views render into. */
  root: HTMLElement
  win: Pick<NavWindow, 'location' | 'addEventListener'>
  content: Promise<ContentBundle>
  games?: readonly Minigame[]
  /** The Speed drills, listed above the games; each shares the `#/speed/<id>` routes. */
  drills?: readonly SpeedDrill[]
  /** Where the drills store their answers as attempts. */
  repo?: Promise<MinigameRepository>
  /** App base URL, for the drills' audio clips and score files. Defaults to `/`. */
  base?: string
  /** The cast (`content/cast.json`), for the games' character pictures. */
  cast?: Promise<readonly CastEntry[] | undefined>
  /** Overrides for what the drills are given (e.g. `playAudio`, `fetchFn` in tests). */
  drillOptions?: Partial<Pick<SpeedDrillContext, 'playAudio' | 'fetchFn' | 'createNoise'>>
  random?: () => number
  now?: () => number
  /** The reward hook, called once each time a round ends. */
  onReward?: RewardHook
  /** Makes a host character for each game round (#117); none when absent or it returns undefined. */
  reactions?: () => ReactionHost | undefined
  /**
   * Today's session: a finished drill counts as a Speed step and a finished game as the bonus,
   * and the result offers Continue for the session's next step. Without it, links back to Speed.
   */
  session?: {
    log(kind: 'speed' | 'bonus'): Promise<void>
    plan(): Promise<SessionPlan>
  }
}

export interface Speed {
  /** Call whenever the shell shows a screen; returns when Speed has re-rendered. */
  onScreen(screen: ScreenId): Promise<void>
}

const SCREEN: ScreenId = 'speed'
export const speedHash = `#/${SCREEN}`
export const gameHash = (id: string) => `${speedHash}/${encodeURIComponent(id)}`

/** The route of a Speed drill: drills and games share `#/speed/<id>`. */
export const drillHash = gameHash
/** Today's hash: the start screen, as the tab bar links to it. */
const todayHash = '#/'

/**
 * The Speed screen (`#/speed`, reached from Today): the Speed drills and every minigame,
 * each playable in one tap, and a drill or game being played (`#/speed/<id>`). A drill's
 * answers are stored as attempts through `repo`. The game reads the precached
 * content bundle, so it works offline. While a round is going the lesson is marked
 * active, so the reload prompt waits; leaving the screen stops the round.
 */
export function mountSpeed({
  root,
  win,
  content,
  games = MINIGAMES,
  drills = SPEED_DRILLS,
  repo,
  base = '/',
  cast,
  drillOptions = {},
  random = Math.random,
  now = Date.now,
  onReward,
  reactions,
  session,
}: SpeedOptions): Speed {
  const doc = root.ownerDocument
  let token = 0
  let run: MinigameRun | null = null
  let drillSession: SpeedDrillSession | null = null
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
    drillSession?.stop()
    drillSession = null
    setLessonActive(false)
  }

  /** After a drill or game: count it towards today's session, then offer Continue (or `fallback`). */
  const continueAfter = async (kind: 'speed' | 'bonus', area: HTMLElement, mine: number, fallback: () => void) => {
    if (!session) return fallback()
    try {
      await session.log(kind).catch(() => undefined)
      const plan = await session.plan()
      if (mine !== token) return
      area.append(sessionView(doc, plan, { level: 3, id: 'speed-session' }))
    } catch {
      if (mine === token) fallback()
    }
  }

  const playList = (label: string, entries: readonly { id: string; title: string; description: string }[], className: string) => {
    const list = el('ul', undefined, 'minigame-list')
    list.setAttribute('aria-label', label)
    for (const entry of entries) {
      const item = el('li')
      const play = link(gameHash(entry.id), 'Play', className)
      // The name starts with the visible label, then adds the game (WCAG 2.5.3).
      play.setAttribute('aria-label', `Play: ${entry.title}`)
      item.append(el('span', entry.title, 'minigame-title'), ' ', el('span', entry.description, 'minigame-description'), play)
      list.append(item)
    }
    return list
  }

  const listView = (bundle: ContentBundle) => {
    const playable = drills.filter((d) => d.available(bundle))
    const drillPart = playable.length ? [el('h2', 'Drills'), playList('Drills', playable, 'minigame-play drill-play')] : []
    const gamePart =
      games.length === 0
        ? [el('p', 'No games yet.')]
        : [el('p', 'Short bonus games. Each one is still practice.'), playList('Games', games, 'minigame-play')]
    if (drillPart.length) gamePart.unshift(el('h2', 'Games'))
    root.replaceChildren(...drillPart, ...gamePart)
    setTitle()
    return null
  }

  const drillView = (drill: SpeedDrill, bundle: ContentBundle) => {
    const h2 = el('h2', drill.title)
    setSessionHeading({ title: drill.title, subtitle: 'Speed drill' })
    h2.tabIndex = -1
    const area = el('div', undefined, 'minigame speed-drill')
    root.replaceChildren(link(speedHash, 'All drills', 'minigame-up'), h2, area)
    setTitle(drill.title)
    // The drill couldn't start or failed part-way: say so, focused so it's announced.
    const fail = (message: string) => {
      drillSession = null
      setLessonActive(false)
      const note = el('p', message, 'speed-drill-error')
      note.tabIndex = -1
      const next = el('nav', undefined, 'speed-drill-next')
      next.setAttribute('aria-label', 'After the drill')
      next.append(link(speedHash, 'Back to Speed', 'today-action'), link(todayHash, 'Today', 'today-action'))
      area.replaceChildren(note, next)
      note.focus()
    }
    const play = async () => {
      const mine = token
      const learner = repo ? await repo.catch(() => undefined) : undefined
      if (mine !== token) return
      setLessonActive(true)
      area.replaceChildren()
      const board = el('div', undefined, 'speed-drill-board')
      area.append(board)
      try {
        drillSession = drill.start({
          root: board,
          content: bundle,
          repo: learner,
          random,
          base,
          ...drillOptions,
          onComplete: () => {
            drillSession = null
            setLessonActive(false)
            // The drill shows its result; then where to go next.
            const again = el('button', 'Play again', 'minigame-again')
            again.type = 'button'
            again.addEventListener('click', () => {
              void play().then(() => h2.focus())
            })
            const next = el('nav', undefined, 'speed-drill-next')
            next.setAttribute('aria-label', 'After the drill')
            next.append(again)
            area.append(next)
            void continueAfter('speed', area, mine, () => next.append(link(speedHash, 'Back to Speed', 'today-action'), link(todayHash, 'Today', 'today-action')))
          },
          onError: (message) => {
            if (mine === token) fail(message)
          },
        })
      } catch {
        fail('This drill couldn’t start.')
      }
    }
    void play()
    return h2
  }

  const gameView = (game: Minigame, bundle: ContentBundle) => {
    const h2 = el('h2', game.title)
    setSessionHeading({ title: game.title, subtitle: 'Bonus game' })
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
        repo,
        base,
        cast,
        random,
        now,
        onReward,
        reactions: reactions?.(),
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
          void continueAfter('bonus', area, token, () => area.append(link(speedHash, 'All games', 'today-action')))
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
    root.replaceChildren(el('p', 'That drill or game isn’t available.'), link(speedHash, 'All drills and games', 'minigame-up'))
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
      if (id === undefined) target = listView(bundle)
      else {
        const drill = drills.find((d) => d.id === id && d.available(bundle))
        const game = games.find((g) => g.id === id)
        target = drill ? drillView(drill, bundle) : game ? gameView(game, bundle) : notFoundView()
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
    // A moved route (the old video feed game) is the shell's to redirect.
    if (movedHash(win.location.hash) !== null) return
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
      if (run || drillSession) stopRun()
      return Promise.resolve()
    },
  }
}
