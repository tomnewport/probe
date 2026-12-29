/**
 * Pencil marks on a score excerpt, and the conductor's instructions that ask for them ("Mark it
 * in", #45). Everything here is worked out from the excerpt's map: which bars can be cut, where a
 * singer could breathe, which word can carry a fermata. A mark belongs to a bar or a word, never
 * to a pixel, so two marks are the same when their keys are.
 *
 * Excerpts are one vocal line: with several staves or verses, a word sung more than once is
 * never asked for, and a tap finds the nearest syllable in its system whichever staff it is on.
 */
import { shuffle } from '../learn/choice-options'
import type { Bar, Box, ScoreMap, Word } from '../score/map'
import { isAuftakt } from './find-the-place'

export type Dynamic = 'p' | 'f' | 'cresc' | 'dim'

export type Mark =
  /** A cut from the start of one bar to the end of another, by bar `id`. */
  | { tool: 'strich'; from: string; to: string }
  /** A breath after, or a fermata on, a word: its position in the map's `words`. */
  | { tool: 'atem'; word: number }
  | { tool: 'fermate'; word: number }
  | { tool: Dynamic; bar: string }

/** The pencil tools, in toolbar order. */
export type Tool = Mark['tool'] | 'radieren'

export const TOOLS: readonly { tool: Tool; label: string; en: string; symbol?: string }[] = [
  { tool: 'strich', label: 'Strich', en: 'cut', symbol: '⌐' },
  { tool: 'atem', label: 'Atem', en: 'breath', symbol: '’' },
  { tool: 'fermate', label: 'Fermate', en: 'fermata', symbol: '𝄐' },
  { tool: 'p', label: 'p', en: 'piano' },
  { tool: 'f', label: 'f', en: 'forte' },
  { tool: 'cresc', label: 'cresc.', en: 'crescendo' },
  { tool: 'dim', label: 'dim.', en: 'diminuendo' },
  { tool: 'radieren', label: 'radieren', en: 'rub out' },
]

/** What an instruction is about; its attempts are `mark-it-in:<kind>`. `zwei` asks for two marks at once. */
export type MarkKind = 'strich' | 'atem' | 'fermate' | 'dynamik' | 'radieren' | 'zwei'

export const MARK_KINDS: readonly MarkKind[] = ['strich', 'atem', 'fermate', 'dynamik', 'radieren', 'zwei']

/** One change the conductor asks for: a mark to make, or one already there to rub out. */
export interface MarkTask {
  mark: Mark
  erase: boolean
}

export interface MarkQuestion {
  kind: MarkKind
  /** The instruction as the conductor says it, and its meaning. */
  text: string
  en: string
  /** What the learner says to confirm it. */
  readBack: string
  tasks: readonly MarkTask[]
  /** Marks already pencilled in before the instruction. */
  initial: readonly Mark[]
}

export const markKey = (m: Mark): string =>
  m.tool === 'strich' ? `strich:${m.from}-${m.to}` : 'word' in m ? `${m.tool}:${m.word}` : `${m.tool}:${m.bar}`

const barById = (map: ScoreMap, id: string) => map.bars.find((b) => b.id === id)!

const DYNAMICS: Record<Dynamic, { de: string; en: string; when: 'Ab' | 'In' }> = {
  p: { de: 'piano', en: 'piano', when: 'Ab' },
  f: { de: 'forte', en: 'forte', when: 'Ab' },
  cresc: { de: 'ein Crescendo', en: 'a crescendo', when: 'In' },
  dim: { de: 'ein Diminuendo', en: 'a diminuendo', when: 'In' },
}

