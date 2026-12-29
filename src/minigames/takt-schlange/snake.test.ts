import { describe, expect, it } from 'vitest'
import { seededRandom } from '../random'
import { advance, distance, foodCells, HEAD_ROOM, newSnake, nextHead, sameCell, SIZE, SLOT, START_LENGTH, steer } from './snake'

describe('snake', () => {
  it('moves, and grows by one when it eats', () => {
    const s = newSnake()
    expect(s.body).toHaveLength(START_LENGTH)
    const head = nextHead(s)
    expect(advance(s, false)).toBe(true)
    expect(s.body[0]).toEqual(head)
    expect(s.body).toHaveLength(START_LENGTH)
    advance(s, true)
    expect(s.body).toHaveLength(START_LENGTH + 1)
  })

  it('comes back on the other side of the board', () => {
    const s = newSnake()
    s.body = [{ x: SIZE - 1, y: 0 }, { x: SIZE - 2, y: 0 }]
    expect(nextHead(s)).toEqual({ x: 0, y: 0 })
    steer(s, 'up')
    expect(nextHead(s)).toEqual({ x: SIZE - 1, y: SIZE - 1 })
  })

  it('never turns back on itself, and keeps two quick turns', () => {
    const s = newSnake()
    steer(s, 'left')
    steer(s, 'right')
    expect(s.turns).toEqual([])
    steer(s, 'up')
    steer(s, 'down')
    steer(s, 'left')
    steer(s, 'down')
    expect(s.turns).toEqual(['up', 'left'])
    advance(s, false)
    expect(s.direction).toBe('up')
    advance(s, false)
    expect(s.direction).toBe('left')
  })

  it('bites itself, but may follow its own tail', () => {
    const square = () => [{ x: 1, y: 1 }, { x: 1, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 1 }]
    const s = { body: square(), direction: 'right' as const, turns: [] }
    expect(advance(s, true)).toBe(false)
    expect(s.body).toEqual(square())
    expect(advance(s, false)).toBe(true)
  })

  it('puts each food in a block of its own, off the snake and away from its head', () => {
    for (let seed = 0; seed < 200; seed++) {
      const s = newSnake()
      const cells = foodCells(s, 5, seededRandom(seed))
      expect(cells).toHaveLength(5)
      expect(new Set(cells.map((c) => `${Math.floor(c.x / SLOT)},${Math.floor(c.y / SLOT)}`)).size).toBe(5)
      for (const c of cells) {
        expect(s.body.some((b) => sameCell(b, c))).toBe(false)
        expect(distance(c, s.body[0])).toBeGreaterThanOrEqual(HEAD_ROOM)
      }
    }
  })

  it('still finds a cell when the snake fills every block', () => {
    const body = Array.from({ length: SIZE * SIZE - 1 }, (_, i) => ({ x: i % SIZE, y: Math.floor(i / SIZE) }))
    expect(foodCells({ body, direction: 'right', turns: [] }, 5, () => 0)).toEqual([{ x: SIZE - 1, y: SIZE - 1 }])
  })
})
