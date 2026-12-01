// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ScoreExcerpt } from '../content/schema'
import type { NewAttempt } from '../learner/repository'
import { ScoreMap, type Bar } from '../score/map'
import {
  ANCHOR_KINDS,
  FIND_THE_PLACE_EXERCISE,
  barAt,
  buildPlaceQuestions,
  loadExcerpt,
  markName,
  pickPlaceQuestions,
  renderFindThePlaceDrill,
  speakInstruction,
  type PlaceAnswer,
  type PlaceQuestion,
  type SpeechLike,
} from './find-the-place'

const contentRoot = join(dirname(fileURLToPath(import.meta.url)), '../../content/')
const svg = readFileSync(`${contentRoot}scores/abendlied/excerpt.svg`, 'utf8')
const map = ScoreMap.parse(JSON.parse(readFileSync(`${contentRoot}scores/abendlied/map.json`, 'utf8')))
const score: ScoreExcerpt = {
  id: 'score.abendlied',
  title: 'Abendlied, bars 0–8',
  composer: 'Probe',
  work: 'Abendlied',
  source: 'test',
  rights: 'test',
  svg: 'scores/abendlied/excerpt.svg',
  map: 'scores/abendlied/map.json',
}
const bar = (n: string) => map.bars.find((b) => b.n === n)!
const centre = (b: Bar): [number, number] => [b.box[0] + b.box[2] / 2, b.box[1] + b.box[3] / 2]

/** A seeded random source, so picks are repeatable. */
const seeded = (seed = 1) => () => {
  seed = (seed * 16807) % 2147483647
  return (seed - 1) / 2147483646
}

describe('barAt', () => {
  it('finds the bar under a point anywhere in it, edges and lyrics included', () => {
    for (const b of map.bars) {
      expect(barAt(map, ...centre(b))?.id).toBe(b.id)
      expect(barAt(map, b.box[0] + 3, b.box[1] + 1)?.id).toBe(b.id)
      expect(barAt(map, b.box[0] + b.box[2] - 2, b.box[1] + b.box[3] - 1)?.id).toBe(b.id)
    }
    // The left page margin and the staff label belong to the first bar of the system.
    expect(barAt(map, 1, 50)?.id).toBe(map.bars[0].id)
  })

  it('takes the first bar when a point is on a barline two bars share', () => {
    const [a, b] = map.bars
    const shared = (a.box[0] + a.box[2] + b.box[0]) / 2
    expect(shared).toBeLessThan(a.box[0] + a.box[2])
    expect(shared).toBeGreaterThan(b.box[0])
    expect(barAt(map, shared, a.box[1] + 10)?.id).toBe(a.id)
  })

  it('finds nothing outside the page', () => {
    expect(barAt(map, -5, 10)).toBeUndefined()
    expect(barAt(map, 10, map.viewBox[3] + 5)).toBeUndefined()
  })
})

