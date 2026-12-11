// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ContentBundle } from '../content/schema'
import { FakeWindow } from '../shell/fake-window'
import { isLessonActive, setLessonActive } from '../shell/lesson'
import { mountShell } from '../shell/shell'
import type { Minigame, MinigameContext, MinigameResult } from './minigame'
import { MINIGAMES } from './registry'
import { runMinigame } from './runner'
import { mountSpeed } from './speed'
import { SPEED_DRILLS, type SpeedDrill } from '../speed/drills'

// Test against the real markup in index.html and the real content bundle.
const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8')
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g, '')
const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../content/bundle.json'), 'utf8')) as ContentBundle

const NOW = new Date(2026, 10, 30, 12).getTime()
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}
const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim()
const screen = () => document.querySelector<HTMLElement>('section[data-screen="speed"]')!
const root = () => document.getElementById('speed')!
const button = (label: string) =>
  [...root().querySelectorAll<HTMLButtonElement>('button')].find((b) => text(b) === label)!

/**
 * A test game: shows the first vocab item from the shared content, with a button that
 * scores a point and one that ends the round. It keeps a handle on its context and
 * counts how often it is stopped.
 */
function testGame(id = 'test-game', title = 'Test game'): Minigame & { ctx?: MinigameContext; stops: number; starts: number } {
  const game = {
    id,
    title,
    description: 'Tap to score.',
    stops: 0,
    starts: 0,
    ctx: undefined as MinigameContext | undefined,
    start(ctx: MinigameContext) {
      game.ctx = ctx
      game.starts++
      const word = ctx.root.ownerDocument.createElement('p')
      word.className = 'test-word'
      word.textContent = ctx.content.vocab[0].de
      const point = ctx.root.ownerDocument.createElement('button')
      point.textContent = 'Point'
      point.addEventListener('click', () => ctx.addScore(1))
      const end = ctx.root.ownerDocument.createElement('button')
      end.textContent = 'End'
      end.addEventListener('click', () => ctx.end())
      ctx.root.append(word, point, end)
      return { stop: () => game.stops++ }
    },
  }
  return game
}

function mount(
  url: string,
  games: readonly Minigame[],
  onReward?: (r: MinigameResult) => void,
  drills: readonly SpeedDrill[] = [],
  session?: Parameters<typeof mountSpeed>[0]['session'],
) {
  const win = new FakeWindow(url)
  const speed = mountSpeed({
    session,
    root: root(),
    win,
    content: Promise.resolve(bundle),
    games,
    drills,
    now: () => NOW,
    onReward,
  })
  const nav = mountShell(document, win, (s) => void speed.onScreen(s))
  return { win, nav }
}

