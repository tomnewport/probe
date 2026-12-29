import type { AudioClip, SpokenLine } from '../../content/schema'
import { createAudioPlayer, type AudioPlayer } from '../../learn/first-exposure'
import { keepInAudioCache } from '../../offline/audio-packs'
import type { Minigame, MinigameContext, MinigameSession } from '../minigame'
import { HOUSE, LEVEL_TITLES, ROUTES, type HouseMap, type Phrase, type Room, type Route } from './house'
import { doorPosition, dragTo, stepInDirection } from './map'

/** Lives at the start of a round; a wrong door or running out of time costs one. */
export const LIVES = 3
/** Seconds from the Inspizient's call to reach the door. */
export const SECONDS = 30
/** Points for reaching the correct door, plus one per whole second left. */
export const ARRIVAL_POINTS = 10
/** Points taken away the first time a phrase is tapped for its translation. */
export const TRANSLATION_COST = 2
/** Routes played from each level in a round. */
export const ROUTES_PER_LEVEL = 3

export interface WegZurBuehneOptions {
  house?: HouseMap
  routes?: readonly Route[]
  /**
   * Makes the player for the spoken lines from the bundle's audio clips. Defaults to the
   * app's audio player: the line's clip, or speech synthesis when there is none or it can't play.
   * Line clips are in no pack, so each one is kept in the audio cache once it has played.
   */
  createPlayer?: (clips: readonly AudioClip[]) => AudioPlayer
  /** The clock in ms, for the countdown. */
  now?: () => number
}

/**
 * The routes for one round: up to `perLevel` from each level, at random, every level
 * before the next one.
 */
export function planRound(routes: readonly Route[], random: () => number, perLevel = ROUTES_PER_LEVEL): Route[] {
  const levels = [...new Set(routes.map((r) => r.level))].sort((a, b) => a - b)
  return levels.flatMap((level) => shuffle(routes.filter((r) => r.level === level), random).slice(0, perLevel))
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(random() * (i + 1)))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

const SVG = 'http://www.w3.org/2000/svg'
/** Side of a door's square hit area, in map units. */
const DOOR_HIT = 2.4
/** How far (map units) a pointer that went down on a door must move before it drags. */
const DOOR_DRAG_START = 0.5
const KEYS: Record<string, [number, number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
}

/**
 * Weg zur Bühne: the Inspizient calls you somewhere in the house and the Pförtner tells
 * you the way. The doors on the plan have letters, not names, so only the directions say
 * which one to open. Drag along the corridors (or use the arrow keys) and tap the correct door
 * before the countdown runs out. A later level gives stage directions "von der Bühne aus
 * gesehen".
 */
export function createWegZurBuehne({
  house = HOUSE,
  routes = ROUTES,
  createPlayer = (clips) =>
    createAudioPlayer({ clips, base: import.meta.env.BASE_URL, onPlayed: (url) => void keepInAudioCache(url) }),
  now = Date.now,
}: WegZurBuehneOptions = {}): Minigame {
  return {
    id: 'weg-zur-buehne',
    title: 'Weg zur Bühne',
    description: 'Follow the Pförtner’s directions through the house before your call.',
    start: (ctx) => play(ctx, { house, routes, createPlayer, now }),
  }
}

export const wegZurBuehne: Minigame = createWegZurBuehne()

