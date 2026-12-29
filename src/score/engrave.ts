import { Window, type Element as SvgNode } from 'happy-dom'
import type { VerovioToolkit } from 'verovio/esm'
import { ScoreMap, type Bar, type Box, type Marking, type MarkingType, type RehearsalMark } from './map.ts'

/**
 * Engraving pipeline: MEI excerpt → SVG + bar/beat map, run at build time with Verovio
 * (see README, "Score excerpts"). Nothing here runs on the device.
 */

/**
 * Verovio layout options. Changing any of these changes every excerpt's output, so
 * re-run `npm run engrave` and commit the result. `xmlIdSeed` makes the ids Verovio
 * generates (and so the SVG) the same on every run.
 */
export const ENGRAVE_OPTIONS = {
  // Sized for a phone held upright: about three bars of a vocal line per system.
  pageWidth: 1100,
  pageHeight: 60000,
  pageMarginTop: 50,
  pageMarginBottom: 50,
  pageMarginLeft: 50,
  pageMarginRight: 50,
  scale: 100,
  lyricSize: 4,
  adjustPageHeight: true,
  breaks: 'auto',
  header: 'none',
  footer: 'none',
  svgViewBox: true,
  svgRemoveXlink: true,
  xmlIdSeed: 1,
} as const

const MARKING_TYPES: readonly MarkingType[] = ['tempo', 'dir', 'dynam', 'fermata', 'hairpin', 'breath']

export interface Engraving {
  svg: string
  map: ScoreMap
}

interface TimemapEntry {
  qstamp: number
  measureOn?: string
  on?: string[]
}

type Rect = { x0: number; y0: number; x1: number; y1: number }

const union = (rects: Rect[]): Rect | undefined =>
  rects.length
    ? {
        x0: Math.min(...rects.map((r) => r.x0)),
        y0: Math.min(...rects.map((r) => r.y0)),
        x1: Math.max(...rects.map((r) => r.x1)),
        y1: Math.max(...rects.map((r) => r.y1)),
      }
    : undefined

const round = (n: number) => Math.round(n * 10) / 10

/** Reads the single meter of an excerpt; meter changes are not supported yet. */
export function readMeter(mei: string): { count: number; unit: number } {
  const counts = new Set([...mei.matchAll(/\b(?:meter\.)?count="(\d+)"/g)].map((m) => Number(m[1])))
  const units = new Set([...mei.matchAll(/\b(?:meter\.)?unit="(\d+)"/g)].map((m) => Number(m[1])))
  if (counts.size !== 1 || units.size !== 1) {
    throw new Error('Excerpt must have exactly one meter (meter.count / meter.unit); meter changes are not supported')
  }
  return { count: [...counts][0], unit: [...units][0] }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

/** The text content of the MEI element with this xml:id, whitespace collapsed ('' if it has none). */
export function meiText(mei: string, id: string): string {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`<([\\w:]+)\\b[^>]*\\bxml:id="${escaped}"[^>]*?(?:/>|>([\\s\\S]*?)</\\1>)`).exec(mei)
  return (match?.[2] ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITIES[e])
    .replace(/\s+/g, ' ')
    .trim()
}

const attr = (attrs: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1]

/** A sung word read from the MEI, before engraving gives its notes' boxes. */
export interface SungWord {
  text: string
  bars: string[]
  /** Its syllables, as positions among all the excerpt's `<syl>` elements in document order. */
  syllables: number[]
  /** Whether punctuation that ends a phrase follows it. */
  phraseEnd: boolean
}

/**
 * The excerpt's sung words, for anchors such as "bei „Licht“". Syllables are joined by their
 * `wordpos` (`i`nitial, `m`edial, `t`erminal; none for a one-syllable word), separately for each
 * staff and verse, and surrounding punctuation is dropped. Each word lists the bars it is sung in.
 */
