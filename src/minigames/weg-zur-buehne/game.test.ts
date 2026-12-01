// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ContentBundle } from '../../content/schema'
import type { MinigameResult } from '../minigame'
import { MINIGAMES } from '../registry'
import { runMinigame, type MinigameRun } from '../runner'
import { ARRIVAL_POINTS, LIVES, SECONDS, TRANSLATION_COST, createWegZurBuehne, planRound, wegZurBuehne } from './game'
import { HOUSE, ROUTES, type Route } from './house'
import { doorPosition, neighbours } from './map'

const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../../content/bundle.json'), 'utf8')) as ContentBundle
const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim()
const route = (id: string): Route => ROUTES.find((r) => r.id === id)!

let root: HTMLElement
let run: MinigameRun
let ended: MinigameResult[]
let spoken: string[]
let speechStops: number

function start(routes: readonly Route[] = [route('maske'), route('auftritt-von-links')], random = () => 0) {
  const game = createWegZurBuehne({
    routes,
    speak: (t) => spoken.push(t),
    stopSpeech: () => speechStops++,
    now: () => Date.now(),
  })
  run = runMinigame({ root, game, content: bundle, random, now: () => Date.now(), onEnd: (r) => ended.push(r) })
}

const score = () => Number(text(root.querySelector('.minigame-score'))!.replace('Score: ', ''))
const lives = () => text(root.querySelector('.wzb-lives'))
const time = () => text(root.querySelector('.wzb-time'))
const message = () => text(root.querySelector('.wzb-message'))
const map = () => root.querySelector<SVGSVGElement>('.wzb-map')!
const me = () => root.querySelector('.wzb-me')!
const at = () => HOUSE.points.find((p) => String(p.x) === me().getAttribute('cx') && String(p.y) === me().getAttribute('cy'))?.id
const door = (room: string) => root.querySelector<SVGElement>(`.wzb-door[data-room="${room}"]`)!
const phrases = () => [...root.querySelectorAll<HTMLButtonElement>('.wzb-phrase')]
const key = (k: string, target: Element = map()) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))

/** Walks from where the learner stands to `to` with the arrow keys, by the shortest way. */
function walkTo(to: string) {
  const from = at()!
  const prev = new Map<string, string>([[from, from]])
  const queue = [from]
  while (queue.length) {
    const id = queue.shift()!
    for (const n of neighbours(HOUSE, id)) if (!prev.has(n.id)) queue.push((prev.set(n.id, id), n.id))
  }
  const path = [to]
  while (path[0] !== from) path.unshift(prev.get(path[0])!)
  const pos = (id: string) => HOUSE.points.find((p) => p.id === id)!
  for (let i = 1; i < path.length; i++) {
    const a = pos(path[i - 1])
    const b = pos(path[i])
    key(b.x > a.x ? 'ArrowRight' : b.x < a.x ? 'ArrowLeft' : b.y > a.y ? 'ArrowDown' : 'ArrowUp')
  }
  expect(at()).toBe(to)
}
const doorPoint = (room: string) => HOUSE.rooms.find((r) => r.id === room)!.door

