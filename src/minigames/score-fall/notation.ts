import type { Fragment } from './round'

// The same clef and accidentals as Probe's engraved scores.
const glyphs = {
  clef: 'M441 -245c-23 -4 -48 -6 -76 -6c-59 0 -102 7 -130 20c-88 42 -150 93 -187 154c-26 44 -43 103 -48 176c0 6 -1 13 -1 19c0 54 15 111 45 170c29 57 65 106 110 148s96 85 153 127c-3 16 -8 46 -13 92c-4 43 -5 73 -5 89c0 117 16 172 69 257c34 54 64 82 89 82 c21 0 43 -30 69 -92s39 -115 41 -159v-15c0 -109 -21 -162 -67 -241c-13 -20 -63 -90 -98 -118c-13 -9 -25 -19 -37 -29l31 -181c8 1 18 2 28 2c58 0 102 -12 133 -35c59 -43 92 -104 98 -184c1 -7 1 -15 1 -22c0 -123 -87 -209 -181 -248c8 -57 17 -110 25 -162 c5 -31 6 -58 6 -80c0 -30 -5 -53 -14 -70c-35 -64 -88 -99 -158 -103c-5 0 -11 -1 -16 -1c-37 0 -72 10 -108 27c-50 24 -77 59 -80 105v11c0 29 7 55 20 76c18 28 45 42 79 44h6c49 0 93 -42 97 -87v-9c0 -51 -34 -86 -105 -106c17 -24 51 -36 102 -36c62 0 116 43 140 85 c9 16 13 41 13 74c0 20 -1 42 -5 67c-8 53 -18 106 -26 159zM461 939c-95 0 -135 -175 -135 -286c0 -24 2 -48 5 -71c50 39 92 82 127 128c40 53 60 100 60 140v8c-4 53 -22 81 -55 81h-2zM406 119l54 -326c73 25 110 78 110 161c0 7 0 15 -1 23c-7 95 -57 142 -151 142h-12 zM382 117c-72 -2 -128 -47 -128 -120v-7c2 -46 43 -99 75 -115c-3 -2 -7 -5 -10 -10c-70 33 -116 88 -123 172v11c0 68 44 126 88 159c23 17 49 29 78 36l-29 170c-21 -13 -52 -37 -92 -73c-50 -44 -86 -84 -109 -119c-45 -69 -67 -130 -67 -182v-13c5 -68 35 -127 93 -176 s125 -73 203 -73c25 0 50 3 75 9c-19 111 -36 221 -54 331z',
  sharp: 'M136 186v169h17v-164l44 14v-91l-44 -14v-165l44 12v-91l-44 -13v-155h-17v150l-76 -22v-155h-17v149l-43 -13v90l43 14v167l-43 -14v92l43 13v169h17v-163zM60 73v-167l76 22v168z',
  flat: 'M20 110c32 16 54 27 93 27c26 0 35 -3 54 -13c13 -7 24 -20 27 -38l4 -25c0 -28 -16 -57 -45 -89c-23 -25 -39 -44 -65 -68l-88 -79v644h20v-359zM90 106c-32 0 -48 -10 -70 -29v-194c31 31 54 59 71 84c21 32 32 59 32 84c0 9 1 16 1 20c0 14 -3 21 -11 30l-8 3z',
}

const SVG = 'http://www.w3.org/2000/svg'

/** Where each accidental of a key signature sits, in order: F C G D for sharps, B E A D for flats. */
const SHARPS = [10, 16, 8, 14]
const FLATS = [18, 12, 20, 14]
const SIGNATURES: Record<NonNullable<Fragment['key']>, { glyph: 'sharp' | 'flat'; count: number }> = {
  'G-Dur': { glyph: 'sharp', count: 1 },
  'D-Dur': { glyph: 'sharp', count: 2 },
  'A-Dur': { glyph: 'sharp', count: 3 },
  'E-Dur': { glyph: 'sharp', count: 4 },
  'F-Dur': { glyph: 'flat', count: 1 },
  'B-Dur': { glyph: 'flat', count: 2 },
  'Es-Dur': { glyph: 'flat', count: 3 },
  'As-Dur': { glyph: 'flat', count: 4 },
}

