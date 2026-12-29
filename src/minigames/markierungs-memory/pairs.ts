/**
 * The pairs for Markierungs-Memory: each is a marking from an engraved score excerpt and what a
 * conductor says for it. They are the links "Tap a marking" uses (a score's `markings`), so a
 * marking added there joins the game with no content of its own.
 */
import type { ContentBundle, VocabItem } from '../../content/schema'
import { markingCards } from '../../learn/score-markings'
import type { Marking } from '../../score/map'
import { loadExcerpt } from '../../speed/find-the-place'

/** The most pairs dealt in a round: 12 cards still fit a phone screen. */
export const PAIRS_PER_ROUND = 6
/** Fewer pairs than this isn't a memory game. */
export const MIN_PAIRS = 2

export interface MarkingPair {
  /** `<score id>#<marking id>`. */
  id: string
  marking: Marking
  /** The marking cut from its engraved excerpt (`cutMarking`); null if it couldn't be. */
  sign: string | null
  /** What the marking means. */
  item: VocabItem
  /** What the conductor says. */
  phrase: VocabItem
}

/** Fisher–Yates shuffle with an injectable random source. */
export function shuffle<T>(values: readonly T[], random: () => number): T[] {
  const out = [...values]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * Every linked marking in the bundle's scores. An excerpt that can't be loaded is left out, so
 * the others can still be played.
 */
export async function loadPairs(
  { scores, vocab }: Pick<ContentBundle, 'scores' | 'vocab'>,
  base: string,
  fetchFn?: (url: string) => Promise<Response>,
): Promise<MarkingPair[]> {
  const linked = scores.filter((s) => s.svg && s.map && s.markings?.length)
  const loaded = await Promise.allSettled(
    linked.map(async (score) => {
      const { svg, map } = await loadExcerpt(score, base, fetchFn)
      return markingCards(score, map.markings, vocab).map(
        ({ marking, item, usage }): MarkingPair => ({ id: `${score.id}#${marking.id}`, marking, sign: cutMarking(svg, marking), item, phrase: usage }),
      )
    }),
  )
  return loaded.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
}

/**
 * The pairs for one round, at random. No two share a word, a phrase or a printed text, so every
 * card has exactly one partner.
 */
export function pickPairs(pairs: readonly MarkingPair[], random: () => number, count = PAIRS_PER_ROUND): MarkingPair[] {
  const used = new Set<string>()
  const picked: MarkingPair[] = []
  for (const pair of shuffle(pairs, random)) {
    if (picked.length === count) break
    const { marking } = pair
    const keys = [pair.item.id, pair.phrase.id, pair.phrase.de, ...(marking.text ? [`${marking.type}:${marking.text}`] : [])]
    if (keys.some((k) => used.has(k))) continue
    keys.forEach((k) => used.add(k))
    picked.push(pair)
  }
  return picked
}

/** The marking as a screen reader names it: its printed text, or the kind of sign. */
export const markingName = ({ text, type }: Marking): string => text ?? type

/** The least area shown around a marking, in the excerpt's units, so a lone p isn't blown up to fill its card. */
const MIN_VIEW = { width: 120, height: 64 }
const VIEW_PAD = 12

const parseSvg = (source: string) => new DOMParser().parseFromString(source, 'image/svg+xml').documentElement as Element as SVGSVGElement
const rootIdOf = (svg: string) => svg.match(/<svg\b[^>]*\sid="([^"]+)"/)?.[1]

/**
 * A marking cut out of its engraved excerpt, as SVG source: everything but the marking and the
 * glyphs it uses removed, cropped to the marking's box. Null if it isn't in the SVG.
 */
export function cutMarking(svg: string, marking: Marking): string | null {
  const root = parseSvg(svg)
  const target = [...root.querySelectorAll('g')].find((g) => g.id === marking.id)
  if (!target) return null

  for (let node: Element = target; node !== root && node.parentElement; node = node.parentElement) {
    for (const sibling of [...node.parentElement.children]) {
      if (sibling !== node && !['defs', 'style'].includes(sibling.tagName.toLowerCase())) sibling.remove()
    }
  }
  const glyphs = new Set([...target.querySelectorAll('use')].map((u) => (u.getAttribute('href') ?? '').slice(1)))
  for (const glyph of [...root.querySelectorAll('defs > *')]) if (!glyphs.has(glyph.id)) glyph.remove()
  for (const el of [target, ...target.querySelectorAll('[id]')]) el.removeAttribute('id')
  // Drawn in the card's ink, so it follows dark mode.
  root.querySelector('[color]')?.removeAttribute('color')

  // The page inside is sized to the whole excerpt; it must stay that size when the view is cropped.
  const [, , pageWidth, pageHeight] = (root.getAttribute('viewBox') ?? '').split(' ')
  const page = root.querySelector('svg')
  page?.setAttribute('width', pageWidth)
  page?.setAttribute('height', pageHeight)

  const [x, y, w, h] = marking.box
  const width = Math.max(MIN_VIEW.width, w + 2 * VIEW_PAD)
  const height = Math.max(MIN_VIEW.height, h + 2 * VIEW_PAD)
  root.setAttribute('viewBox', [x + w / 2 - width / 2, y + h / 2 - height / 2, width, height].join(' '))
  root.setAttribute('aria-hidden', 'true')
  return new XMLSerializer().serializeToString(root)
}

let copies = 0

/** A new element showing the pair's marking, or null if its excerpt doesn't have it. */
export function markingSvg(doc: Document, { sign }: Pick<MarkingPair, 'sign'>): SVGSVGElement | null {
  if (sign === null) return null
  // Every excerpt has the same root id, which scopes its styles and glyphs; each copy needs its own.
  const rootId = rootIdOf(sign)
  return doc.importNode(parseSvg(rootId ? sign.replaceAll(rootId, `${rootId}-memory-${++copies}`) : sign), true)
}
