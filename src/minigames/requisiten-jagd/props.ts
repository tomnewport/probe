/**
 * What Requisiten-Jagd asks: four packs of props, each a vocab noun with a picture and the
 * Inspizient's spoken call for it, and how a round is dealt from a pack.
 */
import type { ContentBundle, SpokenLine, VocabItem } from '../../content/schema'
import { ICONS, type PropKey } from './icons'

/** Every call is a spoken line with this id prefix, then the prop's key. */
export const CALL_PREFIX = 'requisiten-jagd.call.'

/** Most props called in a round (fewer when the pack is smaller). Each is called once. */
export const CALLS_PER_ROUND = 8
/** Bubbles on screen for each call: the called prop and the rest from the same pack. */
export const BUBBLES = 6

/** The time to pop the first prop. */
export const START_MS = 8_000
/** Each call after the first gets this fraction of the previous one's time... */
export const SPEEDUP = 0.92
/** ...but never less than this. */
export const MIN_MS = 4_000

/** The time to pop the `index`th prop of a round (0-based). */
export function timeLimit(index: number): number {
  return Math.max(MIN_MS, Math.round(START_MS * SPEEDUP ** Math.max(0, index)))
}

export interface PropPack {
  id: string
  /** The pack's name, as the departments are called in the house. */
  de: string
  en: string
  props: readonly { key: PropKey; vocabId: string }[]
}

const from = (prefix: string, ...keys: PropKey[]) => keys.map((key) => ({ key, vocabId: `${prefix}${key}` }))

export const PACKS: readonly PropPack[] = [
  {
    id: 'requisite',
    de: 'Requisite',
    en: 'Props',
    props: [
      ...from('vocab.technik.', 'degen', 'brief', 'faecher', 'tablett', 'kerze', 'flasche', 'buch'),
      ...from('vocab.', 'schluessel'),
    ],
  },
  {
    id: 'kostuem',
    de: 'Kostüm',
    en: 'Costume',
    props: from('vocab.technik.', 'korsett', 'reissverschluss', 'hut', 'kleid', 'mantel', 'handschuh', 'hose', 'krone'),
  },
  {
    id: 'maske',
    de: 'Maske',
    en: 'Make-up',
    props: from('vocab.technik.', 'peruecke', 'bart', 'mastix', 'puder', 'wimpern', 'lippenstift', 'spiegel', 'haarnetz'),
  },
  {
    id: 'ring',
    de: 'Ring',
    en: 'Wagner’s Ring',
    props: from('vocab.wagner.', 'schwert', 'speer', 'helm', 'amboss', 'horn', 'ring', 'trank'),
  },
]

/** A prop the bundle can play: its noun, the Inspizient's call and its picture. */
export interface Prop {
  key: PropKey
  item: VocabItem
  call: SpokenLine
  icon: string
}

/** The pack's props whose noun and call are both in the bundle, in pack order. */
export function packProps(content: Pick<ContentBundle, 'vocab' | 'lines'>, pack: PropPack): Prop[] {
  const vocab = new Map(content.vocab.map((v) => [v.id, v]))
  const lines = new Map(content.lines.map((l) => [l.id, l]))
  return pack.props.flatMap(({ key, vocabId }) => {
    const item = vocab.get(vocabId)
    const call = lines.get(CALL_PREFIX + key)
    return item && call ? [{ key, item, call, icon: ICONS[key] }] : []
  })
}

export interface Call {
  prop: Prop
  /** What floats up, the called prop among them, in the order shown. */
  bubbles: Prop[]
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(random() * (i + 1)))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** A round from a pack's props: up to `CALLS_PER_ROUND`, each called once among others of the pack. */
export function planRound(props: readonly Prop[], random: () => number): Call[] {
  return shuffle(props, random)
    .slice(0, CALLS_PER_ROUND)
    .map((prop) => {
      const others = shuffle(props.filter((p) => p !== prop), random).slice(0, BUBBLES - 1)
      return { prop, bubbles: shuffle([prop, ...others], random) }
    })
}
