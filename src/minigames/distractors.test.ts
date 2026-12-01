import { describe, expect, it } from 'vitest'
import { pickDistractors } from './distractors'
import { pickRandomGame } from './registry'

// A seeded random source, so tie-breaks are repeatable.
function seeded(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 1103515245 + 12345) % 2 ** 31
    return s / 2 ** 31
  }
}

describe('pickDistractors', () => {
  it('picks the candidates closest to the answer by Levenshtein distance, closest first', () => {
    const candidates = ['Kantine', 'Probe', 'Proben', 'Garderobe', 'Robe', 'Inspizient']
    for (let seed = 1; seed <= 10; seed++) {
      const picked = pickDistractors('Probe', candidates, 3, { random: seeded(seed) })
      // Proben and Robe are 1 edit away (in either order), Garderobe 5, Kantine 6, Inspizient 9.
      expect(picked.slice(0, 2).sort()).toEqual(['Proben', 'Robe'])
      expect(picked[2]).toBe('Garderobe')
    }
  })

  it('never offers the answer itself, even spelt differently', () => {
    const picked = pickDistractors('die Bühne', ['Die Buehne', ' die  Bühne ', 'die Bühnen', 'der Bühne'], 4)
    expect(picked).not.toContain('Die Buehne')
    expect(picked).not.toContain(' die  Bühne ')
    expect(picked.sort()).toEqual(['der Bühne', 'die Bühnen'])
  })

  it('offers each distinct text once', () => {
    const picked = pickDistractors('Tag', ['Tage', 'tage', 'Tage', 'Nacht'], 3, { random: seeded(2) })
    expect(picked.map((p) => p.toLowerCase())).toEqual(['tage', 'nacht'])
  })

  it('returns fewer when there are not enough candidates, and none for a count of 0', () => {
    expect(pickDistractors('eins', ['zwei'], 3)).toEqual(['zwei'])
    expect(pickDistractors('eins', ['zwei', 'drei'], 0)).toEqual([])
    expect(pickDistractors('eins', [], 3)).toEqual([])
  })

  it('breaks ties at random, with the random source given', () => {
    const tied = ['Bat', 'Cat', 'Hat', 'Mat', 'Rat']
    const first = new Set<string>()
    for (let seed = 1; seed <= 20; seed++) first.add(pickDistractors('Pat', tied, 1, { random: seeded(seed) })[0])
    expect(first.size).toBeGreaterThan(1)
    expect(pickDistractors('Pat', tied, 2, { random: seeded(7) })).toEqual(pickDistractors('Pat', tied, 2, { random: seeded(7) }))
  })

  it('compares any record through `text`', () => {
    const items = [
      { id: 'a', de: 'Probebühne' },
      { id: 'b', de: 'Pförtner' },
      { id: 'c', de: 'Hauptbühne' },
    ]
    expect(pickDistractors('Probebühnen', items, 2, { text: (i) => i.de, random: seeded(3) }).map((i) => i.id)).toEqual([
      'a',
      'c',
    ])
  })
})

describe('pickRandomGame', () => {
  it('picks by the random source, and null when there are no games', () => {
    const games = ['a', 'b', 'c']
    expect(pickRandomGame(games, () => 0)).toBe('a')
    expect(pickRandomGame(games, () => 0.5)).toBe('b')
    expect(pickRandomGame(games, () => 0.999999)).toBe('c')
    expect(pickRandomGame(games, () => 1)).toBe('c')
    expect(pickRandomGame([], () => 0.5)).toBeNull()
  })
})
