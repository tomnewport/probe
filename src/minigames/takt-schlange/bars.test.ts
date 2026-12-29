import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ContentBundle } from '../../content/schema'
import { germanNumber } from '../../content/track-helpers'
import { seededRandom } from '../random'
import { BARS_PER_PASSAGE, DECOYS, decoysFor, NEAR, numberParts, PASSAGES, planBars, soundAlikes, wagnerBars } from './bars'

const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../../content/bundle.json'), 'utf8')) as ContentBundle
const seeds = Array.from({ length: 200 }, (_, i) => i)

describe('numberParts', () => {
  it('splits a number where it is spoken', () => {
    expect(numberParts(17)).toEqual(['siebzehn'])
    expect(numberParts(100)).toEqual(['hundert'])
    expect(numberParts(117)).toEqual(['hundert', 'siebzehn'])
    expect(numberParts(1000)).toEqual(['tausend'])
    expect(numberParts(1017)).toEqual(['tausend', 'siebzehn'])
    expect(numberParts(1162)).toEqual(['tausend', 'einhundert', 'zweiundsechzig'])
    expect(numberParts(2300)).toEqual(['zweitausend', 'dreihundert'])
  })

  it('always joins back to the whole number', () => {
    for (let n = 1; n <= 9999; n++) expect(numberParts(n).join('')).toBe(germanNumber(n))
  })
})

describe('soundAlikes', () => {
  it('pairs every -zehn with its -zig, both ways', () => {
    for (let unit = 3; unit <= 9; unit++) {
      expect(soundAlikes(10 + unit)[0]).toBe(unit * 10)
      expect(soundAlikes(unit * 10)[0]).toBe(10 + unit)
    }
  })

  it('swaps units and tens, and keeps the thousands and hundreds', () => {
    expect(soundAlikes(24)).toEqual([42])
    expect(soundAlikes(1417)).toEqual([1470])
    expect(soundAlikes(1284)).toEqual([1248])
    expect(soundAlikes(61)).toEqual([16, 71])
    expect(soundAlikes(12)).toEqual([])
  })
})

describe('decoysFor', () => {
  it('gives sound-alikes and neighbours within 3, all different, for every bar', () => {
    for (let bar = 4; bar <= 9990; bar += 1 + (bar % 3)) {
      const decoys = decoysFor(bar, seededRandom(bar))
      expect(decoys, String(bar)).toHaveLength(DECOYS)
      expect(new Set([bar, ...decoys.map((d) => d.bar)]).size, String(bar)).toBe(DECOYS + 1)
      const sound = decoys.filter((d) => d.kind === 'sound')
      const near = decoys.filter((d) => d.kind === 'near')
      expect(sound.length, String(bar)).toBeGreaterThanOrEqual(1)
      expect(near.length, String(bar)).toBeGreaterThanOrEqual(2)
      for (const d of near) expect(Math.abs(d.bar - bar)).toBeLessThanOrEqual(NEAR)
      if (bar >= 1000) for (const d of decoys) expect(d.bar).toBeGreaterThanOrEqual(1000)
    }
  })

  it('always offers siebzig beside siebzehn', () => {
    for (const s of seeds) {
      expect(decoysFor(17, seededRandom(s))).toContainEqual({ bar: 70, kind: 'sound' })
      expect(decoysFor(1470, seededRandom(s))).toContainEqual({ bar: 1417, kind: 'sound' })
    }
  })
})

describe('planBars', () => {
  it.each(['probe', 'wagner'] as const)('counts up in runs of consecutive bars (%s)', (pack) => {
    for (const s of seeds) {
      const bars = planBars(pack, bundle, seededRandom(s))
      expect(bars).toHaveLength(PASSAGES * BARS_PER_PASSAGE)
      bars.forEach((bar, i) => {
        if (i % BARS_PER_PASSAGE) expect(bar).toBe(bars[i - 1] + 1)
        else if (i) expect(bar).toBeGreaterThan(bars[i - 1])
      })
    }
  })

  it('takes the Wagner pack through the four-digit bars the Wagner track teaches', () => {
    const taught = wagnerBars(bundle)
    expect(taught).toEqual(expect.arrayContaining([1284, 1017, 1417, 1470]))
    for (const s of seeds) {
      const bars = planBars('wagner', bundle, seededRandom(s))
      for (const bar of bars) expect(bar).toBeGreaterThanOrEqual(1000)
      for (const bar of bars) expect(bar).toBeLessThanOrEqual(9999)
      for (let p = 0; p < PASSAGES; p++) {
        expect(bars.slice(p * BARS_PER_PASSAGE, (p + 1) * BARS_PER_PASSAGE).some((b) => taught.includes(b))).toBe(true)
      }
    }
  })

  it('gives every other round -zehn and -zig numbers, up to three digits', () => {
    for (const s of seeds) {
      const bars = planBars('probe', bundle, seededRandom(s))
      expect(bars.some((b) => b >= 13 && b <= 19)).toBe(true)
      expect(bars.some((b) => b >= 30 && b <= 90 && b % 10 === 0)).toBe(true)
      expect(Math.max(...bars)).toBeGreaterThan(99)
      expect(Math.max(...bars)).toBeLessThanOrEqual(999)
    }
  })
})
