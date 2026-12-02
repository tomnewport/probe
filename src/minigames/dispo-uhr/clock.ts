/**
 * Clock times in words, as they are said aloud, and the slips (calls on a Tagesplan)
 * for the Dispo-Uhr game.
 *
 * Two ways of reading a time are used: the everyday one (`zehn Uhr`, `Viertel nach
 * zehn`, `halb elf`, `Viertel vor elf`, with the hour on a 12-hour clock) and the
 * 24-hour one (`achtzehn Uhr dreißig`), as written on a Dispo and said in
 * announcements. Both are correct for any time; a level asks for one of them.
 */

/** A time of day as minutes after midnight. */
export type Minutes = number

const ONES = ['', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun']
const TEENS = ['zehn', 'elf', 'zwölf', 'dreizehn', 'vierzehn', 'fünfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn']
const TENS = ['', '', 'zwanzig', 'dreißig', 'vierzig', 'fünfzig']

/** A number from 1 to 59 in German words (`1` is `eins`; `ein Uhr` is handled by the caller). */
export function germanNumber(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 59) throw new RangeError(`No German number word for ${n}`)
  if (n < 10) return ONES[n]
  if (n < 20) return TEENS[n - 10]
  const ones = n % 10
  const tens = TENS[Math.floor(n / 10)]
  if (ones === 0) return tens
  return `${ones === 1 ? 'ein' : ONES[ones]}und${tens}`
}

/** The hour on a 12-hour clock as said before `Uhr` (`ein Uhr`, not `eins Uhr`). */
const hourBeforeUhr = (hour: number) => (hour === 1 ? 'ein' : germanNumber(hour))

/** 0–23 on a 12-hour clock, 1–12. */
const twelve = (hour: number) => ((hour + 11) % 12) + 1

