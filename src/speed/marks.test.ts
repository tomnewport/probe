import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ScoreMap } from '../score/map'
import { barAt } from './find-the-place'
import {
  MARK_IT_IN_COUNT,
  checkMarks,
  markBoxes,
  markKey,
  markNear,
  markPools,
  markQuestion,
  pickMarkQuestions,
  wordAt,
  wordRegions,
  type Mark,
} from './marks'

const load = (name: string) => ScoreMap.parse(JSON.parse(readFileSync(resolve(__dirname, `../../content/scores/${name}/map.json`), 'utf8')))
const map = load('abendlied')
const word = (text: string) => map.words.findIndex((w) => w.text === text)

const seeded = (seed = 1) => () => {
  seed = (seed * 16807) % 2147483647
  return (seed - 1) / 2147483646
}

describe('markPools', () => {
  const pools = markPools(map)
  const words = (marks: Mark[]) => marks.map((m) => ('word' in m ? map.words[m.word].text : ''))

  it('asks for breaths and fermatas where a singer would make one', () => {
    expect(words(pools.atem)).toEqual(['Abend', 'sinkt', 'Licht', 'Fenster', 'blinkt', 'Lied', 'Tag', 'Hause'])
    // One syllable each; „zieht“ already has a printed fermata in its bar.
    expect(words(pools.fermate)).toEqual(['sinkt', 'Licht', 'blinkt', 'Lied', 'Tag'])
  })

  it('cuts two or three bars inside the excerpt, never its first full bar or its last', () => {
    for (const m of pools.strich) {
      if (m.tool !== 'strich') throw new Error('not a cut')
      const [a, b] = [m.from, m.to].map((id) => map.bars.findIndex((x) => x.id === id))
      expect(b - a === 1 || b - a === 2).toBe(true)
      expect(a).toBeGreaterThan(1)
      expect(b).toBeLessThan(map.bars.length - 1)
    }
  })

  it('leaves bars with a printed dynamic or direction alone', () => {
    expect([...new Set(pools.dynamik.map((m) => ('bar' in m ? m.bar : '')))]).toEqual(['m2', 'm4', 'm6', 'm8'])
  })
})

describe('markQuestion', () => {
  it('says one change, and joins two with Und', () => {
    const cut: Mark = { tool: 'strich', from: 'm2', to: 'm4' }
    const breath: Mark = { tool: 'atem', word: word('Lied') }
    const both = markQuestion(map, 'zwei', [
      { mark: cut, erase: false },
      { mark: breath, erase: false },
    ])
    expect(both.text).toBe('Wir machen einen Strich von Takt 2 bis einschließlich Takt 4. Und nach „Lied“ bitte atmen.')
    expect(both.readBack).toBe('Also: Strich von Takt 2 bis einschließlich Takt 4, Atem nach „Lied“.')
    const rubbed = markQuestion(map, 'radieren', [{ mark: { tool: 'fermate', word: word('Tag') }, erase: true }])
    expect(rubbed.text).toBe('Die Fermate auf „Tag“ bitte wieder ausradieren.')
    expect(markQuestion(map, 'dynamik', [{ mark: { tool: 'cresc', bar: 'm6' }, erase: false }]).readBack).toBe('Also: Crescendo in Takt 6.')
  })
})

describe('pickMarkQuestions', () => {
  it.each(['abendlied', 'tannhauser-abendstern'])('%s: gives a full drill that can be answered, whatever the draw', (name) => {
    const score = load(name)
    for (let seed = 1; seed <= 200; seed++) {
      const questions = pickMarkQuestions(score, undefined, seeded(seed))
      expect(questions).toHaveLength(MARK_IT_IN_COUNT)
      expect(questions.at(-1)!.kind).toBe('zwei')
      expect(new Set(questions.flatMap((q) => q.tasks.map((t) => markKey(t.mark)))).size).toBe(MARK_IT_IN_COUNT + 1)
      for (const q of questions) {
        // Nothing to do can't be right; doing what was asked is.
        expect(checkMarks(q, q.initial).correct).toBe(false)
        const erased = q.tasks.filter((t) => t.erase).map((t) => markKey(t.mark))
        for (const key of erased) expect(q.initial.map(markKey)).toContain(key)
        const done = [...q.initial.filter((m) => !erased.includes(markKey(m))), ...q.tasks.filter((t) => !t.erase).map((t) => t.mark)]
        expect(checkMarks(q, done).correct).toBe(true)
      }
    }
  })

  it('has no questions for an excerpt too short to mark', () => {
    const tiny: ScoreMap = { ...map, bars: map.bars.slice(0, 1), words: [], markings: [{ ...map.markings[0], type: 'dir', bar: '0' }] }
    expect(pickMarkQuestions(tiny)).toEqual([])
  })
})

