import { beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { VerovioToolkit } from 'verovio/esm'
import { loadContentFile } from '../content/validate'
import { engrave, meiText, readMeter, readWords } from './engrave'
import { excerptDirs, formatMap, MAP_FILE, SOURCE_FILE, SVG_FILE } from './files'
import { ScoreMap, type Bar, type Box } from './map'
import { createToolkit } from './toolkit'

const contentRoot = fileURLToPath(new URL('../../content/', import.meta.url))
let toolkit: VerovioToolkit
beforeAll(async () => {
  toolkit = await createToolkit()
}, 30_000)

const right = (b: Box) => b[0] + b[2]
const bottom = (b: Box) => b[1] + b[3]

/** A minimal one-staff MEI excerpt; `measures` is the inside of <section>. */
const mei = (measures: string, meter = 'meter.count="3" meter.unit="4"') => `<?xml version="1.0" encoding="UTF-8"?>
<mei xmlns="http://www.music-encoding.org/ns/mei" meiversion="5.0"><music><body><mdiv><score>
<scoreDef ${meter}><staffGrp><staffDef n="1" lines="5" clef.shape="G" clef.line="2"/></staffGrp></scoreDef>
<section>${measures}</section></score></mdiv></body></music></mei>`
/** `dur` is an MEI duration, with a trailing `.` for a dotted note (`2.` is a dotted half). */
const note = (id: string, dur: string, pname = 'g') =>
  `<note xml:id="${id}" pname="${pname}" oct="4" dur="${dur.replace('.', '')}"${dur.endsWith('.') ? ' dots="1"' : ''}/>`
const measure = (id: string, n: string, notes: string, extra = '') =>
  `<measure xml:id="${id}" n="${n}"><staff n="1"><layer n="1">${notes}</layer></staff>${extra}</measure>`

describe('checked-in excerpts', () => {
  const dirs = excerptDirs(contentRoot)
  const bundle = loadContentFile(join(contentRoot, 'bundle.json'))

  it('include at least one excerpt', () => {
    expect(dirs).toContain('scores/abendlied')
  })

  it.each(dirs)('%s: SVG and map match a fresh engraving (run `npm run engrave` if not)', (dir) => {
    const { svg, map } = engrave(toolkit, readFileSync(join(contentRoot, dir, SOURCE_FILE), 'utf8'))
    expect(readFileSync(join(contentRoot, dir, SVG_FILE), 'utf8')).toBe(svg)
    expect(readFileSync(join(contentRoot, dir, MAP_FILE), 'utf8')).toBe(formatMap(map))
  })

  it.each(dirs)('%s: has a content record with its source and rights', (dir) => {
    const record = bundle.scores.find((s) => s.svg === `${dir}/${SVG_FILE}`)
    expect(record).toBeDefined()
    expect(record?.map).toBe(`${dir}/${MAP_FILE}`)
    expect(record?.source.trim()).not.toBe('')
    expect(record?.rights.trim()).not.toBe('')
  })
})

describe('engrave (Abendlied)', () => {
  let svg: string
  let map: ScoreMap
  let bars: Map<string, Bar>
  beforeAll(() => {
    ;({ svg, map } = engrave(toolkit, readFileSync(join(contentRoot, 'scores/abendlied', SOURCE_FILE), 'utf8')))
    bars = new Map(map.bars.map((b) => [b.n, b]))
  })

  it('produces a map that matches the schema and a scalable SVG without measuring boxes', () => {
    expect(ScoreMap.safeParse(map).success).toBe(true)
    expect(svg).toMatch(/^<svg viewBox="0 0 \d+ \d+"/)
    expect(svg).not.toContain('bounding-box')
    expect(svg).not.toMatch(/<svg[^>]*\swidth=/)
  })

  it('maps every bar, in order, with ids that exist in the SVG', () => {
    expect(map.bars.map((b) => b.n)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8'])
    for (const b of map.bars) expect(svg).toContain(`id="${b.id}"`)
  })

  it('numbers the Auftakt beat as the last beat of the bar', () => {
    expect(bars.get('0')?.beats.map((b) => b.beat)).toEqual([4])
  })

  it('gives every full bar four beats, including beats inside long notes', () => {
    for (const n of ['1', '2', '3', '4', '5', '6', '7', '8']) {
      expect(bars.get(n)?.beats.map((b) => b.beat)).toEqual([1, 2, 3, 4])
    }
  })

  it('tiles each bar with its beats, left to right', () => {
    for (const bar of map.bars) {
      expect(bar.beats[0].box[0]).toBeCloseTo(bar.box[0], 0)
      expect(right(bar.beats.at(-1)!.box)).toBeCloseTo(right(bar.box), 0)
      bar.beats.forEach((beat, i) => {
        expect(beat.box[2]).toBeGreaterThan(0)
        expect(beat.box[1]).toBe(bar.box[1])
        expect(beat.box[3]).toBe(bar.box[3])
        if (i > 0) expect(beat.box[0]).toBeCloseTo(right(bar.beats[i - 1].box), 0)
      })
    }
  })

  it('keeps bars inside the page and apart from each other', () => {
    const [, , width, height] = map.viewBox
    for (const bar of map.bars) {
      expect(bar.box[0]).toBeGreaterThanOrEqual(0)
      expect(bar.box[1]).toBeGreaterThanOrEqual(0)
      expect(right(bar.box)).toBeLessThanOrEqual(width + 0.1)
      expect(bottom(bar.box)).toBeLessThanOrEqual(height + 0.1)
    }
    map.bars.forEach((a, i) =>
      map.bars.slice(i + 1).forEach((b) => {
        const overlapX = Math.min(right(a.box), right(b.box)) - Math.max(a.box[0], b.box[0])
        const overlapY = Math.min(bottom(a.box), bottom(b.box)) - Math.max(a.box[1], b.box[1])
        // Neighbours share a barline at most.
        expect(Math.min(overlapX, overlapY)).toBeLessThan(3)
      }),
    )
  })

  it('covers the whole page with bars, margins and staff label included', () => {
    const [, , width, height] = map.viewBox
    const systems = new Map<number, Bar[]>()
    for (const bar of map.bars) systems.set(bar.box[1], [...(systems.get(bar.box[1]) ?? []), bar])
    expect(systems.size).toBeGreaterThan(1)
    for (const row of systems.values()) {
      expect(row[0].box[0]).toBeCloseTo(0, 0)
      expect(right(row.at(-1)!.box)).toBeCloseTo(width, 0)
      // No gap between neighbours (they may share a barline).
      row.slice(1).forEach((bar, i) => {
        expect(bar.box[0]).toBeLessThanOrEqual(right(row[i].box) + 0.1)
        expect(right(row[i].box) - bar.box[0]).toBeLessThan(3)
      })
    }
    const rows = [...systems.values()].map((row) => row[0].box)
    expect(rows[0][1]).toBeCloseTo(0, 0)
    expect(bottom(rows.at(-1)!)).toBeCloseTo(height, 0)
    rows.slice(1).forEach((box, i) => expect(box[1]).toBeCloseTo(bottom(rows[i]), 0))
  })

  it('places a beat box over the note that starts the beat', () => {
    // Bar 1 is four quarter notes: each note's head lies inside its beat.
    const heads = [...svg.matchAll(/<g id="n1-(\d)" class="note">[\s\S]*?translate\(([\d.]+), /g)]
    expect(heads).toHaveLength(4)
    const [, , w] = map.viewBox
    const inner = Number(/class="definition-scale"[^>]*viewBox="0 0 (\d+)/.exec(svg)![1])
    const margin = Number(/class="page-margin" transform="translate\(([\d.]+)/.exec(svg)![1])
    heads.forEach(([, i, x]) => {
      const head = ((Number(x) + margin) * w) / inner + 1
      const beat = bars.get('1')!.beats[Number(i) - 1].box
      expect(head).toBeGreaterThanOrEqual(beat[0])
      expect(head).toBeLessThan(right(beat))
    })
  })

  it('lists rehearsal marks with their label and bar', () => {
    expect(map.rehearsalMarks.map(({ id, label, bar }) => ({ id, label, bar }))).toEqual([
      { id: 'reh-a', label: 'A', bar: '5' },
    ])
    // Printed at the start of its bar (it may overhang the barline).
    const box = map.rehearsalMarks[0].box
    const bar = bars.get('5')!.box
    expect(box[0] + box[2] / 2).toBeGreaterThan(bar[0])
    expect(box[0] + box[2] / 2).toBeLessThan(bar[0] + bar[2] / 2)
    expect(box[1]).toBeGreaterThanOrEqual(bar[1])
  })

  it('lists markings with their type, text and bar, each inside its bar', () => {
    expect(map.markings.map(({ id, type, text, bar }) => ({ id, type, text, bar }))).toEqual([
      { id: 'tempo-ruhig', type: 'tempo', text: 'Ruhig', bar: '0' },
      { id: 'dynam-p', type: 'dynam', text: 'p', bar: '1' },
      { id: 'dir-cresc', type: 'dir', text: 'cresc.', bar: '3' },
      { id: 'dynam-mf', type: 'dynam', text: 'mf', bar: '5' },
      { id: 'dir-zurueckhaltend', type: 'dir', text: 'zurückhaltend', bar: '7' },
      { id: 'fermata-end', type: 'fermata', text: undefined, bar: '8' },
    ])
    for (const m of map.markings) {
      const bar = bars.get(m.bar)!.box
      expect(m.box[2]).toBeGreaterThan(0)
      expect(m.box[1]).toBeGreaterThanOrEqual(bar[1])
      expect(bottom(m.box)).toBeLessThanOrEqual(bottom(bar))
      expect(svg).toContain(`id="${m.id}"`)
    }
  })

  it('lists the sung words with the bars they are sung in', () => {
    expect(map.words.map((w) => w.text).join(' ')).toBe(
      'Wenn der Abend leise sinkt und das Licht im Fenster blinkt sing ich dir ein kleines Lied bis der Tag nach Hause zieht',
    )
    expect(map.words.find((w) => w.text === 'Wenn')?.bars).toEqual(['0'])
    expect(map.words.find((w) => w.text === 'Licht')?.bars).toEqual(['3'])
    expect(map.words.find((w) => w.text === 'Fenster')?.bars).toEqual(['3', '4'])
  })

  it('gives each syllable the box of the note it is sung on, inside its bar', () => {
    for (const word of map.words) {
      expect(word.notes.map((n) => n.bar).filter((n, i, all) => n !== all[i - 1])).toEqual(word.bars)
      for (const { bar, box } of word.notes) {
        const within = map.bars.find((b) => b.n === bar)!.box
        expect(box[0]).toBeGreaterThanOrEqual(within[0])
        expect(right(box)).toBeLessThanOrEqual(right(within))
        expect(box[1]).toBeGreaterThanOrEqual(within[1])
        expect(bottom(box)).toBeLessThanOrEqual(bottom(within))
      }
    }
    expect(map.words.find((w) => w.text === 'Fenster')?.notes).toHaveLength(2)
    expect(map.words.filter((w) => w.phraseEnd).map((w) => w.text)).toEqual(['sinkt', 'blinkt', 'Lied', 'zieht'])
  })

  it('is deterministic', () => {
    const again = engrave(toolkit, readFileSync(join(contentRoot, 'scores/abendlied', SOURCE_FILE), 'utf8'))
    expect(again.svg).toBe(svg)
    expect(again.map).toEqual(map)
  })
})

describe('engrave (rules)', () => {
  it('numbers an Auftakt of two beats in 3/4 as beats 2 and 3', () => {
    const { map } = engrave(
      toolkit,
      mei(
        `<measure xml:id="a0" n="0" metcon="false"><staff n="1"><layer n="1">${note('x1', '4')}${note('x2', '4')}</layer></staff></measure>` +
          measure('a1', '1', note('x3', '2.')),
      ),
    )
    expect(map.bars.map((b) => [b.n, b.beats.map((x) => x.beat)])).toEqual([
      ['0', [2, 3]],
      ['1', [1, 2, 3]],
    ])
  })

  it('counts beats in the meter unit (6/8 has six eighth-note beats)', () => {
    const { map } = engrave(toolkit, mei(measure('b1', '1', note('y1', '4', 'a') + note('y2', '8') + note('y3', '4.')), 'meter.count="6" meter.unit="8"'))
    expect(map.bars[0].beats.map((b) => b.beat)).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('refuses measures and markings without an xml:id, so map ids stay stable', () => {
    expect(() => engrave(toolkit, mei(`<measure n="1"><staff n="1"><layer n="1">${note('z1', '2.')}</layer></staff></measure>`))).toThrow(
      /measure needs an xml:id/,
    )
    expect(() =>
      engrave(toolkit, mei(measure('c1', '1', note('z2', '2.'), '<dir staff="1" tstamp="1">rit.</dir>'))),
    ).toThrow(/marking needs an xml:id/)
  })

  it('refuses meter changes', () => {
    expect(() => readMeter(mei(measure('d1', '1', note('w1', '2.')) + '<scoreDef meter.count="4" meter.unit="4"/>'))).toThrow(
      /exactly one meter/,
    )
  })

  it('refuses MEI that Verovio cannot load', () => {
    expect(() => engrave(toolkit, 'not music, meter.count="4" meter.unit="4"')).toThrow(/could not load/)
  })
})

describe('meiText', () => {
  it('returns an element’s text without markup, entities decoded', () => {
    const src = '<dir xml:id="d1" staff="1">molto <rend fontstyle="normal">rit. &amp; dim.</rend></dir><fermata xml:id="f1"/>'
    expect(meiText(src, 'd1')).toBe('molto rit. & dim.')
    expect(meiText(src, 'f1')).toBe('')
    expect(meiText(src, 'missing')).toBe('')
  })
})

describe('readWords', () => {
  const syl = (text: string, wordpos?: string) => `<syl${wordpos ? ` wordpos="${wordpos}"` : ''}>${text}</syl>`
  const sung = (id: string, ...verses: string[]) =>
    `<note xml:id="${id}" pname="g" oct="4" dur="4">${verses.map((v, i) => `<verse n="${i + 1}">${v}</verse>`).join('')}</note>`

  it('joins syllables into words across barlines, per verse, without punctuation', () => {
    const src = mei(
      measure('w1', '1', sung('a', syl('Hal', 'i'), syl('„Gu', 'i')) + sung('b', syl('le', 'm'), syl('ten', 't')) + sung('c', syl('lu', 'm'), syl('Tag!“'))) +
        measure('w2', '2', sung('d', syl('ja,', 't'), syl('du')) + sung('e', syl('Amen.'), syl('&amp;'))),
    )
    const words = readWords(src)
    expect(words.map(({ text, bars }) => ({ text, bars }))).toEqual([
      { text: 'Halleluja', bars: ['1', '2'] },
      { text: 'Amen', bars: ['2'] },
      { text: 'Guten', bars: ['1'] },
      { text: 'Tag', bars: ['1'] },
      { text: 'du', bars: ['2'] },
    ])
    // Each word keeps its syllables' places in the MEI, and whether a phrase ends with it.
    expect(words.map((w) => w.syllables)).toEqual([[0, 2, 4, 6], [8], [1, 3], [5], [7]])
    expect(words.filter((w) => w.phraseEnd).map((w) => w.text)).toEqual(['Halleluja', 'Amen', 'Tag'])
  })

  it('returns no words for an excerpt without lyrics', () => {
    expect(readWords(mei(measure('w3', '1', note('v1', '2.'))))).toEqual([])
  })
})