/** `HH:MM`, as printed on a Dispo. */
export function formatTime(time: Minutes): string {
  const h = Math.floor(time / 60)
  const m = time % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/**
 * The everyday reading, in spoken order, for a time on the hour or a quarter: `zehn Uhr`,
 * `Viertel nach zehn`, `halb elf`, `Viertel vor elf`. The hour is on a 12-hour clock
 * (18:00 is `sechs Uhr`); halves and quarters to name the coming hour.
 */
export function everydayWords(time: Minutes): string[] {
  const h = Math.floor(time / 60) % 24
  const m = time % 60
  const hour = twelve(h)
  const next = twelve(h + 1)
  switch (m) {
    case 0:
      return [hourBeforeUhr(hour), 'Uhr']
    case 15:
      return ['Viertel', 'nach', germanNumber(hour)]
    case 30:
      return ['halb', germanNumber(next)]
    case 45:
      return ['Viertel', 'vor', germanNumber(next)]
    default:
      throw new RangeError(`No everyday reading for ${formatTime(time)} here: only full hours and quarters`)
  }
}

/** The 24-hour reading, in spoken order: `achtzehn Uhr dreißig`, `dreizehn Uhr`, `ein Uhr fünfzehn`. */
export function twentyFourHourWords(time: Minutes): string[] {
  const h = Math.floor(time / 60) % 24
  const m = time % 60
  if (h === 0) throw new RangeError('Midnight (null Uhr) is not on a Tagesplan')
  const words = [hourBeforeUhr(h), 'Uhr']
  if (m > 0) words.push(germanNumber(m))
  return words
}

/** Every correct reading of a time (as word lists), for checking that decoys can't make another one. */
export function allReadings(time: Minutes): string[][] {
  const readings = [twentyFourHourWords(time)]
  if (time % 15 === 0) readings.push(everydayWords(time))
  const h = Math.floor(time / 60) % 24
  // 13:00–23:59 also read as 1–11 on the 24-hour form's numbers (`sechs Uhr dreißig` for 18:30).
  if (h > 12) readings.push(twentyFourHourWords(time - 12 * 60))
  return readings
}

export interface Level {
  /** 1, 2, 3. */
  number: number
  /** Announced when the level starts. */
  title: string
  /** The reading asked for. */
  words: (time: Minutes) => string[]
  /** Minutes past the hour a call on this level can have. */
  minutes: readonly number[]
}

/** The levels, in the order they are played: full hours, then quarters and halves, then the 24-hour clock. */
export const LEVELS: readonly Level[] = [
  { number: 1, title: 'Full hours', words: everydayWords, minutes: [0] },
  { number: 2, title: 'Quarters and halves', words: everydayWords, minutes: [15, 30, 45] },
  { number: 3, title: '24-hour clock', words: twentyFourHourWords, minutes: [0, 15, 30, 45] },
]

/** Calls on a Tagesplan run from the first hour to the last (inclusive). */
export const FIRST_HOUR = 9
export const LAST_HOUR = 22
/** Calls per level. */
export const SLIPS_PER_LEVEL = 4
/** Decoy words offered with the words of each answer. */
export const DECOYS = 2

export interface Slip {
  level: Level
  time: Minutes
  /** What the call is for (a rehearsal or appointment from the content), shown next to the time. */
  call?: string
  /** The answer, in spoken order. */
  answer: string[]
  /** The answer's words and the decoys, shuffled: the tiles the learner taps. */
  tiles: string[]
}

/** True if `words` can be made from `tiles` (each tile used at most once). */
export function canMake(words: readonly string[], tiles: readonly string[]): boolean {
  const left = [...tiles]
  for (const word of words) {
    const i = left.indexOf(word)
    if (i < 0) return false
    left.splice(i, 1)
  }
  return true
}

/**
 * Decoys for a slip: words a learner might wrongly reach for (the hour either side, the
 * other preposition, another minute), never one that lets the tiles make another
 * correct reading of the time.
 */
export function decoysFor(level: Level, time: Minutes, answer: readonly string[], random: () => number): string[] {
  const h = Math.floor(time / 60)
  const candidates =
    level.words === twentyFourHourWords
      ? [
          ...[h - 1, h + 1].filter((n) => n >= 1 && n <= 23).map(hourBeforeUhr),
          ...[15, 30, 45].filter((m) => m !== time % 60).map(germanNumber),
        ]
      : [
          ...[twelve(h - 1), twelve(h), twelve(h + 1), twelve(h + 2)].map(germanNumber),
          'Viertel',
          'nach',
          'vor',
          'halb',
        ]
  const others = allReadings(time).filter((r) => r.join(' ') !== answer.join(' '))
  const picked: string[] = []
  for (const word of shuffle(candidates, random)) {
    if (picked.length >= DECOYS) break
    if (answer.includes(word) || picked.includes(word)) continue
    const tiles = [...answer, ...picked, word]
    if (others.some((r) => canMake(r, tiles))) continue
    picked.push(word)
  }
  return picked
}

/**
 * The slips for a round: `SLIPS_PER_LEVEL` calls on each level, in level order, each
 * level's calls in the order of the day (as on a Tagesplan), with no time repeated
 * within a level. `calls` are the names the calls are for, picked at random.
 */
export function planSlips(random: () => number, calls: readonly string[] = []): Slip[] {
  const slips: Slip[] = []
  for (const level of LEVELS) {
    const times: Minutes[] = []
    for (let hour = FIRST_HOUR; hour <= LAST_HOUR; hour++) {
      for (const m of level.minutes) if (hour < LAST_HOUR || m === 0) times.push(hour * 60 + m)
    }
    const chosen = shuffle(times, random)
      .slice(0, SLIPS_PER_LEVEL)
      .sort((a, b) => a - b)
    for (const time of chosen) {
      const answer = level.words(time)
      const tiles = shuffle([...answer, ...decoysFor(level, time, answer, random)], random)
      const call = calls.length > 0 ? calls[Math.min(calls.length - 1, Math.floor(random() * calls.length))] : undefined
      slips.push({ level, time, call, answer, tiles })
    }
  }
  return slips
}

/** A shuffled copy (Fisher–Yates). */
function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(random() * (i + 1)))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