/** A mark in English, e.g. `Breath after “Licht”`. */
export function describeMark(map: ScoreMap, m: Mark): string {
  if (m.tool === 'strich') {
    const [from, to] = [barById(map, m.from).n, barById(map, m.to).n]
    return from === to ? `Cut of bar ${from}` : `Cut from bar ${from} to the end of bar ${to}`
  }
  if (m.tool === 'atem') return `Breath after “${map.words[m.word].text}”`
  if (m.tool === 'fermate') return `Fermata on “${map.words[m.word].text}”`
  const { en, when } = DYNAMICS[m.tool]
  return `${en.replace(/^a /, '').replace(/^./, (c) => c.toUpperCase())} ${when === 'Ab' ? 'from' : 'in'} bar ${barById(map, m.bar).n}`
}

/** The conductor's words, their meaning and the read-back, for one change. */
function phrase(map: ScoreMap, { mark: m, erase }: MarkTask): Pick<MarkQuestion, 'text' | 'en' | 'readBack'> {
  if (m.tool === 'strich') {
    const [from, to] = [barById(map, m.from).n, barById(map, m.to).n]
    const de = `von Takt ${from} bis einschließlich Takt ${to}`
    const en = `from bar ${from} up to and including bar ${to}`
    return erase
      ? { text: `Den Strich ${de} bitte wieder ausradieren.`, en: `Please rub out the cut ${en} again.`, readBack: `kein Strich ${de}` }
      : { text: `Wir machen einen Strich ${de}.`, en: `We’re making a cut ${en}.`, readBack: `Strich ${de}` }
  }
  if (m.tool === 'atem') {
    const word = `„${map.words[m.word].text}“`
    const wordEn = `“${map.words[m.word].text}”`
    return erase
      ? { text: `Das Atemzeichen nach ${word} bitte wieder ausradieren.`, en: `Please rub out the breath mark after ${wordEn} again.`, readBack: `kein Atem nach ${word}` }
      : { text: `Nach ${word} bitte atmen.`, en: `Please breathe after ${wordEn}.`, readBack: `Atem nach ${word}` }
  }
  if (m.tool === 'fermate') {
    const word = `„${map.words[m.word].text}“`
    const wordEn = `“${map.words[m.word].text}”`
    return erase
      ? { text: `Die Fermate auf ${word} bitte wieder ausradieren.`, en: `Please rub out the fermata on ${wordEn} again.`, readBack: `keine Fermate auf ${word}` }
      : { text: `Auf ${word} machen wir eine Fermate.`, en: `We’re making a fermata on ${wordEn}.`, readBack: `Fermate auf ${word}` }
  }
  const { de, en, when } = DYNAMICS[m.tool]
  const n = barById(map, m.bar).n
  const place = `${when} Takt ${n}`
  // Dynamics are never asked to be rubbed out (see `pickMarkQuestions`).
  return {
    text: `${place} bitte ${de}.`,
    en: `${when === 'Ab' ? 'From' : 'In'} bar ${n}, ${en}, please.`,
    readBack: `${de.replace(/^ein /, '')} ${place.replace(/^./, (c) => c.toLowerCase())}`,
  }
}

/** The instruction for one or two changes: the second follows on with "Und …". */
export function markQuestion(map: ScoreMap, kind: MarkKind, tasks: readonly MarkTask[], initial: readonly Mark[] = []): MarkQuestion {
  const lower = (s: string) => s.replace(/^./, (c) => c.toLowerCase())
  const parts = tasks.map((t) => phrase(map, t))
  return {
    kind,
    text: parts.map((p, i) => (i ? `Und ${lower(p.text)}` : p.text)).join(' '),
    en: parts.map((p, i) => (i ? `And ${lower(p.en)}` : p.en)).join(' '),
    readBack: `Also: ${parts.map((p) => p.readBack).join(', ')}.`,
    tasks,
    initial,
  }
}

/** Bars in a cut. */
const CUT_LENGTHS = [2, 3]