describe('buildPlaceQuestions', () => {
  const all = buildPlaceQuestions(map)
  const pairs = (qs: PlaceQuestion[]) => qs.map((q) => [q.text, map.bars.find((b) => b.id === q.barId)!.n])

  it('names every full bar by number, but not the Auftakt', () => {
    expect(pairs(all.bar)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8'].map((n) => [`Takt ${n}`, n]))
  })

  it('counts bars from a rehearsal mark', () => {
    expect(pairs(all.rehearsal)).toEqual([
      ['Zwei Takte vor Buchstabe A', '3'],
      ['Einen Takt vor Buchstabe A', '4'],
      ['Buchstabe A', '5'],
      ['Einen Takt nach Buchstabe A', '6'],
      ['Zwei Takte nach Buchstabe A', '7'],
      ['Drei Takte nach Buchstabe A', '8'],
    ])
  })

  it('names the Auftakt', () => {
    expect(pairs(all.auftakt)).toEqual([['Vom Auftakt', '0']])
  })

  it('names words sung in one bar that occur once', () => {
    const words = pairs(all.word)
    expect(words).toContainEqual(['Bei „Licht“', '3'])
    expect(words).toContainEqual(['Bei „Wenn“', '0'])
    expect(words).toContainEqual(['Bei „Abend“', '1'])
    // "der" is sung twice; "Fenster" crosses a barline.
    expect(words.map(([t]) => t)).not.toContain('Bei „der“')
    expect(words.map(([t]) => t)).not.toContain('Bei „Fenster“')
    for (const q of all.word) {
      const word = q.text.slice(5, -1)
      expect(map.words.find((w) => w.text === word)?.bars).toEqual([pairs([q])[0][1]])
    }
  })

  it('keeps word anchors when several staves sing the same words together', () => {
    // A second voice singing the same text in the same bars, as in a choral score.
    const twoStaves: ScoreMap = { ...map, words: [...map.words, ...map.words.map((w) => ({ ...w }))] }
    expect(pairs(buildPlaceQuestions(twoStaves).word)).toEqual(pairs(all.word))
    // A word sung in two different bars, by any voice, is still ambiguous.
    const licht = map.words.find((w) => w.text === 'Licht')!
    const moved: ScoreMap = { ...map, words: [...map.words, { ...licht, bars: ['5'] }] }
    expect(pairs(buildPlaceQuestions(moved).word).map(([t]) => t)).not.toContain('Bei „Licht“')
  })

  it('says Ziffer for numbered marks and never counts into an Auftakt', () => {
    expect(markName('12')).toBe('Ziffer 12')
    expect(markName('A')).toBe('Buchstabe A')
    const small: ScoreMap = {
      ...map,
      rehearsalMarks: [{ id: 'r', label: '12', bar: '1', box: [0, 0, 1, 1] }],
      words: [],
    }
    const texts = buildPlaceQuestions(small).rehearsal.map((q) => q.text)
    expect(texts[0]).toBe('Ziffer 12')
    expect(texts).not.toContain('Einen Takt vor Ziffer 12')
  })

  it('has no Auftakt question when the first bar is complete', () => {
    const full: ScoreMap = { ...map, bars: map.bars.slice(1) }
    const qs = buildPlaceQuestions(full)
    expect(qs.auftakt).toEqual([])
    expect(qs.bar[0].text).toBe('Takt 1')
  })
})

describe('pickPlaceQuestions', () => {
  it('mixes every kind of anchor without repeating an instruction', () => {
    for (let seed = 1; seed < 20; seed++) {
      const picked = pickPlaceQuestions(map, 8, seeded(seed))
      expect(picked).toHaveLength(8)
      expect(new Set(picked.map((q) => q.kind))).toEqual(new Set(ANCHOR_KINDS))
      expect(new Set(picked.map((q) => q.text)).size).toBe(8)
    }
  })

  it('stops when the excerpt runs out of instructions', () => {
    const tiny: ScoreMap = { ...map, bars: map.bars.slice(0, 2), rehearsalMarks: [], words: [] }
    expect(pickPlaceQuestions(tiny, 8, seeded()).map((q) => q.text).sort()).toEqual(['Takt 1', 'Vom Auftakt'])
  })
})

describe('loadExcerpt', () => {
  it('fetches the SVG and map from the content folder under the base URL', async () => {
    const urls: string[] = []
    const fetchFn = async (url: string) => {
      urls.push(url)
      return new Response(url.endsWith('.svg') ? svg : JSON.stringify(map))
    }
    const loaded = await loadExcerpt(score, '/probe/', fetchFn)
    expect(urls.sort()).toEqual(['/probe/content/scores/abendlied/excerpt.svg', '/probe/content/scores/abendlied/map.json'])
    expect(loaded.svg).toBe(svg)
    expect(loaded.map).toEqual(map)
  })

  it('rejects a missing file or an excerpt without an engraving', async () => {
    await expect(loadExcerpt(score, '/', async () => new Response('', { status: 404 }))).rejects.toThrow(/404/)
    await expect(loadExcerpt({ ...score, svg: undefined }, '/')).rejects.toThrow(/no engraving/)
  })
})

describe('speakInstruction', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class extends EventTarget {
        lang = ''
        constructor(public text: string) {
          super()
        }
      },
    )
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('speaks German and resolves true when the speech ends', async () => {
    const spoken: SpeechSynthesisUtterance[] = []
    const synth: SpeechLike = { cancel: vi.fn(), speak: (u) => spoken.push(u) }
    let done = false
    const p = speakInstruction('Takt 5', synth).then((heard) => (done = heard))
    expect(spoken).toHaveLength(1)
    expect(spoken[0].text).toBe('Takt 5')
    expect(spoken[0].lang).toBe('de-DE')
    await Promise.resolve()
    expect(done).toBe(false)
    spoken[0].dispatchEvent(new Event('end'))
    await p
    expect(done).toBe(true)
  })

  it('resolves false at once without speech synthesis, and after a timeout if the end never comes', async () => {
    await expect(speakInstruction('Takt 5', undefined)).resolves.toBe(false)
    vi.useFakeTimers()
    const p = speakInstruction('Takt 5', { cancel: () => {}, speak: () => {} }, 1000)
    vi.advanceTimersByTime(1000)
    await expect(p).resolves.toBe(false)
  })

  it('resolves false when the speech fails', async () => {
    const synth: SpeechLike = { cancel: () => {}, speak: (u) => u.dispatchEvent(new Event('error')) }
    await expect(speakInstruction('Takt 5', synth)).resolves.toBe(false)
  })
})