describe('checkMarks', () => {
  const lied: Mark = { tool: 'atem', word: word('Lied') }
  const tag: Mark = { tool: 'atem', word: word('Tag') }

  it('reports missing, unasked and wrongly rubbed-out marks', () => {
    const add = markQuestion(map, 'atem', [{ mark: lied, erase: false }], [tag])
    expect(checkMarks(add, [tag, lied]).correct).toBe(true)
    expect(checkMarks(add, [lied])).toMatchObject({ correct: false, lost: [tag], extra: [] })
    expect(checkMarks(add, [tag, { tool: 'fermate', word: word('Lied') }])).toMatchObject({ correct: false, extra: [{ tool: 'fermate' }], tasks: [{ done: false }] })
  })
})

describe('regions', () => {
  it('give every word of a system its own part of the line, with no gaps', () => {
    for (const tool of ['atem', 'fermate'] as const) {
      const regions = wordRegions(map, map.bars[3], tool)
      expect(regions.map((r) => map.words[r.word].text)).toEqual(['das', 'Licht', 'im', 'Fenster', 'Fenster', 'blinkt', 'sing', 'ich', 'dir', 'ein', 'kleines'])
      expect(regions[0].box[0]).toBe(0)
      regions.forEach((r, i) => regions[i + 1] && expect(r.box[0] + r.box[2]).toBeCloseTo(regions[i + 1].box[0]))
    }
  })

  it('a tap on a word, or for a breath in the space after it, belongs to that word', () => {
    const licht = map.words[word('Licht')].notes[0].box
    const im = map.words[word('im')].notes[0].box
    const y = licht[1]
    const bar = barAt(map, licht[0] + 10, y)!
    expect(wordAt(map, bar, licht[0] + 10, 'atem')).toBe(word('Licht'))
    expect(wordAt(map, bar, im[0] - 5, 'atem')).toBe(word('Licht'))
    expect(wordAt(map, bar, licht[0] - 10, 'fermate')).toBe(word('Licht'))
  })
})

describe('markBoxes', () => {
  it('draws a cut across systems in one box per system, and every mark on the page', () => {
    expect(markBoxes(map, { tool: 'strich', from: 'm2', to: 'm4' })).toHaveLength(2)
    const [vx, vy, vw, vh] = map.viewBox
    for (const mark of Object.values(markPools(map)).flat()) {
      for (const [x, y, w, h] of markBoxes(map, mark)) {
        expect(x).toBeGreaterThanOrEqual(vx)
        expect(y).toBeGreaterThanOrEqual(vy)
        expect(x + w).toBeLessThanOrEqual(vw)
        expect(y + h).toBeLessThanOrEqual(vh)
      }
    }
  })

  it('the rubber takes the nearest mark, the smaller one inside a cut, and nothing far away', () => {
    const cut: Mark = { tool: 'strich', from: 'm3', to: 'm4' }
    const breath: Mark = { tool: 'atem', word: word('Licht') }
    const [x, y, w, h] = markBoxes(map, breath)[0]
    expect(markNear(map, [cut, breath], [x + w / 2, y + h / 2])).toBe(breath)
    expect(markNear(map, [cut, breath], [650, 380])).toBe(cut)
    expect(markNear(map, [breath], [900, 700])).toBeUndefined()
  })
})