describe('Speed screen', () => {
  beforeEach(() => {
    document.body.innerHTML = body
  })
  afterEach(() => {
    setLessonActive(false)
  })

  it('lists every game, each playable in one tap', async () => {
    mount('/probe/#/speed', [testGame('a', 'Game A'), testGame('b', 'Game B')])
    await settle()
    expect(screen().hidden).toBe(false)
    const links = [...root().querySelectorAll<HTMLAnchorElement>('.minigame-play')]
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['#/speed/a', '#/speed/b'])
    expect(links.map((a) => a.getAttribute('aria-label'))).toEqual(['Play: Game A', 'Play: Game B'])
    expect(links.map(text)).toEqual(['Play', 'Play'])
    expect(document.title).toBe('Speed · Probe')
  })

  it('counts a finished game as today’s bonus and offers Continue for the session’s next step', async () => {
    const log = vi.fn(async () => {})
    const plan = vi.fn(async () => ({
      done: 9,
      target: 8,
      reached: true,
      steps: [{ kind: 'lesson' as const, title: 'Rehearsal stages', detail: 'Lesson · Probe', href: '#/syllabus/x' }],
    }))
    const { win } = mount('/probe/#/speed', [testGame()], undefined, [], { log, plan })
    await settle()
    win.followHash('#/speed/test-game')
    await settle()
    button('End').click()
    await settle()
    expect(log).toHaveBeenCalledWith('bonus')
    const go = root().querySelector<HTMLAnchorElement>('.session-continue')!
    expect([go.textContent, go.getAttribute('href')]).toEqual(['Continue', '#/syllabus/x'])
    // The day's count is on Today and in the header, not repeated here; the next step is named.
    expect(root().querySelector('.session-minutes')).toBeNull()
    expect(text(root().querySelector('.session-end-next'))).toBe('Next: Rehearsal stages')
    expect(text(root().querySelector('.session-end-again'))).toBe('Play again')
  })

  it('says so when there are no games yet', async () => {
    mount('/probe/#/speed', [])
    await settle()
    expect(text(root())).toBe('No games yet.')
  })

  it('plays a game that reads the shared content, keeps the score, and calls the reward hook at the end', async () => {
    const game = testGame()
    const rewards: MinigameResult[] = []
    const { win } = mount('/probe/#/speed', [game], (r) => void rewards.push(r))
    await settle()
    win.followHash('#/speed/test-game')
    await settle()

    expect(root().querySelector('h2')!.textContent).toBe('Test game')
    expect(document.activeElement).toBe(root().querySelector('h2'))
    expect(document.title).toBe('Test game · Speed · Probe')
    expect(text(root().querySelector('.test-word'))).toBe(bundle.vocab[0].de)
    expect(game.ctx!.content).toEqual(bundle)
    expect(text(root().querySelector('.minigame-score'))).toBe('Score: 0')
    expect(root().querySelector('.minigame-score')!.getAttribute('role')).toBe('status')
    expect(isLessonActive()).toBe(true)

    button('Point').click()
    button('Point').click()
    expect(text(root().querySelector('.minigame-score'))).toBe('Score: 2')
    button('End').click()

    expect(rewards).toEqual([{ gameId: 'test-game', score: 2, endedAt: NOW }])
    expect(text(root().querySelector('.minigame-result'))).toBe('Final score: 2')
    expect(document.activeElement).toBe(root().querySelector('.minigame-result'))
    expect(isLessonActive()).toBe(false)

    button('Play again').click()
    expect(game.starts).toBe(2)
    expect(text(root().querySelector('.minigame-score'))).toBe('Score: 0')
    expect(isLessonActive()).toBe(true)
  })

  it('stops a round without a reward when the learner leaves mid-game', async () => {
    const game = testGame()
    const onReward = vi.fn()
    const { win } = mount('/probe/#/speed', [game], onReward)
    await settle()
    win.followHash('#/speed/test-game')
    await settle()
    expect(isLessonActive()).toBe(true)

    win.history.back()
    await settle()
    expect(game.stops).toBe(1)
    expect(isLessonActive()).toBe(false)
    expect(root().querySelector('.minigame-play')).not.toBeNull()

    win.followHash('#/speed/test-game')
    await settle()
    const tab = [...document.querySelectorAll<HTMLAnchorElement>('nav a')].find((a) => text(a) === 'Phrasebook')!
    tab.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))
    await settle()
    expect(game.stops).toBe(2)
    expect(isLessonActive()).toBe(false)
    expect(onReward).not.toHaveBeenCalled()
  })

  it('starts a game opened from another screen once, with focus on the game', async () => {
    const game = testGame()
    const { win } = mount('/probe/', [game])
    await settle()
    expect(game.starts).toBe(0)

    // Today's Bonus card links straight to a game. In a browser, promise callbacks run
    // between Speed's hashchange listener and the shell's, so dispatch like one.
    await win.followHashAsync('#/speed/test-game')
    await settle()
    expect(screen().hidden).toBe(false)
    expect(game.starts).toBe(1)
    expect(game.stops).toBe(0)
    expect(document.activeElement).toBe(root().querySelector('h2'))
    expect(isLessonActive()).toBe(true)

    // Back to Today, then to the list and a game from there: still one start per Play.
    win.history.back()
    await settle()
    expect(game.stops).toBe(1)
    win.followHash('#/speed')
    await settle()
    expect(game.starts).toBe(1)
    expect(document.activeElement).toBe(screen().querySelector('h1'))
    win.followHash('#/speed/test-game')
    await settle()
    expect(game.starts).toBe(2)
    expect(game.stops).toBe(1)
  })

  it('starts a deep-linked game once, without moving focus at start-up', async () => {
    const game = testGame()
    mount('/probe/#/speed/test-game', [game])
    await settle()
    expect(game.starts).toBe(1)
    expect(game.stops).toBe(0)
    expect(document.activeElement).not.toBe(root().querySelector('h2'))
  })

  it('says so for a game that does not exist or cannot start', async () => {
    mount('/probe/#/speed/nope', [])
    await settle()
    expect(text(root().querySelector('p'))).toBe('That drill or game isn’t available.')
    expect(text(root().querySelector('.minigame-up'))).toBe('All drills and games')
    expect(root().querySelector('.minigame-up')!.getAttribute('href')).toBe('#/speed')

    document.body.innerHTML = body
    const broken: Minigame = {
      id: 'broken',
      title: 'Broken',
      description: 'Throws.',
      start() {
        throw new Error('no content')
      },
    }
    mount('/probe/#/speed/broken', [broken])
    await settle()
    expect(text(root().querySelector('.minigame'))).toBe('This game couldn’t start.')
    expect(isLessonActive()).toBe(false)
  })

  it('says so for a drill the bundle cannot play', async () => {
    const unplayable: SpeedDrill = {
      id: 'unplayable',
      title: 'Unplayable',
      description: 'Needs content the bundle lacks.',
      available: () => false,
      start() {
        throw new Error('should not start')
      },
    }
    mount('/probe/#/speed/unplayable', [], undefined, [unplayable])
    await settle()
    expect(text(root().querySelector('p'))).toBe('That drill or game isn’t available.')
    expect(text(root().querySelector('.minigame-up'))).toBe('All drills and games')
    expect(isLessonActive()).toBe(false)
  })

  it('says so when the content cannot be loaded', async () => {
    const content = Promise.reject(new Error('offline'))
    content.catch(() => {})
    const win = new FakeWindow('/probe/#/speed')
    const speed = mountSpeed({ root: root(), win, content, games: [testGame()] })
    mountShell(document, win, (s) => void speed.onScreen(s))
    await settle()
    expect(text(root())).toBe('Games are unavailable right now.')
  })
})