/**
 * Every mark the conductor could ask for, by kind:
 * - `strich`: two or three bars, never the excerpt's first full bar or its last;
 * - `atem`: after a noun or the end of a phrase (`phraseEnd`), but not after the last word;
 * - `fermate`: on a one-syllable word of that sort, unless its bar has a printed fermata;
 * - `dynamik`: in a full bar with no printed dynamic, hairpin or direction to clash with.
 */
export function markPools(map: ScoreMap): Record<'strich' | 'atem' | 'fermate' | 'dynamik', Mark[]> {
  const bars = map.bars.slice(isAuftakt(map, 0) ? 1 : 0)
  const printed = (n: string, types: readonly string[]) => map.markings.some((m) => m.bar === n && types.includes(m.type))

  const strich: Mark[] = []
  for (const length of CUT_LENGTHS) {
    for (let i = 1; i + length < bars.length; i++) strich.push({ tool: 'strich', from: bars[i].id, to: bars[i + length - 1].id })
  }

  const once = (w: Word) => map.words.filter((o) => o.text.toLowerCase() === w.text.toLowerCase()).length === 1
  // German nouns are capitalised; so is the first word, which isn't a place to stop.
  const stops = map.words
    .map((w, i) => ({ w, i }))
    .filter(({ w, i }) => i > 0 && w.text.length > 2 && once(w) && (w.phraseEnd || /^\p{Lu}/u.test(w.text)))
  const atem = stops.filter(({ i }) => i < map.words.length - 1).map(({ i }): Mark => ({ tool: 'atem', word: i }))
  const fermate = stops
    .filter(({ w }) => w.notes.length === 1 && !printed(w.bars[0], ['fermata']))
    .map(({ i }): Mark => ({ tool: 'fermate', word: i }))

  const dynamik = bars
    .filter((b) => !printed(b.n, ['dynam', 'hairpin', 'dir']))
    .flatMap((b) => (Object.keys(DYNAMICS) as Dynamic[]).map((tool): Mark => ({ tool, bar: b.id })))
  return { strich, atem, fermate, dynamik }
}

/** `n` of the bars a mark touches. */
function barsOf(map: ScoreMap, m: Mark): string[] {
  if (m.tool === 'strich') {
    const index = (id: string) => map.bars.findIndex((b) => b.id === id)
    return map.bars.slice(index(m.from), index(m.to) + 1).map((b) => b.n)
  }
  return 'word' in m ? map.words[m.word].bars : [barById(map, m.bar).n]
}

/** Two marks can stand together when they share no bar (nobody marks music that is cut). */
const apart = (map: ScoreMap, a: Mark, b: Mark) => !barsOf(map, a).some((n) => barsOf(map, b).includes(n))

/** Questions in a drill unless `count` says otherwise: one of each kind. */
export const MARK_IT_IN_COUNT = MARK_KINDS.length

/**
 * Picks `count` instructions: the single changes in a random order, taking the kinds in turn,
 * then one with two changes to finish. No change is asked for twice. Kinds the excerpt can't
 * give are skipped, so a very short excerpt gives fewer.
 */
