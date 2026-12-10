import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ContentBundle } from '../content/schema'
import { seededRandom } from '../minigames/random'
import {
  CALLER_ROLES,
  CALLS_FOR_YOU,
  CALLS_PER_ROUND,
  INSPIZIENT_CALLS,
  buildCallRound,
  isForRole,
  playableRoles,
} from './inspizient-calls'

const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../content/bundle.json'), 'utf8')) as ContentBundle
const role = (id: string) => CALLER_ROLES.find((r) => r.id === id)!

describe('Inspizient calls', () => {
  it('are all spoken lines in the bundle, said by Ines', () => {
    const lines = new Map(bundle.lines.map((l) => [l.id, l]))
    for (const call of INSPIZIENT_CALLS) {
      const line = lines.get(call.lineId)
      expect(line, call.lineId).toBeDefined()
      expect(line!.speaker).toBe('Inspizient')
    }
    expect(new Set(INSPIZIENT_CALLS.map((c) => c.lineId)).size).toBe(INSPIZIENT_CALLS.length)
  })

  it('give every role its own calls, near misses and the whole company', () => {
    const forRole = (id: string) => INSPIZIENT_CALLS.filter((c) => isForRole(c, role(id))).map((c) => c.lineId)
    expect(forRole('neumann')).toContain('weg-zur-buehne.call.buehne')
    expect(forRole('neumann')).toContain('inspizient.call.solisten-buehne')
    expect(forRole('neumann')).not.toContain('inspizient.call.naumann-buehne')
    expect(forRole('neumann')).not.toContain('inspizient.call.herr-neumann-maske')
    expect(forRole('damenchor')).toEqual(
      expect.arrayContaining(['inspizient.call.damenchor-buehne', 'inspizient.call.chor-buehne', 'inspizient.call.alle-buehne']),
    )
    expect(forRole('damenchor')).not.toContain('inspizient.call.herrenchor-buehne')
    expect(forRole('herrenchor')).not.toContain('inspizient.call.damenchor-maske')
    expect(forRole('herrenchor')).not.toContain('inspizient.call.kinderchor-buehne')
    for (const r of CALLER_ROLES) expect(forRole(r.id)).toContain('inspizient.call.alle-buehne')
  })

  it('every role can be played from the real bundle, and none without calls', () => {
    expect(playableRoles(bundle.lines).map((r) => r.id)).toEqual(['neumann', 'damenchor', 'herrenchor'])
    expect(playableRoles([])).toEqual([])
    // Only the learner's own calls: nothing to let pass, so not playable.
    const own = bundle.lines.filter((l) => l.id.startsWith('weg-zur-buehne.call.'))
    expect(playableRoles(own)).toEqual([])
  })
})

describe('buildCallRound', () => {
  it('mixes the role’s calls with others, each once, with the line’s text', () => {
    for (const r of CALLER_ROLES) {
      for (let seed = 1; seed <= 20; seed++) {
        const round = buildCallRound(bundle.lines, r, seededRandom(seed))
        expect(round).toHaveLength(CALLS_PER_ROUND)
        expect(new Set(round.map((q) => q.lineId)).size).toBe(CALLS_PER_ROUND)
        const mine = round.filter((q) => q.forYou)
        expect(mine.length).toBeGreaterThan(0)
        expect(mine.length).toBeLessThanOrEqual(CALLS_FOR_YOU)
        for (const q of round) {
          const line = bundle.lines.find((l) => l.id === q.lineId)!
          expect(q.de).toBe(line.de)
          expect(q.en).toBe(line.en)
          expect(q.forYou).toBe(isForRole(INSPIZIENT_CALLS.find((c) => c.lineId === q.lineId)!, r))
        }
      }
    }
  })

  it('takes CALLS_FOR_YOU of Frau Neumann’s calls', () => {
    const round = buildCallRound(bundle.lines, role('neumann'), seededRandom(7))
    expect(round.filter((q) => q.forYou)).toHaveLength(CALLS_FOR_YOU)
  })

  it('leaves out calls whose line is missing', () => {
    const lines = bundle.lines.filter((l) => l.id !== 'inspizient.call.alle-buehne')
    const round = buildCallRound(lines, role('damenchor'), seededRandom(3))
    expect(round.map((q) => q.lineId)).not.toContain('inspizient.call.alle-buehne')
  })
})