describe('runMinigame', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="area"></div>'
  })

  const area = () => document.getElementById('area')!

  it('ends once: later scores and ends are ignored, and the game is stopped', () => {
    const game = testGame()
    const onReward = vi.fn()
    const onEnd = vi.fn()
    const run = runMinigame({ root: area(), game, content: bundle, now: () => NOW, onReward, onEnd })
    game.ctx!.addScore(3)
    game.ctx!.addScore(-1)
    game.ctx!.addScore(Number.NaN)
    expect(game.ctx!.score).toBe(2)
    game.ctx!.end()
    game.ctx!.addScore(5)
    game.ctx!.end()
    run.stop()
    expect(run.ended).toBe(true)
    expect(game.stops).toBe(1)
    expect(onReward).toHaveBeenCalledTimes(1)
    expect(onReward).toHaveBeenCalledWith({ gameId: 'test-game', score: 2, endedAt: NOW })
    expect(onEnd).toHaveBeenCalledTimes(1)
  })

  it('stops a game that ends the round inside start()', () => {
    const game = testGame()
    const start = game.start
    game.start = (ctx) => {
      const session = start(ctx)
      ctx.end()
      return session
    }
    const run = runMinigame({ root: area(), game, content: bundle })
    expect(run.ended).toBe(true)
    expect(game.stops).toBe(1)
  })

  it('passes its random source to the game', () => {
    const game = testGame()
    const random = () => 0.25
    runMinigame({ root: area(), game, content: bundle, random })
    expect(game.ctx!.random).toBe(random)
  })

  it('still ends the round when the reward hook fails', async () => {
    const game = testGame()
    const onEnd = vi.fn()
    runMinigame({
      root: area(),
      game,
      content: bundle,
      onReward: () => {
        throw new Error('sync')
      },
      onEnd,
    })
    game.ctx!.end()
    expect(onEnd).toHaveBeenCalledTimes(1)

    const again = testGame()
    const onEnd2 = vi.fn()
    runMinigame({ root: area(), game: again, content: bundle, onReward: () => Promise.reject(new Error('async')), onEnd: onEnd2 })
    again.ctx!.end()
    await settle()
    expect(onEnd2).toHaveBeenCalledTimes(1)
  })
})

describe('MINIGAMES', () => {
  it('no longer lists the video feed: it is Today’s Video card and Liked videos now (#161)', () => {
    expect(MINIGAMES.map((g) => g.id)).not.toContain('video-feed')
    expect(MINIGAMES.map((g) => g.title)).not.toContain('Video feed')
  })

  it('gives every game and drill a unique id, since ids are routes', () => {
    const ids = [...MINIGAMES, ...SPEED_DRILLS].map((g) => g.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
