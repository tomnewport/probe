import type { HouseMap, MapPoint, Room } from './house'

/** The points joined to `id` by a corridor. */
export function neighbours(house: HouseMap, id: string): MapPoint[] {
  const out: MapPoint[] = []
  for (const [a, b] of house.corridors) {
    const other = a === id ? b : b === id ? a : undefined
    const point = other === undefined ? undefined : house.points.find((p) => p.id === other)
    if (point) out.push(point)
  }
  return out
}

function pointById(house: HouseMap, id: string): MapPoint {
  const point = house.points.find((p) => p.id === id)
  if (!point) throw new Error(`No point "${id}" on the map`)
  return point
}

/**
 * The neighbour of `from` in the direction (dx, dy) (e.g. (1, 0) for the arrow key
 * Right), or null if no corridor goes that way (within 45°).
 */
export function stepInDirection(house: HouseMap, from: string, dx: number, dy: number): string | null {
  const here = pointById(house, from)
  let best: string | null = null
  let bestCos = Math.SQRT1_2
  for (const n of neighbours(house, from)) {
    const vx = n.x - here.x
    const vy = n.y - here.y
    const cos = (vx * dx + vy * dy) / (Math.hypot(vx, vy) * Math.hypot(dx, dy) || 1)
    if (cos > bestCos) {
      bestCos = cos
      best = n.id
    }
  }
  return best
}

/** How far from a corridor (in map units) a drag still follows it. */
export const DRAG_BAND = 1.2

/**
 * Where a drag to (x, y) takes the learner from `from`: along a corridor to the next
 * point once the drag is more than half way to it and within `band` of the corridor, and on
 * along further corridors while the drag stays ahead. Returns `from` if it doesn't move.
 */
export function dragTo(house: HouseMap, from: string, x: number, y: number, band = DRAG_BAND): string {
  let current = from
  // Each step moves strictly closer to the pointer, so this ends; the cap is a safeguard.
  for (let i = 0; i < house.points.length; i++) {
    const here = pointById(house, current)
    let next: string | null = null
    let bestT = 0.5
    for (const n of neighbours(house, current)) {
      const vx = n.x - here.x
      const vy = n.y - here.y
      const len2 = vx * vx + vy * vy
      if (len2 === 0) continue
      const t = ((x - here.x) * vx + (y - here.y) * vy) / len2
      // Distance from the corridor's line, so a drag straight on past the next point keeps going.
      const off = Math.hypot(x - (here.x + t * vx), y - (here.y + t * vy))
      if (off <= band && t > bestT) {
        bestT = t
        next = n.id
      }
    }
    if (next === null) break
    current = next
  }
  return current
}

/**
 * Where a room's door is drawn: on the room's wall nearest its corridor point, with the
 * wall's orientation.
 */
export function doorPosition(house: HouseMap, room: Room): { x: number; y: number; vertical: boolean } {
  const p = pointById(house, room.door)
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
  if (p.x < room.x) return { x: room.x, y: clamp(p.y, room.y, room.y + room.h), vertical: true }
  if (p.x > room.x + room.w) return { x: room.x + room.w, y: clamp(p.y, room.y, room.y + room.h), vertical: true }
  if (p.y < room.y) return { x: clamp(p.x, room.x, room.x + room.w), y: room.y, vertical: false }
  return { x: clamp(p.x, room.x, room.x + room.w), y: room.y + room.h, vertical: false }
}