/** One original, partial treble-staff fragment. */
export function fragmentSvg(doc: Document, fragment: Fragment): SVGSVGElement {
  const width = 46 * fragment.width
  const svg = doc.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', `0 0 ${width} 32`)
  svg.setAttribute('aria-hidden', 'true')

  function add<K extends keyof SVGElementTagNameMap>(
    tag: K, attributes: Record<string, string | number>, text?: string,
  ): SVGElementTagNameMap[K] {
    const node = doc.createElementNS(SVG, tag)
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value))
    if (text) node.textContent = text
    svg.append(node)
    return node
  }
  const line = (x1: number, x2: number, y1: number, y2 = y1, weight = 0.7) =>
    add('line', { x1, x2, y1, y2, stroke: 'currentColor', 'stroke-width': weight })

  const glyph = (name: keyof typeof glyphs, x: number, y: number) =>
    add('path', { d: glyphs[name], transform: `translate(${x} ${y}) scale(.0105 -.0105)`, fill: 'currentColor' })

  for (let y = 10; y <= 26; y += 4) line(2, width - 2, y)
  let symbolsEnd = 4
  if (fragment.width > 1) {
    glyph('clef', 6, 22)
    symbolsEnd = 19
  }
  if (fragment.key) {
    const { glyph: accidental, count } = SIGNATURES[fragment.key]
    for (const place of (accidental === 'flat' ? FLATS : SHARPS).slice(0, count)) {
      glyph(accidental, symbolsEnd, place)
      symbolsEnd += 5
    }
  }
  if (fragment.time) {
    const [top, bottom] = fragment.time.split('/')
    const font = { 'font-family': 'Georgia, serif', 'font-size': 10, 'font-weight': 700, fill: 'currentColor', 'text-anchor': 'middle' }
    const wide = 6 * top.length
    add('text', { ...font, x: symbolsEnd + 2 + wide / 2, y: 17.4 }, top)
    add('text', { ...font, x: symbolsEnd + 2 + wide / 2, y: 25.6 }, bottom)
    symbolsEnd += 4 + wide
  }
  if (fragment.tempo) {
    // Clear of the accidentals, which can stand above the staff.
    const x = fragment.key ? 21 + 5 * SIGNATURES[fragment.key].count : 7
    add('text', { x, y: 7, 'font-family': 'Georgia, serif', 'font-size': 7, 'font-weight': 700, fill: 'currentColor' }, fragment.tempo)
  }
  if (fragment.dynamic) {
    // Above the staff, as in a vocal score, where the words go below.
    add('text', {
      x: width - 5, y: 7, 'text-anchor': 'end', 'font-family': 'Georgia, serif', 'font-size': 8, 'font-weight': 700, 'font-style': 'italic', fill: 'currentColor',
    }, fragment.dynamic)
  }
  const x = Math.max(symbolsEnd + 7, Math.floor(width * 0.58))
  const y = 18 - 2 * fragment.pitch
  const head = (cx: number, cy: number, open = false, whole = false) =>
    add('ellipse', {
      cx, cy, rx: whole ? 3.9 : 2.8, ry: 1.75, fill: open ? 'none' : 'currentColor',
      stroke: 'currentColor', 'stroke-width': 1.05, transform: `rotate(${whole ? 0 : -18} ${cx} ${cy})`,
    })
  if (fragment.note === 'rest') {
    add('path', {
      d: 'M 0 0 L 4 5 L 1 9 C 0 10 5 10 4 13 C 1 12 0 14 2 17 C -3 13 -2 11 0 11 L -2 8 L 2 4 Z',
      transform: `translate(${x} 9)`, fill: 'currentColor',
    })
  } else if (fragment.note === 'quaverRest') {
    add('circle', { cx: x, cy: 15.5, r: 1.3, fill: 'currentColor' })
    add('path', { d: `M ${x} 16 Q ${x + 3} 17.5 ${x + 5} 14 L ${x + 2} 22.5`, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.05 })
  } else if (fragment.note === 'minimRest' || fragment.note === 'semibreveRest') {
    // The half rest sits on the middle line; the whole rest hangs from the line above it.
    add('rect', { x, y: fragment.note === 'minimRest' ? 15.8 : 14, width: 7, height: 2.2, fill: 'currentColor' })
  } else if (fragment.note === 'quavers' || fragment.note === 'semiquavers') {
    const firstY = Math.max(16, y)
    const secondY = firstY + 2
    head(x, firstY)
    head(x + 9, secondY)
    line(x + 2.3, x + 2.3, firstY, firstY - 10, 0.95)
    line(x + 11.3, x + 11.3, secondY, secondY - 10, 0.95)
    line(x + 2.3, x + 11.3, firstY - 10, secondY - 10, 1.8)
    if (fragment.note === 'semiquavers') line(x + 2.3, x + 11.3, firstY - 7, secondY - 7, 1.8)
  } else {
    const open = fragment.note === 'minim' || fragment.note === 'dottedMinim' || fragment.note === 'semibreve'
    head(x, y, open, fragment.note === 'semibreve')
    if (fragment.note !== 'semibreve') {
      const stemX = x + (fragment.pitch > 0 ? -2.35 : 2.35)
      const tip = y + (fragment.pitch > 0 ? 11 : -11)
      line(stemX, stemX, y, tip, 0.95)
      if (fragment.note === 'quaver') {
        const back = fragment.pitch > 0 ? -1 : 1
        add('path', { d: `M ${stemX} ${tip} q 0.5 ${3 * back} 3.5 ${5 * back}`, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.3 })
      }
      if (fragment.note === 'dottedCrotchet' || fragment.note === 'dottedMinim') {
        // A dot goes in a space: beside a note in one, above a note on a line.
        add('circle', { cx: x + 5.6, cy: fragment.pitch % 2 === 0 ? y - 2 : y, r: 1, fill: 'currentColor' })
      }
    }
  }
  return svg
}
