/** The snake on its board: moving, steering, growing and biting itself. No DOM, no clock. */

export interface Cell {
  x: number
  y: number
}
export type Direction = 'up' | 'down' | 'left' | 'right'

/** The board is `SIZE` by `SIZE` cells, and its edges join up: leaving one side enters the other. */
export const SIZE = 9
/** Each food gets a `SLOT` by `SLOT` block of cells to itself, so its written number fits. */
export const SLOT = 3
export const START_LENGTH = 3
/** Food is never put closer than this to the snake's head. */
export const HEAD_ROOM = 3

const STEP: Record<Direction, Cell> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
}
const OPPOSITE: Record<Direction, Direction> = { up: 'down', down: 'up', left: 'right', right: 'left' }

export const sameCell = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y

export interface Snake {
  /** Head first. */
  body: Cell[]
  direction: Direction
  /** Turns not taken yet, at most two, so a quick corner isn't lost between steps. */
  turns: Direction[]
}

export function newSnake(): Snake {
  const middle = Math.floor(SIZE / 2)
  return {
    body: Array.from({ length: START_LENGTH }, (_, i) => ({ x: START_LENGTH - 1 - i, y: middle })),
    direction: 'right',
    turns: [],
  }
}

/** Queues a turn. A snake can't turn back on itself, so that (or no change) is ignored. */
export function steer(snake: Snake, to: Direction): void {
  const heading = snake.turns.at(-1) ?? snake.direction
  if (to === heading || to === OPPOSITE[heading] || snake.turns.length >= 2) return
  snake.turns.push(to)
}

/** Where the head goes on the next step. */
export function nextHead(snake: Snake): Cell {
  const d = STEP[snake.turns[0] ?? snake.direction]
  const [head] = snake.body
  return { x: (head.x + d.x + SIZE) % SIZE, y: (head.y + d.y + SIZE) % SIZE }
}

/** Moves one cell, growing by one if `grow`. Returns false, without moving, if the snake would bite itself. */
export function advance(snake: Snake, grow: boolean): boolean {
  const head = nextHead(snake)
  // The tail moves out of the way unless the snake grows.
  const inTheWay = grow ? snake.body : snake.body.slice(0, -1)
  if (inTheWay.some((c) => sameCell(c, head))) return false
  snake.direction = snake.turns.shift() ?? snake.direction
  snake.body.unshift(head)
  if (!grow) snake.body.pop()
  return true
}

/** Steps between two cells, going over the joined edges when that is shorter. */
export function distance(a: Cell, b: Cell): number {
  const along = (p: number, q: number) => Math.min(Math.abs(p - q), SIZE - Math.abs(p - q))
  return along(a.x, b.x) + along(a.y, b.y)
}

/**
 * Up to `count` free cells for food, each in a block of its own and away from the head. The food
 * sits mid-block with a row below it for its number. When the snake fills too many blocks
 * there are fewer; there is always at least one.
 */
export function foodCells(snake: Snake, count: number, random: () => number): Cell[] {
  const [head] = snake.body
  const free = (c: Cell) => !snake.body.some((b) => sameCell(b, c))
  const blocks: Cell[] = []
  for (let by = 0; by < SIZE; by += SLOT) {
    for (let bx = 0; bx < SIZE; bx += SLOT) {
      const cells = [0, 1].map((dy) => ({ x: bx + 1, y: by + dy })).filter((c) => free(c) && distance(c, head) >= HEAD_ROOM)
      if (cells.length) blocks.push(cells[Math.min(cells.length - 1, Math.floor(random() * cells.length))])
    }
  }
  for (let i = blocks.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(random() * (i + 1)))
    ;[blocks[i], blocks[j]] = [blocks[j], blocks[i]]
  }
  if (blocks.length) return blocks.slice(0, count)
  const all = Array.from({ length: SIZE * SIZE }, (_, i) => ({ x: i % SIZE, y: Math.floor(i / SIZE) }))
  return all.filter(free).slice(0, 1)
}