export function readWords(mei: string): SungWord[] {
  const streams = new Map<string, { text: string; bars: string[]; syllables: number[]; open: boolean }[]>()
  let syllable = 0
  for (const [, measureAttrs, measure] of mei.matchAll(/<measure\b([^>]*)>([\s\S]*?)<\/measure>/g)) {
    const bar = attr(measureAttrs, 'n') ?? ''
    for (const [, staffAttrs, staff] of measure.matchAll(/<staff\b([^>]*)>([\s\S]*?)<\/staff>/g)) {
      for (const [, verseAttrs, verse] of staff.matchAll(/<verse\b([^>]*)>([\s\S]*?)<\/verse>/g)) {
        const key = `${attr(staffAttrs, 'n') ?? ''}/${attr(verseAttrs, 'n') ?? '1'}`
        const words = streams.get(key) ?? []
        streams.set(key, words)
        for (const [, sylAttrs, syl] of verse.matchAll(/<syl\b([^>]*)>([\s\S]*?)<\/syl>/g)) {
          const text = syl.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITIES[e]).trim()
          const pos = attr(sylAttrs, 'wordpos')
          const last = words.at(-1)
          const position = syllable++
          if ((pos === 'm' || pos === 't') && last?.open) {
            last.text += text
            if (last.bars.at(-1) !== bar) last.bars.push(bar)
            last.syllables.push(position)
            last.open = pos === 'm'
          } else {
            words.push({ text, bars: [bar], syllables: [position], open: pos === 'i' || pos === 'm' })
          }
        }
      }
    }
  }
  return [...streams.values()]
    .flat()
    .map(({ text, bars, syllables }) => ({
      text: text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''),
      bars,
      syllables,
      phraseEnd: /[,.;:!?][^\p{L}\p{N}]*$/u.test(text),
    }))
    .filter((w) => w.text)
}