function play(ctx: MinigameContext, opts: Required<WegZurBuehneOptions>): MinigameSession {
  const { house, now } = opts
  const doc = ctx.root.ownerDocument
  // The calls and directions are spoken lines in the content bundle. A route whose lines
  // aren't all there is left out rather than shown half-empty.
  const lines = new Map(ctx.content.lines.map((l) => [l.id, l]))
  const linesOf = (r: Route) => [r.call, ...r.directions].map((id) => lines.get(id))
  const tasks = planRound(opts.routes.filter((r) => linesOf(r).every(Boolean)), ctx.random)
  const player = opts.createPlayer(ctx.content.audio)
  const line = (id: string) => lines.get(id)!
  let index = -1
  let lives = LIVES
  let position = house.start
  let deadline = 0
  let timer: ReturnType<typeof setInterval> | undefined
  let over = false
  let dragging = false
  // A drag that starts on a door: where the pointer went down and where the learner stood,
  // so a jitter doesn't walk and a drag that ends back on the door doesn't open it.
  let doorDrag: { x: number; y: number; from: string; started: boolean } | null = null

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
    const node = doc.createElement(tag)
    if (className) node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }
  const svgEl = (tag: string, attrs: Record<string, string | number>) => {
    const node = doc.createElementNS(SVG, tag)
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v))
    return node
  }

  // Layout: lives and time, the level, the call and directions, the map, then a status line.
  const livesEl = el('span', 'wzb-lives')
  const timeEl = el('span', 'wzb-time')
  timeEl.setAttribute('role', 'timer')
  const levelEl = el('p', 'wzb-level')
  const callEl = el('div', 'wzb-call')
  const directionsEl = el('ol', 'wzb-directions')
  const hint = el('p', 'wzb-hint', `Tap a phrase for its English (−${TRANSLATION_COST} points).`)
  const again = el('button', 'wzb-again', 'Hear again')
  again.type = 'button'
  const message = el('p', 'wzb-message')
  message.setAttribute('role', 'status')

  const svg = svgEl('svg', {
    class: 'wzb-map',
    viewBox: `0 0 ${house.width} ${house.height}`,
    tabindex: 0,
    role: 'group',
    'aria-label': 'Map of the house. Drag along the corridors, or use the arrow keys, then tap a door.',
  })
  for (const area of house.areas) {
    svg.append(svgEl('rect', { class: 'wzb-area', x: area.x, y: area.y, width: area.w, height: area.h }))
    const label = svgEl('text', { class: 'wzb-area-label', x: area.x + area.w / 2, y: area.y + 0.9, lang: 'de' })
    label.textContent = area.de
    svg.append(label)
  }
  const pointById = new Map(house.points.map((p) => [p.id, p]))
  for (const [a, b] of house.corridors) {
    const p = pointById.get(a)!
    const q = pointById.get(b)!
    svg.append(svgEl('line', { class: 'wzb-corridor', x1: p.x, y1: p.y, x2: q.x, y2: q.y }))
  }
  // The stage door: where every route starts.
  const start = pointById.get(house.start)!
  // Anchored at its end, so the arrow sits over the stage door and the text runs off to
  // the left, clear of the rooms along the corridor.
  const entrance = svgEl('text', { class: 'wzb-entrance', x: start.x + 0.25, y: start.y - 1.3, lang: 'de' })
  entrance.textContent = 'Bühneneingang ↓'
  svg.append(entrance)

  const doors: SVGElement[] = []
  /** What a door is called until it's opened: a letter, so the plan doesn't give the answer away (#292). */
  const letter = (room: Room) => String.fromCharCode(65 + house.rooms.indexOf(room))
  for (const room of house.rooms) {
    const p = pointById.get(room.door)!
    const d = doorPosition(house, room)
    svg.append(svgEl('rect', { class: 'wzb-room', x: room.x, y: room.y, width: room.w, height: room.h }))
    const label = svgEl('text', { class: 'wzb-room-label', x: room.x + room.w / 2, y: room.y + room.h / 2 })
    label.textContent = letter(room)
    svg.append(label)
    svg.append(svgEl('line', { class: 'wzb-doorway', x1: p.x, y1: p.y, x2: d.x, y2: d.y }))
    const door = svgEl('g', {
      class: 'wzb-door',
      role: 'button',
      tabindex: 0,
      'aria-label': `Door ${letter(room)}`,
      'data-room': room.id,
    })
    // A generous hit area around the door for fingers (about 47px on a phone), with the
    // door drawn on the wall.
    door.append(
      svgEl('rect', {
        class: 'wzb-door-hit',
        x: d.x - DOOR_HIT / 2,
        y: d.y - DOOR_HIT / 2,
        width: DOOR_HIT,
        height: DOOR_HIT,
      }),
      svgEl('rect', {
        class: 'wzb-door-mark',
        x: d.x - (d.vertical ? 0.15 : 0.5),
        y: d.y - (d.vertical ? 0.5 : 0.15),
        width: d.vertical ? 0.3 : 1,
        height: d.vertical ? 1 : 0.3,
      }),
    )
    door.addEventListener('click', () => {
      // The end of a drag that started on this door is not a tap on it.
      const moved = doorDrag !== null && (doorDrag.started || doorDrag.from !== position)
      doorDrag = null
      if (!moved) tapDoor(room.id)
    })
    door.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        tapDoor(room.id)
      }
    })
    doors.push(door)
    svg.append(door)
  }
  const me = svgEl('circle', { class: 'wzb-me', r: 0.5, cx: start.x, cy: start.y })
  svg.append(me)

  const status = el('p', 'wzb-status')
  status.append(livesEl, ' ', timeEl)
  ctx.root.append(status, levelEl, callEl, directionsEl, hint, again, svg, message)

  const showLives = () => {
    livesEl.textContent = `Lives: ${lives}`
  }
  const secondsLeft = () => Math.max(0, Math.ceil((deadline - now()) / 1000))
  const showTime = () => {
    timeEl.textContent = `Time: ${secondsLeft()} s`
  }
  /** Shows `text`; `outcome` marks a door result so it can be coloured (the text says it too). */
  const say = (text: string, outcome?: 'correct' | 'wrong') => {
    message.textContent = text
    if (outcome) message.dataset.outcome = outcome
    else delete message.dataset.outcome
  }

  /** A German phrase as a button that shows its translation; the first time costs points. */
  const phrase = (p: Phrase) => {
    const wrap = el('span', 'wzb-phrase-wrap')
    const button = el('button', 'wzb-phrase', p.de)
    button.type = 'button'
    button.lang = 'de'
    button.setAttribute('aria-expanded', 'false')
    const translation = el('span', 'wzb-translation', p.en)
    translation.lang = 'en'
    translation.hidden = true
    let paid = false
    button.addEventListener('click', () => {
      if (over) return
      if (!paid) {
        paid = true
        ctx.addScore(-TRANSLATION_COST)
      }
      translation.hidden = !translation.hidden
      button.setAttribute('aria-expanded', String(!translation.hidden))
    })
    wrap.append(button, translation)
    return wrap
  }

  const route = () => tasks[index]
  // Plays the call, then each direction, each in its speaker's voice. Starting again (or
  // a new route) stops the lines still to come.
  let playing = 0
  const speakRoute = async () => {
    const run = ++playing
    for (const l of linesOf(route()) as SpokenLine[]) {
      if (run !== playing || over) return
      await player({ audioId: l.audioId, text: l.de })
    }
  }
  again.addEventListener('click', () => {
    if (!over) void speakRoute()
  })

  const moveTo = (id: string) => {
    if (id === position) return
    position = id
    const p = pointById.get(id)!
    me.setAttribute('cx', String(p.x))
    me.setAttribute('cy', String(p.y))
    const here = house.rooms.filter((r) => r.door === id).map(letter)
    say(here.length ? `${here.length === 1 ? 'Door' : 'Doors'} here: ${here.join(', ')}.` : '')
  }

  const stopTimer = () => {
    if (timer !== undefined) clearInterval(timer)
    timer = undefined
  }
  const finish = () => {
    if (over) return
    over = true
    stopTimer()
    ctx.end()
  }
  const loseLife = (why: string) => {
    lives--
    showLives()
    if (lives <= 0) {
      say(`${why} No lives left.`, 'wrong')
      finish()
      return false
    }
    say(`${why} ${lives === 1 ? '1 life' : `${lives} lives`} left.`, 'wrong')
    return true
  }

  const nextTask = (before = '', outcome?: 'correct' | 'wrong') => {
    index++
    if (index >= tasks.length) {
      finish()
      return
    }
    const r = route()
    const levelUp = index > 0 && tasks[index - 1].level !== r.level
    const title = LEVEL_TITLES[r.level]
    levelEl.replaceChildren(`Level ${r.level}`)
    if (title) {
      const t = el('span', undefined, title.de)
      t.lang = 'de'
      levelEl.append(': ', t)
    }
    const callLine = line(r.call)
    callEl.replaceChildren(el('span', 'wzb-speaker', callLine.speaker), phrase(callLine))
    const directions = r.directions.map(line)
    directionsEl.setAttribute('aria-label', directions[0].speaker)
    directionsEl.replaceChildren(
      ...directions.map((d) => {
        const li = el('li')
        li.append(phrase(d))
        return li
      }),
    )
    position = house.start
    me.setAttribute('cx', String(start.x))
    me.setAttribute('cy', String(start.y))
    if (levelUp) before = `${before} Level ${r.level}${title ? `: ${title.de}` : ''}.`.trim()
    say(before, outcome)
    void speakRoute()
    deadline = now() + SECONDS * 1000
    showTime()
    stopTimer()
    timer = setInterval(tick, 250)
  }

  const tick = () => {
    if (over) return
    showTime()
    if (now() < deadline) return
    stopTimer()
    const target = house.rooms.find((r) => r.id === route().target)!
    if (loseLife(`Time’s up. Correct door: ${letter(target)} (${target.de}).`)) nextTask(message.textContent ?? '', 'wrong')
  }

  function tapDoor(roomId: string) {
    if (over) return
    const room = house.rooms.find((r) => r.id === roomId)!
    if (room.door !== position) {
      say(`Walk to door ${letter(room)} first.`)
      return
    }
    if (room.id === route().target) {
      const points = ARRIVAL_POINTS + secondsLeft()
      ctx.addScore(points)
      stopTimer()
      nextTask(`Correct door! +${points}.`, 'correct')
      return
    }
    loseLife(`Wrong door: ${letter(room)} is ${room.de} (${room.en}).`)
  }

  // Dragging along corridors, from anywhere on the map.
  const toMap = (e: PointerEvent) => {
    const rect = svg.getBoundingClientRect()
    const scale = Math.min(rect.width / house.width, rect.height / house.height)
    if (!(scale > 0)) return null
    const left = rect.left + (rect.width - house.width * scale) / 2
    const top = rect.top + (rect.height - house.height * scale) / 2
    return { x: (e.clientX - left) / scale, y: (e.clientY - top) / scale }
  }
  const follow = (e: PointerEvent) => {
    const p = toMap(e)
    if (!p) return
    if (doorDrag && !doorDrag.started) {
      // A still tap on a door must not walk the learner there: follow only a real drag.
      if (Math.hypot(p.x - doorDrag.x, p.y - doorDrag.y) < DOOR_DRAG_START) return
      doorDrag.started = true
    }
    moveTo(dragTo(house, position, p.x, p.y))
  }
  svg.addEventListener('pointerdown', (e) => {
    if (over) return
    dragging = true
    doorDrag = null
    if (e.target instanceof Element && e.target.closest('.wzb-door')) {
      // Every corridor point but the stage door lies under a door's hit area, so a drag
      // often starts on one. Don't walk on the down (a tap only opens the door) and don't
      // capture the pointer (that would send the click to the map instead of the door).
      const p = toMap(e)
      doorDrag = { x: p?.x ?? 0, y: p?.y ?? 0, from: position, started: !p }
      return
    }
    try {
      svg.setPointerCapture?.(e.pointerId)
    } catch {
      // Not every pointer can be captured (e.g. synthetic events); dragging still works.
    }
    follow(e)
  })
  const endDrag = () => {
    dragging = false
  }
  svg.addEventListener('pointermove', (e) => {
    if (!dragging || over) return
    // A drag that started on a door isn't captured, so with a mouse its pointerup can land
    // off the map. Once no button is held, the drag is over: hovering mustn't walk.
    if (e.buttons === 0) {
      endDrag()
      return
    }
    follow(e)
  })
  svg.addEventListener('pointerup', endDrag)
  svg.addEventListener('pointercancel', endDrag)
  svg.addEventListener('keydown', (e) => {
    const dir = KEYS[e.key]
    if (!dir || over || e.target !== svg) return
    e.preventDefault()
    const next = stepInDirection(house, position, dir[0], dir[1])
    if (next) moveTo(next)
  })

  showLives()
  nextTask()

  return {
    stop() {
      over = true
      stopTimer()
      player.stop()
    },
  }
}