export function pickMarkQuestions(map: ScoreMap, count = MARK_IT_IN_COUNT, random: () => number = Math.random): MarkQuestion[] {
  const all = markPools(map)
  const pools = {
    strich: shuffle(all.strich, random),
    atem: shuffle(all.atem, random),
    fermate: shuffle(all.fermate, random),
    dynamik: shuffle(all.dynamik, random),
  }
  const used = new Set<string>()
  const kinds = ['strich', 'atem', 'fermate', 'dynamik'] as const
  const take = (kind: (typeof kinds)[number], fits: (m: Mark) => boolean = () => true) => {
    const mark = pools[kind].find((m) => !used.has(markKey(m)) && fits(m))
    if (mark) used.add(markKey(mark))
    return mark
  }

  const make = (kind: MarkKind): MarkQuestion | undefined => {
    if (kind === 'zwei') {
      for (const [a, b] of shuffle([['strich', 'atem'], ['strich', 'fermate'], ['strich', 'dynamik'], ['atem', 'dynamik'], ['fermate', 'dynamik']] as const, random)) {
        const first = pools[a].find((m) => !used.has(markKey(m)) && pools[b].some((o) => !used.has(markKey(o)) && apart(map, m, o)))
        if (!first) continue
        used.add(markKey(first))
        const second = take(b, (m) => apart(map, first, m))!
        return markQuestion(map, kind, [first, second].map((mark) => ({ mark, erase: false })))
      }
      return undefined
    }
    if (kind === 'radieren') {
      // The page already has the mark to rub out and another that has to stay.
      const [from, ...others] = shuffle(['strich', 'atem', 'fermate'] as const, random)
      const target = take(from) ?? take(others[0]) ?? take(others[1])
      if (!target) return undefined
      const keep = shuffle([...all.atem, ...all.fermate, ...all.strich], random).find((m) => markKey(m) !== markKey(target) && apart(map, m, target))
      return markQuestion(map, kind, [{ mark: target, erase: true }], shuffle(keep ? [target, keep] : [target], random))
    }
    const mark = take(kind)
    return mark && markQuestion(map, kind, [{ mark, erase: false }])
  }

  const last = count > 1 ? make('zwei') : undefined
  const singles: MarkQuestion[] = []
  const wanted = count - (last ? 1 : 0)
  while (singles.length < wanted) {
    const before = singles.length
    for (const kind of shuffle([...kinds, 'radieren'] as const, random)) {
      if (singles.length === wanted) break
      const question = make(kind)
      if (question) singles.push(question)
    }
    if (singles.length === before) break
  }
  return last ? [...singles, last] : singles
}

export interface MarkCheck {
  correct: boolean
  /** Each change asked for, and whether it was made. */
  tasks: { task: MarkTask; done: boolean }[]
  /** Marks made that nobody asked for. */
  extra: Mark[]
  /** Marks rubbed out that should have stayed. */
  lost: Mark[]
}

/** Compares the marks on the page with what was asked. */
export function checkMarks(question: Pick<MarkQuestion, 'tasks' | 'initial'>, marks: readonly Mark[]): MarkCheck {
  const has = (list: readonly Mark[], m: Mark) => list.some((o) => markKey(o) === markKey(m))
  const tasks = question.tasks.map((task) => ({ task, done: has(marks, task.mark) !== task.erase }))
  const asked = question.tasks.map((t) => t.mark)
  const extra = marks.filter((m) => !has(asked, m) && !has(question.initial, m))
  const lost = question.initial.filter((m) => !has(asked, m) && !has(marks, m))
  return { correct: tasks.every((t) => t.done) && !extra.length && !lost.length, tasks, extra, lost }
}

/** Bars on the same system (line of music) as `bar`, left to right. */
const systemOf = (map: ScoreMap, bar: Bar) => map.bars.filter((b) => b.box[1] === bar.box[1])

/** The syllables sung on a bar's system, left to right, each with its word. */
function syllablesOn(map: ScoreMap, bar: Bar) {
  const bars = new Set(systemOf(map, bar).map((b) => b.n))
  return map.words
    .flatMap((w, word) => w.notes.map((note, syllable) => ({ word, syllable, bar: note.bar, x: note.box[0] })))
    .filter((s) => bars.has(s.bar))
    .sort((a, b) => a.x - b.x)
}

/** How far a syllable's text starts left of its note. */
const TEXT_LEAD = 20

/**
 * The tap areas of the words on `bar`'s system: each syllable's runs from its note to the next
 * one's, across the system's whole band, so together they leave no gap. For a breath they start
 * at the note rather than at the text, so a tap in the space after a word belongs to that word.
 */
