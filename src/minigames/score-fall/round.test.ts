import { describe, expect, it } from 'vitest'
import { isMatchable, pace, ScoreFallRound } from './round'

describe('Score Fall', () => {
  it('starts on crotchets and gives a common feature after breaking three', () => {
    const round = new ScoreFallRound(() => 0)
    expect(round.feature).toBe('crotchet')
    expect(round.breakBlock(1)).toEqual({ removed: 1, matched: false, changed: false })
    expect(round.breakBlock(5)).toEqual({ removed: 1, matched: false, changed: false })
    expect(round.breakBlock(7)).toEqual({ removed: 1, matched: false, changed: true })
    expect(round.breaks).toBe(0)
    expect(round.feature === 'stave' || isMatchable(round.feature)).toBe(true)
  })

  it('changes the feature immediately on a miss and changes it again on a timeout', () => {
    const round = new ScoreFallRound(() => 0)
    const original = round.blocks.length
    expect(round.breakBlock(2)).toEqual({ removed: 0, matched: false, changed: true })
    expect(round.blocks).toHaveLength(original)
    const afterMiss = round.feature
    expect(afterMiss).not.toBe('crotchet')
    round.nextFeature()
    expect(round.feature).not.toBe(afterMiss)
  })

  it('picks a feature from the existing stack when only the new piece has a crotchet', () => {
    const round = new ScoreFallRound(() => 0)
    round.blocks = round.blocks.filter(({ id }) => id === 3 || id === 9)
    round.feature = 'time'

    round.nextFeature()

    expect(round.feature).toBe('minim')
  })

  it('uses the falling fragment when the stack has been cleared', () => {
    const round = new ScoreFallRound(() => 0)
    round.blocks = round.blocks.filter(({ id }) => id === 9)
    round.feature = 'time'

    round.nextFeature()

    expect(round.feature).toBe('crotchet')
    expect(round.breakBlock(9).removed).toBe(1)
  })

  it('clears edge neighbours of either fragment in a pair of identical time signatures', () => {
    const round = new ScoreFallRound(() => 0)
    round.feature = 'time'

    expect(round.breakBlock(1)).toEqual({ removed: 1, matched: false, changed: false }) // 4/4
    expect(round.breakBlock(3)).toEqual({ removed: 5, matched: true, changed: false }) // 4/4

    expect(round.blocks.map(({ id }) => id)).toEqual([7, 8, 9])
    expect(round.breaks).toBe(2)
    expect(round.breakBlock(7).changed).toBe(true)
    expect(round.feature).not.toBe('time')
  })

  it('keeps different key signatures independent when making pairs', () => {
    const round = new ScoreFallRound(() => 0)
    round.feature = 'key'

    expect(round.breakBlock(1).matched).toBe(false) // G-Dur
    expect(round.breakBlock(4).matched).toBe(false) // F-Dur
    expect(round.breakBlock(3).matched).toBe(true) // G-Dur
    expect(round.breaks).toBe(0)
  })

  it('drops upper fragments after their support breaks', () => {
    const round = new ScoreFallRound(() => 0)
    round.feature = 'stave'
    round.breakBlock(1)
    round.breakBlock(2)
    const supported = round.blocks.find(({ id }) => id === 4)!
    expect(supported.row).toBe(14)
    expect(round.drop()).toBe(false)
    expect(supported.row).toBe(15)
    expect(round.blocks.find(({ id }) => id === 7)?.row).toBe(14)
  })

  it('lets a fragment enter the top row and only ends when one lands there', () => {
    const round = new ScoreFallRound(() => 0)
    expect(round.blocks.some(({ row }) => row === 0)).toBe(true)
    expect(round.drop()).toBe(false)
    for (let tick = 0; tick < 200; tick++) {
      if (round.drop()) {
        expect(round.blocks.some(({ row }) => row === 0)).toBe(true)
        return
      }
    }
    throw new Error('The board should have filled up')
  })

  it('speeds both clocks up and caps the feature window at two seconds', () => {
    expect(pace(0)).toEqual({ promptMs: 5000, dropMs: 520 })
    expect(pace(60_000).promptMs).toBe(3500)
    expect(pace(60_000).dropMs).toBeLessThan(520)
    expect(pace(120_000)).toEqual({ promptMs: 2000, dropMs: 145 })
    expect(pace(250_000)).toEqual(pace(120_000))
  })
})
