export const COLUMNS = 6
export const ROWS = 16

const TIMES = ['2/4', '3/4', '4/4', '6/8'] as const
const KEYS = ['G-Dur', 'D-Dur', 'F-Dur', 'B-Dur'] as const
const TEMPOS = ['Andante', 'Allegro', 'Moderato'] as const
const NOTES = ['crotchet', 'minim', 'quavers', 'rest', 'semibreve'] as const

export type Note = typeof NOTES[number]
export type Feature = Note | 'stave' | 'time' | 'key' | 'tempo'

export const LABELS: Record<Feature, string> = {
  crotchet: 'Viertelnote',
  minim: 'Halbe Note',
  quavers: 'Zwei Achtelnoten',
  rest: 'Viertelpause',
  semibreve: 'Ganze Note',
  stave: 'Notensystem',
  time: 'Taktart',
  key: 'Tonartvorzeichen',
  tempo: 'Tempobezeichnung',
}

export interface Fragment {
  width: number
  note: Note
  time?: typeof TIMES[number]
  key?: typeof KEYS[number]
  tempo?: typeof TEMPOS[number]
  /** A diatonic step from the middle staff line. */
  pitch: number
}

export interface Block {
  id: number
  column: number
  row: number
  fragment: Fragment
}

export const isMatchable = (feature: Feature): feature is 'time' | 'key' | 'tempo' =>
  feature === 'time' || feature === 'key' || feature === 'tempo'

function value(block: Block, feature: Feature): string | undefined {
  if (feature === 'stave') return feature
  if (isMatchable(feature)) return block.fragment[feature]
  return block.fragment.note === feature ? feature : undefined
}

function overlaps(a: Block, b: Block): boolean {
  return a.column < b.column + b.fragment.width && b.column < a.column + a.fragment.width
}

function touches(a: Block, b: Block): boolean {
  if (a.row === b.row) {
    return a.column + a.fragment.width === b.column || b.column + b.fragment.width === a.column
  }
  return Math.abs(a.row - b.row) === 1 && overlaps(a, b)
}

/** Both clocks reach their fastest setting after two minutes of play. */
export function pace(elapsedMs: number): { promptMs: number; dropMs: number } {
  const progress = Math.max(0, Math.min(1, elapsedMs / 120_000))
  return { promptMs: Math.round(5000 - 3000 * progress), dropMs: Math.round(520 - 375 * progress) }
}

export interface BreakResult {
  removed: number
  matched: boolean
  changed: boolean
}

export class ScoreFallRound {
  blocks: Block[] = []
  feature: Feature = 'crotchet'
  breaks = 0

  private nextId = 0
  private fallingId: number | undefined
  // The first fragment has already broken when its partner is found. Keep its original neighbours.
  private matches = new Map<string, number[]>()

  constructor(private random: () => number) {
    const startingBlocks = [
      { row: 15, column: 0, width: 2, note: 'crotchet', time: '4/4', key: 'G-Dur' },
      { row: 15, column: 2, width: 1, note: 'quavers', time: '3/4' },
      { row: 15, column: 3, width: 3, note: 'minim', time: '4/4', key: 'G-Dur', tempo: 'Andante' },
      { row: 14, column: 0, width: 3, note: 'rest', time: '6/8', key: 'F-Dur', tempo: 'Allegro' },
      { row: 14, column: 3, width: 2, note: 'crotchet', time: '3/4', key: 'F-Dur' },
      { row: 14, column: 5, width: 1, note: 'semibreve', time: '4/4' },
      { row: 13, column: 1, width: 2, note: 'crotchet', time: '4/4', key: 'D-Dur' },
      { row: 13, column: 3, width: 3, note: 'quavers', time: '6/8', key: 'B-Dur', tempo: 'Andante' },
    ] satisfies ({ row: number; column: number } & Omit<Fragment, 'pitch'>)[]
    for (const { row, column, ...fragment } of startingBlocks) {
      this.blocks.push({ id: ++this.nextId, row, column, fragment: { ...fragment, pitch: this.pick([-2, 0, 2]) } })
    }
    this.spawn()
  }

  private pick<T>(choices: readonly T[]): T {
    return choices[Math.floor(this.random() * choices.length)]
  }

  private spawn(): void {
    const width = this.pick([1, 2, 2, 3, 3, 4])
    const fragment: Fragment = { width, note: this.pick(NOTES), pitch: this.pick([-3, -1, 0, 1, 3]) }
    fragment.time = this.pick(TIMES)
    if (width > 1) fragment.key = this.pick(KEYS)
    if (width > 2) fragment.tempo = this.pick(TEMPOS)
    const column = Math.floor(this.random() * (COLUMNS - width + 1))
    this.fallingId = ++this.nextId
    this.blocks.push({ id: this.fallingId, row: 0, column, fragment })
  }

  /** Drops each unsupported piece one row. True means a new piece landed in the top row. */
  drop(): boolean {
    for (const block of [...this.blocks].sort((a, b) => b.row - a.row)) {
      const supported = block.row === ROWS - 1 ||
        this.blocks.some((below) => below.row === block.row + 1 && overlaps(block, below))
      if (!supported) block.row++
      else if (block.id === this.fallingId) {
        if (block.row === 0) return true
        this.fallingId = undefined
      }
    }
    if (this.fallingId === undefined) this.spawn()
    return false
  }

  nextFeature(common = false): void {
    const ordered = Object.keys(LABELS) as Feature[]
    const choices = ordered.filter((feature) => feature !== this.feature)
    const candidates = common ? choices.filter((feature) => feature === 'stave' || isMatchable(feature)) : choices
    const availableOn = (blocks: readonly Block[]) =>
      candidates.filter((feature) => blocks.some((block) => value(block, feature) !== undefined))
    // Let players scan the existing stack before asking for a feature unique to the falling piece.
    const onStack = availableOn(this.blocks.filter((block) => block.id !== this.fallingId))
    const playable = onStack.length ? onStack : availableOn(this.blocks)
    this.feature = this.pick(playable.length ? playable : candidates)
    this.breaks = 0
    this.matches.clear()
  }

  breakBlock(id: number): BreakResult {
    const block = this.blocks.find((candidate) => candidate.id === id)
    if (!block) return { removed: 0, matched: false, changed: false }
    const featureValue = value(block, this.feature)
    if (featureValue === undefined) {
      this.nextFeature()
      return { removed: 0, matched: false, changed: true }
    }

    const clear = new Set([id])
    let matched = false
    if (isMatchable(this.feature)) {
      const neighbours = this.blocks.filter((other) => touches(other, block)).map((other) => other.id)
      const partner = this.matches.get(featureValue)
      if (partner) {
        for (const neighbour of [...partner, ...neighbours]) clear.add(neighbour)
        this.matches.delete(featureValue)
        matched = true
      } else {
        this.matches.set(featureValue, neighbours)
      }
    }
    const before = this.blocks.length
    this.blocks = this.blocks.filter((other) => !clear.has(other.id))
    const removed = before - this.blocks.length
    if (this.fallingId !== undefined && clear.has(this.fallingId)) this.fallingId = undefined
    this.breaks++
    const changed = this.breaks === 3
    if (changed) this.nextFeature(this.feature !== 'stave' && !isMatchable(this.feature))
    return { removed, matched, changed }
  }
}