export function wordRegions(map: ScoreMap, bar: Bar, tool: 'atem' | 'fermate'): { word: number; syllable: number; box: Box }[] {
  const lead = tool === 'atem' ? 0 : TEXT_LEAD
  const [left, , width] = map.viewBox
  const syllables = syllablesOn(map, bar)
  return syllables.map(({ word, syllable, x }, i) => {
    const x0 = i === 0 ? left : x - lead
    const x1 = syllables[i + 1] ? syllables[i + 1].x - lead : left + width
    return { word, syllable, box: [x0, bar.box[1], Math.max(0, x1 - x0), bar.box[3]] }
  })
}

/** The word at a point in viewBox units, given the bar there. */
export function wordAt(map: ScoreMap, bar: Bar, x: number, tool: 'atem' | 'fermate'): number | undefined {
  return wordRegions(map, bar, tool).find(({ box }) => x >= box[0] && x <= box[0] + box[2])?.word
}

/** Height kept above the staff for pencil marks, in viewBox units. */
const ABOVE = 40

/** Where a bar's music starts: its barline, or after the clef and signatures when it opens a system. */
function musicStart(map: ScoreMap, bar: Bar): number {
  if (systemOf(map, bar)[0] !== bar) return bar.staff[0]
  const first = map.words.flatMap((w) => w.notes).filter((n) => n.bar === bar.n).map((n) => n.box[0])
  return first.length ? Math.max(bar.staff[0], Math.min(...first) - 25) : bar.staff[0]
}

/** The boxes a mark is drawn in: one, or for a cut one per system it crosses. */
export function markBoxes(map: ScoreMap, m: Mark): Box[] {
  if (m.tool === 'strich') {
    const cut = barsOf(map, m)
    const rows = new Map<number, Bar[]>()
    for (const bar of map.bars) if (cut.includes(bar.n)) rows.set(bar.box[1], [...(rows.get(bar.box[1]) ?? []), bar])
    return [...rows.values()].map((row): Box => {
      const [, y, , h] = row[0].staff
      const x = musicStart(map, row[0])
      const last = row.at(-1)!.staff
      return [x, y - ABOVE, last[0] + last[2] - x, h + ABOVE]
    })
  }
  if ('word' in m) {
    const { notes } = map.words[m.word]
    const note = m.tool === 'atem' ? notes.at(-1)! : notes[0]
    const bar = map.bars.find((b) => b.n === note.bar)!
    const top = bar.staff[1]
    if (m.tool === 'fermate') return [[note.box[0] + note.box[2] / 2 - 24, top - ABOVE - 4, 48, 28]]
    // Just before the next note, or before the end of the line.
    const next = syllablesOn(map, bar).find((s) => s.x > note.box[0])
    const system = systemOf(map, bar).at(-1)!.staff
    const x = next ? next.x - 30 : Math.min(note.box[0] + 90, system[0] + system[2] - 20)
    return [[x, top - 26, 20, 44]]
  }
  const bar = barById(map, m.bar)
  const { staff } = bar
  const loud = m.tool === 'p' || m.tool === 'f'
  // A sudden dynamic and a hairpin can stand side by side in one bar.
  return [[musicStart(map, bar) + (loud ? 12 : 60), staff[1] - ABOVE, loud ? 36 : 92, 36]]
}

/** The mark nearest a point, if one is within `reach` viewBox units: for the rubber. */
export function markNear(map: ScoreMap, marks: readonly Mark[], [px, py]: readonly [number, number], reach = 50): Mark | undefined {
  let best: { mark: Mark; distance: number; area: number } | undefined
  for (const mark of marks) {
    for (const [x, y, w, h] of markBoxes(map, mark)) {
      const distance = Math.hypot(Math.max(x - px, 0, px - x - w), Math.max(y - py, 0, py - y - h))
      const area = w * h
      // Inside two marks at once (a breath in a cut), the smaller is meant.
      if (distance <= reach && (!best || distance < best.distance || (distance === best.distance && area < best.area))) best = { mark, distance, area }
    }
  }
  return best?.mark
}
