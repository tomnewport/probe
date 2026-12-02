import { describe, expect, it } from 'vitest'
import { seededRandom } from '../registry'
import {
  allReadings,
  canMake,
  DECOYS,
  everydayWords,
  FIRST_HOUR,
  formatTime,
  germanNumber,
  LAST_HOUR,
  LEVELS,
  planSlips,
  SLIPS_PER_LEVEL,
  twentyFourHourWords,
} from './clock'

const t = (h: number, m = 0) => h * 60 + m
const say = (words: string[]) => words.join(' ')

describe('germanNumber', () => {
  it('spells 1–59', () => {
    expect([1, 2, 7, 10, 11, 12, 13, 16, 17, 19, 20, 21, 22, 30, 45, 59].map(germanNumber)).toEqual([
      'eins',
      'zwei',
      'sieben',
      'zehn',
      'elf',
      'zwölf',
      'dreizehn',
      'sechzehn',
      'siebzehn',
      'neunzehn',
      'zwanzig',
      'einundzwanzig',
      'zweiundzwanzig',
      'dreißig',
      'fünfundvierzig',
      'neunundfünfzig',
    ])
    expect(() => germanNumber(0)).toThrow()
    expect(() => germanNumber(60)).toThrow()
  })
})

describe('readings', () => {
  it('reads full hours, quarters and halves the everyday way, on a 12-hour clock', () => {
    expect(say(everydayWords(t(10)))).toBe('zehn Uhr')
    expect(say(everydayWords(t(13)))).toBe('ein Uhr')
    expect(say(everydayWords(t(18)))).toBe('sechs Uhr')
    expect(say(everydayWords(t(10, 15)))).toBe('Viertel nach zehn')
    expect(say(everydayWords(t(13, 15)))).toBe('Viertel nach eins')
    expect(say(everydayWords(t(10, 30)))).toBe('halb elf')
    expect(say(everydayWords(t(12, 30)))).toBe('halb eins')
    expect(say(everydayWords(t(10, 45)))).toBe('Viertel vor elf')
    expect(say(everydayWords(t(11, 45)))).toBe('Viertel vor zwölf')
    expect(say(everydayWords(t(19, 30)))).toBe('halb acht')
    expect(() => everydayWords(t(10, 20))).toThrow()
  })

  it('reads the 24-hour clock in spoken order', () => {
    expect(say(twentyFourHourWords(t(18, 30)))).toBe('achtzehn Uhr dreißig')
    expect(say(twentyFourHourWords(t(10, 45)))).toBe('zehn Uhr fünfundvierzig')
    expect(say(twentyFourHourWords(t(13)))).toBe('dreizehn Uhr')
    expect(say(twentyFourHourWords(t(21, 15)))).toBe('einundzwanzig Uhr fünfzehn')
    expect(say(twentyFourHourWords(t(1, 15)))).toBe('ein Uhr fünfzehn')
  })

  it('lists every correct reading of a time', () => {
    expect(allReadings(t(18, 30)).map(say)).toEqual(['achtzehn Uhr dreißig', 'halb sieben', 'sechs Uhr dreißig'])
    expect(allReadings(t(10)).map(say)).toEqual(['zehn Uhr', 'zehn Uhr'])
  })

  it('formats times as on a Dispo', () => {
    expect(formatTime(t(9, 5))).toBe('09:05')
    expect(formatTime(t(18, 30))).toBe('18:30')
  })
})

describe('planSlips', () => {
  it('ramps the levels: full hours, then quarters and halves, then the 24-hour clock', () => {
    const slips = planSlips(seededRandom(1), ['Bühnenprobe'])
    expect(slips).toHaveLength(LEVELS.length * SLIPS_PER_LEVEL)
    expect(slips.map((s) => s.level.number)).toEqual(LEVELS.flatMap((l) => Array(SLIPS_PER_LEVEL).fill(l.number)))
    for (const slip of slips) {
      expect(slip.call).toBe('Bühnenprobe')
      const m = slip.time % 60
      if (slip.level.number === 1) {
        expect(m).toBe(0)
        expect(slip.answer).toEqual(everydayWords(slip.time))
      } else if (slip.level.number === 2) {
        expect([15, 30, 45]).toContain(m)
        expect(slip.answer).toEqual(everydayWords(slip.time))
      } else {
        expect(slip.answer).toEqual(twentyFourHourWords(slip.time))
      }
    }
  })

  it('keeps each level’s calls in the order of the day, within the Tagesplan’s hours', () => {
    for (let seed = 0; seed < 50; seed++) {
      const slips = planSlips(seededRandom(seed))
      for (const level of LEVELS) {
        const times = slips.filter((s) => s.level === level).map((s) => s.time)
        expect([...times].sort((a, b) => a - b)).toEqual(times)
        expect(new Set(times).size).toBe(times.length)
        for (const time of times) {
          expect(time).toBeGreaterThanOrEqual(t(FIRST_HOUR))
          expect(time).toBeLessThanOrEqual(t(LAST_HOUR))
        }
      }
    }
  })

  it('offers the answer’s words with decoys that never make another correct reading', () => {
    for (let seed = 0; seed < 200; seed++) {
      for (const slip of planSlips(seededRandom(seed))) {
        expect(slip.tiles).toHaveLength(slip.answer.length + DECOYS)
        expect(canMake(slip.answer, slip.tiles)).toBe(true)
        for (const reading of allReadings(slip.time)) {
          if (say(reading) !== say(slip.answer)) expect(canMake(reading, slip.tiles)).toBe(false)
        }
      }
    }
  })

  it('has no call names when the content has none', () => {
    expect(planSlips(seededRandom(3)).every((s) => s.call === undefined)).toBe(true)
  })
})