describe('Weg zur Bühne', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 11, 1, 12) })
    document.body.innerHTML = '<div id="root"></div>'
    root = document.getElementById('root')!
    ended = []
    spoken = []
    speechStops = 0
  })
  afterEach(() => {
    run?.stop()
    vi.useRealTimers()
  })

  it('is registered as a minigame', () => {
    expect(MINIGAMES).toContain(wegZurBuehne)
    expect(wegZurBuehne.id).toBe('weg-zur-buehne')
  })

  it('shows a map with corridors and named rooms, each with a door', () => {
    start()
    expect(map().querySelectorAll('.wzb-corridor')).toHaveLength(HOUSE.corridors.length)
    const labels = [...map().querySelectorAll('.wzb-room-label')].map(text)
    expect(labels).toEqual(HOUSE.rooms.map((r) => r.de))
    expect(labels).toEqual(expect.arrayContaining(['Kantine', 'Maske', 'Probebühne', 'Requisite', 'Auftritt']))
    expect([...map().querySelectorAll('.wzb-area-label')].map(text)).toEqual(['Bühne', 'Zuschauerraum'])
    expect(door('maske').getAttribute('role')).toBe('button')
    expect(door('maske').getAttribute('aria-label')).toBe('Door: Maske')
    expect(at()).toBe(HOUSE.start)
  })

  it('starts the countdown with the Inspizient’s call and speaks the Pförtner’s directions', () => {
    start()
    expect(text(root.querySelector('.wzb-speaker'))).toBe('Inspizient')
    expect(text(root.querySelector('.wzb-call .wzb-phrase'))).toBe('Frau Neumann, bitte in die Maske!')
    expect(phrases().map(text)).toEqual([
      'Frau Neumann, bitte in die Maske!',
      'Gehen Sie hier links den Gang entlang.',
      'Die Maske ist die zweite Tür links.',
    ])
    expect(phrases().every((b) => b.lang === 'de')).toBe(true)
    expect(spoken).toEqual([
      'Frau Neumann, bitte in die Maske! Gehen Sie hier links den Gang entlang. Die Maske ist die zweite Tür links.',
    ])
    expect(lives()).toBe(`Lives: ${LIVES}`)
    expect(time()).toBe(`Time: ${SECONDS} s`)
    vi.advanceTimersByTime(4000)
    expect(time()).toBe(`Time: ${SECONDS - 4} s`)
    root.querySelector<HTMLButtonElement>('.wzb-again')!.click()
    expect(spoken).toHaveLength(2)
  })

  it('scores the correct door once walked to it, with a bonus for the time left, then goes on to the next route', () => {
    start()
    // A door has to be reached before it can be tapped.
    door('maske').dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(message()).toBe('Walk to the door first: Maske.')
    expect(lives()).toBe(`Lives: ${LIVES}`)
    walkTo('gang-2')
    expect(message()).toBe('Doors here: Maske.')
    vi.advanceTimersByTime(5000)
    door('maske').dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(score()).toBe(ARRIVAL_POINTS + SECONDS - 5)
    // The next route starts from the stage door with a fresh countdown.
    expect(at()).toBe(HOUSE.start)
    expect(time()).toBe(`Time: ${SECONDS} s`)
    expect(spoken).toHaveLength(2)
  })

  it('takes a life for a wrong door and ends the round when none are left', () => {
    start()
    walkTo('gang-1')
    door('kantine').dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(message()).toBe('Wrong door: Kantine (canteen). 2 lives left.')
    expect(lives()).toBe('Lives: 2')
    door('kantine').dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(message()).toBe('Wrong door: Kantine (canteen). 1 life left.')
    expect(ended).toEqual([])
    // Doors respond to the keyboard too.
    key('Enter', door('kantine'))
    expect(ended).toHaveLength(1)
    expect(run.ended).toBe(true)
    expect(speechStops).toBe(1)
  })

  it('takes a life when the countdown runs out, and goes on to the next route', () => {
    start()
    key('ArrowRight')
    vi.advanceTimersByTime(SECONDS * 1000)
    expect(lives()).toBe('Lives: 2')
    expect(message()).toBe('Time’s up. Correct door: Maske. 2 lives left. Level 2: von der Bühne aus gesehen.')
    expect(at()).toBe(HOUSE.start)
    expect(time()).toBe(`Time: ${SECONDS} s`)
  })

  it('charges points the first time a phrase is tapped for its translation', () => {
    start()
    const [call, first] = phrases()
    const translation = (b: HTMLButtonElement) => b.nextElementSibling as HTMLElement
    expect(translation(call).hidden).toBe(true)
    call.click()
    expect(score()).toBe(-TRANSLATION_COST)
    expect(translation(call).hidden).toBe(false)
    expect(text(translation(call))).toBe('Ms Neumann to make-up, please!')
    expect(call.getAttribute('aria-expanded')).toBe('true')
    call.click()
    call.click()
    expect(score()).toBe(-TRANSLATION_COST)
    first.click()
    expect(score()).toBe(-2 * TRANSLATION_COST)
    expect(text(translation(first))).toBe('Go left along the corridor here.')
  })

  it('moves along the corridors when the map is dragged', () => {
    start()
    // The map drawn at 10px per map unit.
    map().getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: HOUSE.width * 10, height: HOUSE.height * 10 }) as DOMRect
    const pointer = (type: string, x: number, y: number) =>
      map().dispatchEvent(new MouseEvent(type, { clientX: x * 10, clientY: y * 10, bubbles: true }))
    pointer('pointermove', 7, 2.5)
    expect(at()).toBe(HOUSE.start)
    pointer('pointerdown', 4, 2.5)
    for (let x = 4; x <= 10.5; x += 0.5) pointer('pointermove', x, 2.5)
    pointer('pointerup', 10.5, 2.5)
    expect(at()).toBe('gang-2')
    // After the drag ends, moving the pointer does nothing.
    pointer('pointermove', 14, 2.5)
    expect(at()).toBe('gang-2')
    door('maske').dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(score()).toBe(ARRIVAL_POINTS + SECONDS)
  })

  it('does not walk the learner to a door that is tapped from a distance', () => {
    start()
    map().getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: HOUSE.width * 10, height: HOUSE.height * 10 }) as DOMRect
    // A real tap: pointerdown and pointerup on the door's hit area, then the click.
    const tap = (room: string) => {
      const d = doorPosition(HOUSE, HOUSE.rooms.find((r) => r.id === room)!)
      const at = { clientX: d.x * 10, clientY: d.y * 10, bubbles: true }
      const hit = door(room).querySelector('.wzb-door-hit')!
      hit.dispatchEvent(new MouseEvent('pointerdown', at))
      hit.dispatchEvent(new MouseEvent('pointerup', at))
      hit.dispatchEvent(new MouseEvent('click', at))
    }
    for (const room of ['maske', 'kantine', 'probebuehne', 'garderoben', 'requisite']) {
      tap(room)
      expect(at()).toBe(HOUSE.start)
      expect(message()).toMatch(/^Walk to the door first: /)
    }
    expect(lives()).toBe(`Lives: ${LIVES}`)
    expect(score()).toBe(0)
    // Once walked there, the same tap opens the door.
    walkTo(doorPoint('maske'))
    tap('maske')
    expect(score()).toBe(ARRIVAL_POINTS + SECONDS)
  })

  it('drags on from a door hit area under the learner without opening the door', () => {
    start()
    map().getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: HOUSE.width * 10, height: HOUSE.height * 10 }) as DOMRect
    walkTo('gang-1')
    // The learner's own point lies under the Kantine door's hit area. A touch drag sends
    // every event to the element it went down on (implicit capture), then a click there.
    const hit = door('kantine').querySelector('.wzb-door-hit')!
    const pointer = (type: string, x: number, y: number) =>
      hit.dispatchEvent(new MouseEvent(type, { clientX: x * 10, clientY: y * 10, bubbles: true }))
    pointer('pointerdown', 7, 2.5)
    expect(at()).toBe('gang-1')
    for (let x = 7; x <= 10.5; x += 0.5) pointer('pointermove', x, 2.5)
    pointer('pointerup', 10.5, 2.5)
    pointer('click', 10.5, 2.5)
    expect(at()).toBe('gang-2')
    expect(lives()).toBe(`Lives: ${LIVES}`)
    expect(message()).toBe('Doors here: Maske.')
    // A drag that wanders off and comes back to the door it started on doesn't open it either.
    walkTo('gang-1')
    pointer('pointerdown', 7, 2.5)
    pointer('pointermove', 7, 3.5)
    pointer('pointermove', 7, 2.5)
    pointer('pointerup', 7, 2.5)
    pointer('click', 7, 2.5)
    expect(at()).toBe('gang-1')
    expect(lives()).toBe(`Lives: ${LIVES}`)
    // A still tap there (or a jitter of a few pixels) opens it.
    pointer('pointerdown', 7, 2.5)
    pointer('pointermove', 7.2, 2.4)
    pointer('pointerup', 7.2, 2.4)
    pointer('click', 7.2, 2.4)
    expect(message()).toMatch(/^Wrong door: Kantine/)
    expect(lives()).toBe('Lives: 2')
  })

  it('does not walk the learner to a distant door on a tap with a slight jitter', () => {
    start()
    map().getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: HOUSE.width * 10, height: HOUSE.height * 10 }) as DOMRect
    const d = doorPosition(HOUSE, HOUSE.rooms.find((r) => r.id === 'maske')!)
    const hit = door('maske').querySelector('.wzb-door-hit')!
    const pointer = (type: string, x: number, y: number) =>
      hit.dispatchEvent(new MouseEvent(type, { clientX: x * 10, clientY: y * 10, bubbles: true }))
    pointer('pointerdown', d.x, d.y)
    pointer('pointermove', d.x + 0.2, d.y + 0.1)
    pointer('pointerup', d.x + 0.2, d.y + 0.1)
    pointer('click', d.x + 0.2, d.y + 0.1)
    expect(at()).toBe(HOUSE.start)
    expect(message()).toBe('Walk to the door first: Maske.')
    expect(lives()).toBe(`Lives: ${LIVES}`)
  })

  it('gives each door a hit area of at least 2.4 map units', () => {
    start()
    for (const hit of root.querySelectorAll('.wzb-door-hit')) {
      expect(Number(hit.getAttribute('width'))).toBeGreaterThanOrEqual(2.4)
      expect(Number(hit.getAttribute('height'))).toBeGreaterThanOrEqual(2.4)
    }
  })

  it('moves on to a later level with stage directions seen from the stage', () => {
    start()
    expect(text(root.querySelector('.wzb-level'))).toBe('Level 1')
    walkTo('gang-2')
    door('maske').dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(text(root.querySelector('.wzb-level'))).toBe('Level 2: von der Bühne aus gesehen')
    expect(message()).toBe(`Correct door! +${ARRIVAL_POINTS + SECONDS}. Level 2: von der Bühne aus gesehen.`)
    expect(phrases().map(text)).toContain('Sie treten von links auf, von der Bühne aus gesehen.')
    // Stage left from the stage is the map's right: the entrance by the ballet studio.
    walkTo(doorPoint('auftritt-a'))
    door('auftritt-a').dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(lives()).toBe('Lives: 2')
    walkTo(HOUSE.start)
    walkTo(doorPoint('auftritt-b'))
    door('auftritt-b').dispatchEvent(new MouseEvent('click', { bubbles: true }))
    // That was the last route.
    expect(ended).toEqual([expect.objectContaining({ gameId: 'weg-zur-buehne', score: 2 * (ARRIVAL_POINTS + SECONDS) })])
  })

  it('plays a whole round of the real routes, every level in order', () => {
    const random = () => 0.4
    const plan = planRound(ROUTES, random)
    expect(plan.map((r) => r.level)).toEqual([1, 1, 1, 2, 2])
    start(ROUTES, random)
    for (const r of plan) {
      expect(text(root.querySelector('.wzb-call'))).toContain(r.call.de)
      walkTo(doorPoint(r.target))
      door(r.target).dispatchEvent(new MouseEvent('click', { bubbles: true }))
      if (r !== plan[plan.length - 1]) walkTo(HOUSE.start)
    }
    expect(ended).toEqual([expect.objectContaining({ score: plan.length * (ARRIVAL_POINTS + SECONDS) })])
  })

  it('stops its countdown and speech when the learner leaves mid-game', () => {
    start()
    run.stop()
    expect(speechStops).toBe(1)
    vi.advanceTimersByTime(SECONDS * 2000)
    expect(lives()).toBe(`Lives: ${LIVES}`)
    expect(ended).toEqual([])
  })
})

describe('planRound', () => {
  it('takes up to three routes from each level, every level before the next', () => {
    const plan = planRound(ROUTES, Math.random)
    expect(plan.map((r) => r.level)).toEqual([1, 1, 1, 2, 2])
    expect(new Set(plan.map((r) => r.id)).size).toBe(plan.length)
  })
})