describe('renderFindThePlaceDrill', () => {
  let container: HTMLElement
  let time: number
  let attempts: NewAttempt[]
  let ends: (() => void)[]
  let played: string[]
  const questions: PlaceQuestion[] = [
    { kind: 'rehearsal', text: 'Zwei Takte nach Buchstabe A', barId: bar('7').id },
    { kind: 'word', text: 'Bei „Licht“', barId: bar('3').id },
  ]

  beforeEach(() => {
    document.body.replaceChildren()
    container = document.createElement('div')
    document.body.append(container)
    time = 1000
    attempts = []
    ends = []
    played = []
  })

  const render = (extra: Partial<Parameters<typeof renderFindThePlaceDrill>[1]> = {}) =>
    renderFindThePlaceDrill(container, {
      score,
      excerpt: { svg, map },
      questions,
      playInstruction: (q) => {
        played.push(q.text)
        return new Promise<void>((resolve) => ends.push(resolve))
      },
      repo: { addAttempt: async (a) => (attempts.push(a), { ...a, id: 'x', updatedAt: 0 }) },
      now: () => time,
      clock: () => 42,
      ...extra,
    })
  const flush = () => new Promise((r) => setTimeout(r, 0))
  const image = () => container.querySelector<SVGSVGElement>('.place-drill-score svg')
  /** Lays the score out 550 px wide at (10, 20) and taps the point (x, y) in viewBox units. */
  const tap = (x: number, y: number) => {
    const svgEl = image()!
    const [, , w, h] = map.viewBox
    svgEl.getBoundingClientRect = () => ({ left: 10, top: 20, width: 550, height: (550 * h) / w }) as DOMRect
    svgEl.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10 + (x * 550) / w, clientY: 20 + (y * 550) / w }))
  }

  it('plays the instruction first and shows the excerpt only when it has finished', async () => {
    render()
    await flush()
    expect(played).toEqual(['Zwei Takte nach Buchstabe A'])
    expect(image()).toBeNull()
    expect(container.querySelector('.place-drill-timer')?.textContent).toBe('Listen…')
    ends[0]()
    await flush()
    expect(image()).not.toBeNull()
    expect(container.querySelector('.place-drill-timer')?.textContent).toBe('0.0 s')
  })

  it('gives the excerpt an accessible name', async () => {
    render()
    await flush()
    ends[0]()
    await flush()
    expect(image()?.getAttribute('role')).toBe('img')
    expect(image()?.getAttribute('aria-label')).toBe('Score: Abendlied, bars 0–8')
  })

  it('counts a tap anywhere in the right bar, timed from when the excerpt appears', async () => {
    const answers: PlaceAnswer[] = []
    render({ onAnswer: (a) => answers.push(a) })
    await flush()
    time = 4000 // the instruction takes 3 s
    ends[0]()
    await flush()
    time = 5500
    const b7 = bar('7').box
    // Bottom left corner of bar 7, in the lyrics, well away from the notes.
    tap(b7[0] + 3, b7[1] + b7[3] - 3)
    expect(answers).toEqual([{ question: questions[0], tappedBarId: bar('7').id, correct: true, responseMs: 1500 }])
    expect(attempts).toEqual([
      {
        itemId: `score.abendlied#${bar('7').id}`,
        exerciseType: `${FIND_THE_PLACE_EXERCISE}:rehearsal`,
        correct: true,
        answer: '7',
        responseMs: 1500,
        at: 42,
      },
    ])
    // Straight on to the next instruction, which plays before its excerpt shows.
    await flush()
    expect(played).toEqual(['Zwei Takte nach Buchstabe A', 'Bei „Licht“'])
    expect(image()).toBeNull()
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Correct: Zwei Takte nach Buchstabe A')
  })

  it('marks a tap in another bar wrong, shows the instruction and the right bar until Continue', async () => {
    render()
    await flush()
    ends[0]()
    await flush()
    time = 3000
    tap(...centre(bar('6')))
    // The attempt records the bar asked for as well as the bar tapped.
    expect(attempts[0]).toMatchObject({
      itemId: `score.abendlied#${bar('7').id}`,
      exerciseType: 'find-the-place:rehearsal',
      correct: false,
      answer: '6',
      responseMs: 2000,
    })
    expect(container.querySelector('.place-drill-said')?.textContent).toContain('Zwei Takte nach Buchstabe A')
    expect(container.querySelector<HTMLElement>('.place-drill-answer')?.style.left).toBe(`${(bar('7').box[0] / map.viewBox[2]) * 100}%`)
    expect(container.querySelector('.place-drill-tapped')).not.toBeNull()
    // Further taps don't answer again.
    tap(...centre(bar('7')))
    expect(attempts).toHaveLength(1)
    const cont = container.querySelector<HTMLButtonElement>('.place-drill-continue')!
    expect(document.activeElement).toBe(cont)
    cont.click()
    await flush()
    expect(played).toEqual(['Zwei Takte nach Buchstabe A', 'Bei „Licht“'])
  })

  it('can be answered from the keyboard with one target per bar', async () => {
    const answers: PlaceAnswer[] = []
    render({ onAnswer: (a) => answers.push(a) })
    await flush()
    ends[0]()
    await flush()
    const targets = [...container.querySelectorAll<HTMLButtonElement>('.place-drill-bar')]
    expect(targets).toHaveLength(map.bars.length)
    expect(targets[0].getAttribute('aria-label')).toBe(`Bar position 1 of ${map.bars.length}`)
    expect(document.activeElement).toBe(targets[0])
    targets[map.bars.indexOf(bar('7'))].focus()
    targets[map.bars.indexOf(bar('7'))].click()
    expect(answers[0]).toMatchObject({ correct: true, tappedBarId: bar('7').id })
    // While the next instruction plays, focus stays in the drill, on the timer.
    await flush()
    expect(image()).toBeNull()
    expect(document.activeElement).toBe(container.querySelector('.place-drill-timer'))
  })

  it('keeps focus on the timer after Continue while the next instruction plays', async () => {
    render()
    await flush()
    ends[0]()
    await flush()
    tap(...centre(bar('6')))
    const cont = container.querySelector<HTMLButtonElement>('.place-drill-continue')!
    expect(document.activeElement).toBe(cont)
    cont.click()
    await flush()
    expect(image()).toBeNull()
    expect(document.activeElement).toBe(container.querySelector('.place-drill-timer'))
  })

  it('replays the instruction on "Listen again" while the timer keeps running', async () => {
    render()
    await flush()
    const listen = container.querySelector<HTMLButtonElement>('.place-drill-listen')!
    expect(listen.hidden).toBe(true)
    ends[0]()
    await flush()
    expect(listen.hidden).toBe(false)
    time = 2500
    listen.click()
    await flush()
    expect(played).toHaveLength(2)
    expect(image()).not.toBeNull()
    time = 3000
    ends[1]()
    await flush()
    tap(...centre(bar('7')))
    expect(attempts[0].responseMs).toBe(2000)
  })

  it('does not write the instruction out when a replay is cut off by another replay', async () => {
    const results: ((heard: boolean) => void)[] = []
    render({ playInstruction: () => new Promise<boolean>((resolve) => results.push(resolve)) })
    await flush()
    results[0](true)
    await flush()
    const listen = container.querySelector<HTMLButtonElement>('.place-drill-listen')!
    listen.click()
    listen.click()
    await flush()
    expect(results).toHaveLength(3)
    // Cancelling the first replay makes it report failure; the second one finishes.
    results[1](false)
    results[2](true)
    await flush()
    expect(container.querySelector('.place-drill-said')).toBeNull()
  })

  it('stops the instruction when the drill is destroyed', async () => {
    const stopInstruction = vi.fn()
    const drill = render({ stopInstruction })
    await flush()
    drill.destroy()
    expect(stopInstruction).toHaveBeenCalledOnce()
  })

  it('cancels speech synthesis on destroy by default', async () => {
    const cancel = vi.fn()
    vi.stubGlobal('speechSynthesis', { cancel, speak: () => {} })
    try {
      const drill = render()
      await flush()
      drill.destroy()
      expect(cancel).toHaveBeenCalledOnce()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('shows the excerpt even if the instruction fails to play', async () => {
    render({ playInstruction: () => Promise.reject(new Error('no audio')) })
    await flush()
    expect(image()).not.toBeNull()
  })

  it('shows the instruction in writing when it could not be heard', async () => {
    for (const playInstruction of [() => Promise.reject(new Error('no audio')), () => Promise.resolve(false)]) {
      document.body.replaceChildren(container)
      container.replaceChildren()
      render({ playInstruction })
      await flush()
      const said = container.querySelector('.place-drill-said')
      expect(said?.textContent).toBe('The conductor said: Zwei Takte nach Buchstabe A.')
      expect(said?.querySelector('strong')?.lang).toBe('de')
      // Shown before the excerpt and the timer start.
      expect(said?.nextElementSibling).toBe(container.querySelector('.place-drill-score'))
    }
  })

  it('does not write the instruction out when it was heard', async () => {
    render({ playInstruction: () => Promise.resolve(true) })
    await flush()
    expect(image()).not.toBeNull()
    expect(container.querySelector('.place-drill-said')).toBeNull()
  })

  it('ends with a summary and keeps going if an attempt cannot be stored', async () => {
    let result: readonly PlaceAnswer[] = []
    render({
      playInstruction: () => undefined,
      repo: { addAttempt: () => Promise.reject(new Error('quota')) },
      onComplete: (a) => (result = a),
    })
    await flush()
    time = 2000
    tap(...centre(bar('7')))
    await flush()
    time = 4000
    tap(...centre(bar('1')))
    await flush()
    expect(result).toEqual([])
    container.querySelector<HTMLButtonElement>('.place-drill-continue')!.click()
    expect(result.map((a) => a.correct)).toEqual([true, false])
    expect(container.querySelector('.place-drill-done')?.textContent).toBe('Drill complete: 1 of 2 correct, average 1.5 s.')
  })

  it('picks a mixed set of instructions by default', () => {
    const drill = render({ questions: undefined, random: seeded(3), playInstruction: () => undefined })
    expect(drill.questions).toHaveLength(8)
    drill.destroy()
  })
})
