import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadContentFile } from '../../content/validate'
import { loadCast } from '../../tts/cast'
import { FALLBACK_VOICES, planClips } from '../../tts/plan'
import { HOUSE, LEVEL_TITLES, ROUTES } from './house'
import { doorPosition, dragTo, neighbours, stepInDirection } from './map'

const bundle = loadContentFile(fileURLToPath(new URL('../../../content/bundle.json', import.meta.url)))
const line = (id: string) => {
  const found = bundle.lines.find((l) => l.id === id)
  if (!found) throw new Error(`no spoken line "${id}" in content/bundle.json`)
  return found
}

describe('Weg zur Bühne house', () => {
  const pointIds = HOUSE.points.map((p) => p.id)

  it('has unique ids, and corridors and doors that join real points', () => {
    expect(new Set(pointIds).size).toBe(pointIds.length)
    const roomIds = HOUSE.rooms.map((r) => r.id)
    expect(new Set(roomIds).size).toBe(roomIds.length)
    for (const [a, b] of HOUSE.corridors) expect([a, b].every((id) => pointIds.includes(id))).toBe(true)
    for (const room of HOUSE.rooms) expect(pointIds).toContain(room.door)
    expect(pointIds).toContain(HOUSE.start)
  })

  it('has every point reachable from the stage door', () => {
    const seen = new Set([HOUSE.start])
    const queue = [HOUSE.start]
    while (queue.length) for (const n of neighbours(HOUSE, queue.shift()!)) if (!seen.has(n.id)) queue.push((seen.add(n.id), n.id))
    expect([...seen].sort()).toEqual([...pointIds].sort())
  })

  it('has named rooms inside the map', () => {
    for (const room of HOUSE.rooms) {
      expect(room.de && room.en).toBeTruthy()
      expect(room.x >= 0 && room.y >= 0 && room.x + room.w <= HOUSE.width && room.y + room.h <= HOUSE.height).toBe(true)
    }
  })

  it('has routes with unique ids, a call and directions, to a room on the map', () => {
    const ids = ROUTES.map((r) => r.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const route of ROUTES) {
      expect(HOUSE.rooms.map((r) => r.id)).toContain(route.target)
      expect(line(route.call).de && line(route.call).en).toBeTruthy()
      expect(route.directions.length).toBeGreaterThan(0)
      for (const id of route.directions) expect(line(id).de && line(id).en).toBeTruthy()
    }
  })

  it('has a later level giving directions as seen from the stage, which is the map flipped left to right', () => {
    const level2 = ROUTES.filter((r) => r.level === 2)
    expect(LEVEL_TITLES[2].de).toBe('von der Bühne aus gesehen')
    expect(level2.length).toBeGreaterThanOrEqual(2)
    // The audience is at the bottom of the map, so the stage's left is the map's right.
    const stage = HOUSE.areas.find((a) => a.de === 'Bühne')!
    const audience = HOUSE.areas.find((a) => a.de === 'Zuschauerraum')!
    expect(audience.y).toBeGreaterThan(stage.y)
    const middle = stage.x + stage.w / 2
    for (const route of level2) {
      expect(route.directions.some((d) => line(d).de.includes('von der Bühne aus gesehen'))).toBe(true)
      const room = HOUSE.rooms.find((r) => r.id === route.target)!
      expect(room.de).toBe('Auftritt')
      const side = line(route.directions[0]).de.includes('von links') ? 'left' : 'right'
      expect(room.x + room.w / 2 > middle ? 'left' : 'right').toBe(side)
    }
    // Both stage entrances look the same on the map: only the directions tell them apart.
    expect(HOUSE.rooms.filter((r) => r.de === 'Auftritt')).toHaveLength(2)
  })
})

describe('Weg zur Bühne spoken lines', () => {
  const calls = new Set(ROUTES.map((r) => r.call))
  const directions = new Set(ROUTES.flatMap((r) => r.directions))
  const audio = new Map(bundle.audio.map((a) => [a.id, a]))

  it('has every call spoken by the Inspizient and every direction by the Pförtner, each with its own generated clip', () => {
    for (const id of calls) expect(line(id).speaker).toBe('Inspizient')
    for (const id of directions) expect(line(id).speaker).toBe('Pförtner')
    const audioIds = [...calls, ...directions].map((id) => line(id).audioId)
    expect(new Set(audioIds).size).toBe(audioIds.length)
    for (const id of audioIds) expect(audio.get(id!)?.source).toBe('tts')
  })

  it('has no spoken lines for the game that no route uses', () => {
    const used = new Set([...calls, ...directions])
    expect(bundle.lines.filter((l) => l.id.startsWith('weg-zur-buehne.') && !used.has(l.id))).toEqual([])
  })

  it('gets Ines’s voice for the calls and Karl’s for the directions when the audio is generated', () => {
    const cast = loadCast(
      fileURLToPath(new URL('../../../docs/characters', import.meta.url)),
      FALLBACK_VOICES.map((v) => v.name),
    )
    const clips = new Map(planClips(bundle, cast).clips.map((c) => [c.audioId, c]))
    for (const id of calls) expect(clips.get(line(id).audioId!)).toMatchObject({ characterId: 'ines', text: line(id).de })
    for (const id of directions) expect(clips.get(line(id).audioId!)).toMatchObject({ characterId: 'karl', text: line(id).de })
  })
})

describe('map movement', () => {
  it('steps along a corridor in the direction of an arrow key, or not at all', () => {
    expect(stepInDirection(HOUSE, 'eingang', 1, 0)).toBe('gang-1')
    expect(stepInDirection(HOUSE, 'eingang', 0, 1)).toBe('links-1')
    expect(stepInDirection(HOUSE, 'eingang', -1, 0)).toBeNull()
    expect(stepInDirection(HOUSE, 'eingang', 0, -1)).toBeNull()
  })

  it('follows a drag past half way along a corridor, and on round corners', () => {
    // Not yet half way to gang-1 (x 4 → 7).
    expect(dragTo(HOUSE, 'eingang', 5.4, 2.5)).toBe('eingang')
    expect(dragTo(HOUSE, 'eingang', 5.6, 2.6)).toBe('gang-1')
    // A drag past several points in one move goes along them all.
    expect(dragTo(HOUSE, 'eingang', 12, 2.4)).toBe('gang-2')
    expect(dragTo(HOUSE, 'eingang', 12.5, 2.4)).toBe('gang-3')
    // ...but doesn't cut a corner.
    expect(dragTo(HOUSE, 'eingang', 14.2, 5)).toBe('eingang')
    // A continuous drag goes round the corner at gang-3.
    let at = 'eingang'
    for (let x = 4; x <= 14; x += 0.5) at = dragTo(HOUSE, at, x, 2.5)
    for (let y = 2.5; y <= 4.5; y += 0.5) at = dragTo(HOUSE, at, 14, y)
    expect(at).toBe('rechts-1')
    // Too far from any corridor: no move.
    expect(dragTo(HOUSE, 'eingang', 7, 6)).toBe('eingang')
  })

  it('puts each door on the wall facing its corridor point', () => {
    const at = (id: string) => doorPosition(HOUSE, HOUSE.rooms.find((r) => r.id === id)!)
    expect(at('maske')).toEqual({ x: 10.5, y: 1.7, vertical: false })
    expect(at('requisite')).toEqual({ x: 3.2, y: 10, vertical: true })
    expect(at('auftritt-a')).toEqual({ x: 5.7, y: 10, vertical: true })
  })
})