/** Engraves one MEI excerpt into a self-contained SVG and its bar/beat map. */
export function engrave(toolkit: VerovioToolkit, mei: string): Engraving {
  const meter = readMeter(mei)
  toolkit.resetOptions()
  toolkit.setOptions({ ...ENGRAVE_OPTIONS, svgBoundingBoxes: true })
  if (!toolkit.loadData(mei)) throw new Error(`Verovio could not load the excerpt:\n${toolkit.getLog()}`)
  if (toolkit.getPageCount() !== 1) throw new Error('Excerpt must engrave to a single page')

  // Measure from a render with bounding boxes, ship a render without them (same ids).
  const measured = toolkit.renderToSVG(1)
  toolkit.setOptions({ svgBoundingBoxes: false })
  const svg = toolkit.renderToSVG(1)
  const timemap = toolkit.renderToTimemap({ includeMeasures: true }) as TimemapEntry[]

  const window = new Window()
  try {
    const doc = new window.DOMParser().parseFromString(measured, 'image/svg+xml')
    const root = doc.documentElement
    const inner = root.querySelector('svg.definition-scale')
    const margin = root.querySelector('g.page-margin')
    const outerBox = (root.getAttribute('viewBox') ?? '').split(/\s+/).map(Number)
    const innerBox = (inner?.getAttribute('viewBox') ?? '').split(/\s+/).map(Number)
    const translate = /translate\(\s*([-\d.]+)[,\s]+([-\d.]+)\s*\)/.exec(margin?.getAttribute('transform') ?? '')
    if (outerBox.length !== 4 || innerBox.length !== 4 || !translate) throw new Error('Unexpected SVG structure from Verovio')
    const scale = outerBox[2] / innerBox[2]
    const [tx, ty] = [Number(translate[1]), Number(translate[2])]

    // Bounding boxes Verovio wrote for an element and everything inside it, in page-margin units.
    const rectsIn = (el: SvgNode | null | undefined, direct = false): Rect[] => {
      if (!el) return []
      const selector = direct ? ':scope > g.bounding-box > rect' : 'g.bounding-box > rect'
      return [...el.querySelectorAll(selector)].map((r) => {
        const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((a) => Number(r.getAttribute(a)))
        return { x0: x, y0: y, x1: x + w, y1: y + h }
      })
    }
    const toBox = (r: Rect): Box => [
      round((r.x0 + tx) * scale),
      round((r.y0 + ty) * scale),
      round((r.x1 - r.x0) * scale),
      round((r.y1 - r.y0) * scale),
    ]
    const byId = (id: string) => doc.getElementById(id)
    const declared = (id: string) => mei.includes(`xml:id="${id}"`)
    const requireId = (id: string, what: string) => {
      if (!declared(id)) throw new Error(`Every ${what} needs an xml:id in the MEI so its map id stays stable (found a generated id "${id}")`)
    }
    const barNumber = (id: string) => {
      const n = toolkit.getElementAttr(id).n
      if (typeof n !== 'string' || !n) throw new Error(`Measure ${id} has no n (bar number)`)
      return n
    }

    // Timeline: where each measure starts (in quarter notes) and the onsets inside it.
    const starts: { id: string; q: number }[] = []
    const onsets = new Map<string, { q: number; ids: string[] }[]>()
    let current: string | undefined
    let end = 0
    for (const e of timemap) {
      if (e.measureOn) {
        current = e.measureOn
        starts.push({ id: current, q: e.qstamp })
      }
      end = Math.max(end, e.qstamp)
      if (current && e.on?.length) onsets.set(current, [...(onsets.get(current) ?? []), { q: e.qstamp, ids: e.on }])
    }

    // Systems tile the page vertically: each one's band runs to halfway between its content
    // (lyrics included) and the next system's. Horizontally, the first and last bar of each
    // system reach the page edges, so every tap on the page lands in a bar.
    const systems = [...root.querySelectorAll('g.system:not(.bounding-box)')]
    const extents = systems.map((system) => {
      const lyrics = [...system.querySelectorAll('g.syl:not(.bounding-box) > text')].map((t) => {
        const y = Number(t.getAttribute('y'))
        const size = Math.max(...[...t.querySelectorAll('tspan[font-size]')].map((s) => parseFloat(s.getAttribute('font-size') ?? '0')))
        return { x0: 0, x1: 0, y0: y - 0.8 * size, y1: y + 0.3 * size }
      })
      const r = union([...rectsIn(system), ...lyrics])
      if (!r) throw new Error('Empty system in engraving')
      return r
    })
    const pageTop = innerBox[1] - ty
    const pageBottom = innerBox[1] + innerBox[3] - ty
    const pageLeft = innerBox[0] - tx
    const pageRight = innerBox[0] + innerBox[2] - tx
    const bands = extents.map((r, i) => ({
      y0: i === 0 ? pageTop : (extents[i - 1].y1 + r.y0) / 2,
      y1: i === extents.length - 1 ? pageBottom : (r.y1 + extents[i + 1].y0) / 2,
    }))

    const beatLength = 4 / meter.unit
    let index = 0
    const bars: Bar[] = systems.flatMap((system, s) =>
      [...system.querySelectorAll('g.measure:not(.bounding-box)')].map((measure, m, measures) => {
        const id = measure.getAttribute('id') ?? ''
        requireId(id, 'measure')
        const staves = [...measure.querySelectorAll(':scope > g.staff:not(.bounding-box)')].flatMap((st) => rectsIn(st, true))
        const staff = union(staves)
        if (!staff) throw new Error(`Measure ${id} has no staff`)
        // Barline to barline (the first bar of a system includes the clef and key), across the system's band;
        // the first and last bar of a system extend to the page edges (margins and the staff label).
        const bar: Rect = {
          x0: m === 0 ? pageLeft : staff.x0,
          x1: m === measures.length - 1 ? pageRight : staff.x1,
          ...bands[s],
        }

        const timing = starts.findIndex((st) => st.id === id)
        if (timing < 0) throw new Error(`Measure ${id} is missing from Verovio's timemap`)
        const start = starts[timing].q
        const stop = starts[timing + 1]?.q ?? end
        const count = Math.max(1, Math.round((stop - start) / beatLength))
        // An incomplete first bar is an Auftakt: its beats are the last beats of the meter.
        const first = index++ === 0 && count < meter.count ? meter.count - count + 1 : 1

        // Horizontal position of each onset (the left edge of the notes, rests or chords starting there);
        // a beat with no onset of its own (inside a long note) is placed proportionally between onsets.
        const anchors = new Map<number, number>()
        for (const o of onsets.get(id) ?? []) {
          const x = union(o.ids.flatMap((n) => rectsIn(byId(n), true)))?.x0
          if (x !== undefined) anchors.set(o.q, Math.min(x, anchors.get(o.q) ?? Infinity))
        }
        // Interpolate between the barlines, not the page edges, so beats inside long notes stay in place.
        if (!anchors.has(start)) anchors.set(start, staff.x0)
        anchors.set(stop, staff.x1)
        const points = [...anchors].sort((a, b) => a[0] - b[0])
        const xAt = (q: number) => {
          const exact = anchors.get(q)
          if (exact !== undefined) return exact
          const after = points.findIndex(([pq]) => pq > q)
          const [q0, x0] = points[after - 1]
          const [q1, x1] = points[after]
          return x0 + ((q - q0) / (q1 - q0)) * (x1 - x0)
        }
        // Beats tile the bar: each runs from its onset to the next beat's (the first from the bar's left edge).
        const edges = Array.from({ length: count + 1 }, (_, i) =>
          i === 0 ? bar.x0 : i === count ? bar.x1 : xAt(start + i * beatLength),
        )
        const beats = Array.from({ length: count }, (_, i) => ({
          beat: first + i,
          box: toBox({ ...bar, x0: edges[i], x1: edges[i + 1] }),
        }))
        return { id, n: barNumber(id), box: toBox(bar), staff: toBox(staff), beats }
      }),
    )

    const barOf = (el: SvgNode) => {
      const measure = el.closest('g.measure:not(.bounding-box)')
      if (!measure) throw new Error(`${el.getAttribute('id')} is not inside a measure`)
      return barNumber(measure.getAttribute('id') ?? '')
    }
    const textOf = (el: SvgNode) => meiText(mei, el.getAttribute('id') ?? '')
    const boxOf = (el: SvgNode) => {
      const r = union(rectsIn(el))
      if (!r) throw new Error(`${el.getAttribute('id')} was not engraved`)
      return toBox(r)
    }

    const rehearsalMarks: RehearsalMark[] = [...root.querySelectorAll('g.reh:not(.bounding-box)')].map((el) => {
      const id = el.getAttribute('id') ?? ''
      requireId(id, 'rehearsal mark')
      return { id, label: textOf(el), bar: barOf(el), box: boxOf(el) }
    })

    const markings: Marking[] = [...root.querySelectorAll(MARKING_TYPES.map((t) => `g.${t}:not(.bounding-box)`).join(', '))].map((el) => {
      const id = el.getAttribute('id') ?? ''
      requireId(id, 'marking')
      const type = MARKING_TYPES.find((t) => el.classList.contains(t)) as MarkingType
      const text = textOf(el)
      return { id, type, ...(text ? { text } : {}), bar: barOf(el), box: boxOf(el) }
    })

    // Verovio keeps the MEI's order, so the nth syllable drawn is the nth `<syl>` read.
    const syllables = [...root.querySelectorAll('g.syl:not(.bounding-box)')]
    const sung = readWords(mei)
    const read = sung.flatMap((w) => w.syllables)
    if (read.some((i) => !syllables[i])) throw new Error('The engraving has fewer syllables than the MEI')
    const words = sung.map(({ text, bars, syllables: positions, phraseEnd }) => ({
      text,
      bars,
      notes: positions.map((i) => {
        const note = syllables[i].closest('g.note:not(.bounding-box), g.chord:not(.bounding-box)')
        // The note's own box is its head, without the stem or the syllable under it.
        const box = union(rectsIn(note, true))
        if (!note || !box) throw new Error(`“${text}” is not sung on a note`)
        return { bar: barOf(note), box: toBox(box) }
      }),
      ...(phraseEnd ? { phraseEnd } : {}),
    }))

    const map = ScoreMap.parse({ viewBox: outerBox, bars, rehearsalMarks, markings, words })
    return { svg, map }
  } finally {
    void window.happyDOM.close()
  }
}
