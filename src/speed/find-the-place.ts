/**
 * "Find the place" drill (Speed mode, score as a map): the learner hears where the conductor
 * wants to start ("zwei Takte nach Buchstabe A") and taps that bar in the engraved excerpt.
 * The instruction plays first; the excerpt appears when it has finished, and the timer starts
 * then. A tap anywhere in the right bar counts. Each answer is stored as an attempt with its
 * response time.
 */
import type { ScoreExcerpt } from '../content/schema'
import { contentUrl } from '../content/packs'
import type { LearnerRepository, NewAttempt } from '../learner/repository'
import { ScoreMap, type Bar } from '../score/map'
import { setLessonProgress } from '../shell/lesson'
import { drillResultText } from './drill-review'

/** Prefix of the `exerciseType` of the attempts the drill stores. */
export const FIND_THE_PLACE_EXERCISE = 'find-the-place'

/** Questions in a drill unless `count` says otherwise. */
export const FIND_THE_PLACE_COUNT = 8

/** What the instruction counts from. */
export type AnchorKind = 'bar' | 'rehearsal' | 'auftakt' | 'word'

export const ANCHOR_KINDS: readonly AnchorKind[] = ['bar', 'rehearsal', 'auftakt', 'word']

/** One instruction and the bar it names. */
export interface PlaceQuestion {
  kind: AnchorKind
  /** The instruction as the conductor says it, in German, e.g. `Zwei Takte nach Buchstabe A`. */
  text: string
  /** `id` of the bar it names, in the score map. */
  barId: string
}

/** Most bars counted before or after a rehearsal mark. */
const MAX_OFFSET_AFTER = 3
const MAX_OFFSET_BEFORE = 2

const COUNTS = ['', 'Einen Takt', 'Zwei Takte', 'Drei Takte', 'Vier Takte']

/** `Buchstabe A` for a letter, `Ziffer 12` for a number. */
export function markName(label: string): string {
  return /^\d+$/.test(label) ? `Ziffer ${label}` : `Buchstabe ${label}`
}

/**
 * `exerciseType` of an attempt at an instruction of this kind, e.g. `find-the-place:word`, so
 * speed can be compared across anchor kinds.
 */
export function placeExerciseType(kind: AnchorKind): string {
  return `${FIND_THE_PLACE_EXERCISE}:${kind}`
}

/** `itemId` of an attempt: the score's id and the asked bar's id, e.g. `score.abendlied#m7`. */
export function placeItemId(scoreId: string, barId: string): string {
  return `${scoreId}#${barId}`
}

/** The first bar is an Auftakt when it is incomplete: its first beat isn't beat 1. */
export function isAuftakt(map: ScoreMap, index: number): boolean {
  return index === 0 && map.bars[0].beats[0].beat > 1
}

/**
 * Every instruction the excerpt allows, by anchor kind:
 * - `bar`: `Takt 5`, for every full bar;
 * - `rehearsal`: `Buchstabe A` / `Ziffer 12`, and up to three bars after or two before it
 *   (`Zwei Takte nach Buchstabe A`), never counting into an Auftakt;
 * - `auftakt`: `Vom Auftakt`, if the excerpt opens with one;
 * - `word`: `Bei „Licht“`, for words sung in only one bar of the excerpt: every time the word
 *   is sung (in any staff or verse), it lies within that same bar. So several voices singing the
 *   same word together still give a word anchor.
 */
export function buildPlaceQuestions(map: ScoreMap): Record<AnchorKind, PlaceQuestion[]> {
  const bars = map.bars
  const first = isAuftakt(map, 0) ? 1 : 0
  const indexOf = new Map(bars.map((b, i) => [b.n, i]))

  const bar = bars.slice(first).map((b) => ({ kind: 'bar' as const, text: `Takt ${b.n}`, barId: b.id }))

  const rehearsal: PlaceQuestion[] = []
  for (const mark of map.rehearsalMarks) {
    const at = indexOf.get(mark.bar)
    if (at === undefined) continue
    const name = markName(mark.label)
    for (let offset = -MAX_OFFSET_BEFORE; offset <= MAX_OFFSET_AFTER; offset++) {
      const target = bars[at + offset]
      if (!target || at + offset < first) continue
      const text =
        offset === 0 ? name : `${COUNTS[Math.abs(offset)]} ${offset > 0 ? 'nach' : 'vor'} ${name}`
      rehearsal.push({ kind: 'rehearsal', text, barId: target.id })
    }
  }

  const auftakt = first === 1 ? [{ kind: 'auftakt' as const, text: 'Vom Auftakt', barId: bars[0].id }] : []

  // For each word (ignoring case): its first spelling, and every bar any occurrence touches.
  const sung = new Map<string, { text: string; bars: Set<string> }>()
  for (const w of map.words) {
    const key = w.text.toLowerCase()
    const entry = sung.get(key) ?? { text: w.text, bars: new Set<string>() }
    for (const n of w.bars) entry.bars.add(n)
    sung.set(key, entry)
  }
  const word = [...sung.values()]
    .filter((w) => w.bars.size === 1 && indexOf.has([...w.bars][0]))
    .map((w) => ({ kind: 'word' as const, text: `Bei „${w.text}“`, barId: bars[indexOf.get([...w.bars][0])!].id }))

  return { bar, rehearsal, auftakt, word }
}

/** Fisher–Yates shuffle with an injectable random source. */
function shuffle<T>(values: readonly T[], random: () => number): T[] {
  const out = [...values]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * Picks up to `count` different instructions, taking the anchor kinds in turn (in a random
 * order each round) so a drill mixes bar numbers, rehearsal marks, the Auftakt and words.
 * Kinds the excerpt has run out of are skipped.
 */
export function pickPlaceQuestions(map: ScoreMap, count = FIND_THE_PLACE_COUNT, random: () => number = Math.random): PlaceQuestion[] {
  const all = buildPlaceQuestions(map)
  const pools = new Map(ANCHOR_KINDS.map((k) => [k, shuffle(all[k], random)]))
  const picked: PlaceQuestion[] = []
  while (picked.length < count && [...pools.values()].some((p) => p.length)) {
    for (const kind of shuffle(ANCHOR_KINDS, random)) {
      if (picked.length === count) break
      const next = pools.get(kind)!.shift()
      if (next) picked.push(next)
    }
  }
  return picked
}

/**
 * The bar at a point in viewBox units, or undefined outside every bar. Neighbouring bars share
 * a barline, so a point on it lies in both: the first in the map wins.
 */
export function barAt(map: ScoreMap, x: number, y: number): Bar | undefined {
  return map.bars.find(({ box: [bx, by, w, h] }) => x >= bx && x <= bx + w && y >= by && y <= by + h)
}

/** An excerpt's SVG and map, fetched from the (precached) content folder. */
export interface LoadedExcerpt {
  svg: string
  map: ScoreMap
}

/** Fetches an excerpt's engraved SVG and bar/beat map. Rejects if either is missing or invalid. */
export async function loadExcerpt(
  score: ScoreExcerpt,
  base: string,
  fetchFn: (url: string) => Promise<Response> = (url) => fetch(url),
): Promise<LoadedExcerpt> {
  if (!score.svg || !score.map) throw new Error(`Score ${score.id} has no engraving`)
  const url = (file: string) => `${base.replace(/\/?$/, '/')}${contentUrl(file)}`
  const get = async (file: string) => {
    const response = await fetchFn(url(file))
    if (!response.ok) throw new Error(`${file}: ${response.status}`)
    return response
  }
  const [svg, map] = await Promise.all([get(score.svg).then((r) => r.text()), get(score.map).then((r) => r.json())])
  return { svg, map: ScoreMap.parse(map) }
}

/** The parts of `speechSynthesis` used here, injectable for tests. */
export interface SpeechLike {
  cancel(): void
  speak(utterance: SpeechSynthesisUtterance): void
}

/**
 * Speaks an instruction in German with the browser's speech synthesis. Resolves `true` when the
 * speech has finished, and `false` if it couldn't be heard: at once where speech synthesis is
 * unavailable, on an error, or after a time based on the text's length if the browser never
 * reports the end (so a drill can't stall).
 */
export function speakInstruction(
  text: string,
  synth: SpeechLike | undefined = globalThis.speechSynthesis,
  timeoutMs = 2000 + 150 * text.length,
): Promise<boolean> {
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return Promise.resolve(false)
  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'de-DE'
    const timeout = setTimeout(() => resolve(false), timeoutMs)
    const done = (heard: boolean) => () => {
      clearTimeout(timeout)
      resolve(heard)
    }
    utterance.addEventListener('end', done(true))
    utterance.addEventListener('error', done(false))
    synth.cancel()
    synth.speak(utterance)
  })
}

/** Seconds to one decimal place, e.g. `1.4 s`. */
export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`
}

export interface PlaceAnswer {
  question: PlaceQuestion
  /** `id` of the bar tapped. */
  tappedBarId: string
  correct: boolean
  /** Milliseconds from the excerpt appearing (when the instruction had finished) to the tap. */
  responseMs: number
}

export interface FindThePlaceOptions {
  score: ScoreExcerpt
  /** The excerpt's engraved SVG and map (see `loadExcerpt`). */
  excerpt: LoadedExcerpt
  /** The instructions, in order; defaults to `pickPlaceQuestions(map, count, random)`. */
  questions?: readonly PlaceQuestion[]
  /** Number of instructions when `questions` isn't given. */
  count?: number
  /**
   * Plays an instruction. The excerpt is shown, and the timer starts, when the promise it
   * returns settles. If it rejects or resolves `false` (the instruction couldn't be heard), the
   * instruction is shown in writing first. Defaults to `speakInstruction` (speech synthesis)
   * until instructions have recorded or pre-generated clips.
   */
  playInstruction?: (question: PlaceQuestion) => Promise<boolean | void> | boolean | void
  /**
   * Stops an instruction that is still playing, when the drill is destroyed. Defaults to
   * cancelling the browser's speech synthesis.
   */
  stopInstruction?: () => void
  /**
   * Where each answer is stored as an attempt: `itemId` is `placeItemId(score.id, asked bar)`,
   * `exerciseType` is `placeExerciseType(kind)` and `answer` is the tapped bar's number.
   */
  repo?: Pick<LearnerRepository, 'addAttempt'>
  onAnswer?: (answer: PlaceAnswer) => void
  /** Called once, after the last instruction. */
  onComplete?: (answers: readonly PlaceAnswer[]) => void
  random?: () => number
  /** Clock for response times, injectable for tests. Defaults to `performance.now`. */
  now?: () => number
  /** Wall clock (epoch ms) for the attempts' `at`, injectable for tests. */
  clock?: () => number
}

export interface FindThePlaceDrill {
  root: HTMLElement
  questions: readonly PlaceQuestion[]
  answers(): readonly PlaceAnswer[]
  /** Stops the running timer and any instruction still playing, e.g. when the drill's screen is left. */
  destroy(): void
}

/** How often the visible timer updates. */
const TICK_MS = 100

const percent = (n: number, of: number) => `${(n / of) * 100}%`

/**
 * Renders a find-the-place drill into `container`. For each instruction, the instruction plays
 * first; when it has finished, the excerpt appears and the timer starts. Tapping (or, from the
 * keyboard, choosing) a bar answers. A correct tap moves straight on; after a wrong one the
 * instruction is shown in writing and the right bar is highlighted until Continue.
 */
export function renderFindThePlaceDrill(container: HTMLElement, opts: FindThePlaceOptions): FindThePlaceDrill {
  const { map, svg } = opts.excerpt
  const questions = opts.questions ?? pickPlaceQuestions(map, opts.count, opts.random)
  if (questions.length === 0) throw new Error('A find-the-place drill needs at least one instruction')
  const now = opts.now ?? (() => performance.now())
  const clock = opts.clock ?? Date.now
  const playInstruction = opts.playInstruction ?? ((q: PlaceQuestion) => speakInstruction(q.text))
  const stopInstruction = opts.stopInstruction ?? (() => globalThis.speechSynthesis?.cancel())
  const answers: PlaceAnswer[] = []
  const [vx, vy, vw, vh] = map.viewBox

  const doc = container.ownerDocument
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
    const node = doc.createElement(tag)
    node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }

  const root = el('div', 'place-drill')
  const progress = el('p', 'place-drill-progress activity-progress')
  const card = el('div', 'place-drill-card')
  const status = el('p', 'visually-hidden')
  status.setAttribute('role', 'status')
  root.append(progress, card, status)
  container.append(root)

  let index = 0
  let interval: ReturnType<typeof setInterval> | undefined
  let destroyed = false
  const stopTimer = () => {
    if (interval !== undefined) clearInterval(interval)
    interval = undefined
  }

  /** The excerpt, scaled to the card's width, with one keyboard-focusable target per bar. */
  function renderScore(onBar: (bar: Bar) => void) {
    const figure = el('div', 'place-drill-score')
    const holder = doc.createElement('template')
    holder.innerHTML = svg
    const image = holder.content.querySelector('svg')
    if (!image) throw new Error(`Score ${opts.score.id} has no SVG`)
    image.setAttribute('role', 'img')
    image.setAttribute('aria-label', `Score: ${opts.score.title}`)
    image.removeAttribute('overflow')
    figure.append(image)

    const targets = el('div', 'place-drill-bars')
    const buttons = map.bars.map((bar, i) => {
      const button = el('button', 'place-drill-bar')
      button.type = 'button'
      button.dataset.barId = bar.id
      button.setAttribute('aria-label', `Bar position ${i + 1} of ${map.bars.length}`)
      const [x, y, w, h] = bar.box
      Object.assign(button.style, {
        left: percent(x - vx, vw),
        top: percent(y - vy, vh),
        width: percent(w, vw),
        height: percent(h, vh),
      })
      return button
    })
    targets.append(...buttons)
    figure.append(targets)

    // Pointer taps are hit-tested against the map (the targets let pointer events through);
    // a keyboard "click" lands on the focused target itself.
    figure.addEventListener('click', (event) => {
      const target = (event.target as Element).closest<HTMLElement>('[data-bar-id]')
      if (target) {
        const bar = map.bars.find((b) => b.id === target.dataset.barId)
        if (bar) onBar(bar)
        return
      }
      const rect = image.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const bar = barAt(map, vx + ((event.clientX - rect.left) / rect.width) * vw, vy + ((event.clientY - rect.top) / rect.height) * vh)
      if (bar) onBar(bar)
    })
    return { figure, buttons }
  }

  function highlight(figure: HTMLElement, bar: Bar, kind: 'answer' | 'tapped') {
    const mark = el('div', `place-drill-highlight place-drill-${kind}`)
    const [x, y, w, h] = bar.box
    Object.assign(mark.style, { left: percent(x - vx, vw), top: percent(y - vy, vh), width: percent(w, vw), height: percent(h, vh) })
    figure.querySelector('.place-drill-bars')?.before(mark)
  }

  function show() {
    stopTimer()
    const question = questions[index]
    if (!question) {
      progress.textContent = `${questions.length} of ${questions.length} instructions`
      setLessonProgress({ done: questions.length, total: questions.length })
      root.dataset.complete = 'true'
      const correct = answers.filter((a) => a.correct).length
      const average = answers.reduce((sum, a) => sum + a.responseMs, 0) / answers.length
      const title = el('h3', 'session-end-title', 'Drill complete')
      const done = el('p', 'place-drill-done session-end-result', drillResultText(correct, answers.length, average))
      done.tabIndex = -1
      card.replaceChildren(title, done)
      done.focus()
      opts.onComplete?.(answers)
      return
    }
    progress.textContent = `Instruction ${index + 1} of ${questions.length}`
    setLessonProgress({ done: index, total: questions.length })
    delete root.dataset.timing
    const asked = index
    let startedAt: number | undefined
    let answered = false

    const timer = el('p', 'place-drill-timer', 'Listen…')
    timer.setAttribute('role', 'timer')
    timer.tabIndex = -1
    const listen = el('button', 'place-drill-listen', 'Listen again')
    listen.type = 'button'
    listen.hidden = true
    // Keep focus in the drill when the answered bar or Continue is removed.
    const hadFocus = card.contains(doc.activeElement)
    card.replaceChildren(timer, listen)
    if (hadFocus) timer.focus({ preventScroll: true })

    let shownFigure: HTMLElement | undefined
    let written: HTMLElement | undefined
    /** Shows the instruction in writing, when it couldn't be heard. */
    const showWritten = () => {
      if (destroyed || asked !== index || answered || written) return
      written = el('p', 'place-drill-said')
      const text = doc.createElement('strong')
      text.lang = 'de'
      text.textContent = question.text
      written.append('The conductor said: ', text, '.')
      card.insertBefore(written, shownFigure ?? null)
    }

    const reveal = () => {
      if (destroyed || asked !== index || startedAt !== undefined) return
      const { figure, buttons } = renderScore((bar) => answer(bar))
      shownFigure = figure
      card.append(figure)
      listen.hidden = false
      startedAt = now()
      timer.textContent = formatSeconds(0)
      root.dataset.timing = 'true'
      interval = setInterval(() => {
        if (startedAt !== undefined) timer.textContent = formatSeconds(now() - startedAt)
      }, TICK_MS)
      buttons[0]?.focus({ preventScroll: true })

      function answer(bar: Bar) {
        if (answered) return
        answered = true
        stopTimer()
        const responseMs = Math.max(0, now() - (startedAt ?? now()))
        timer.textContent = formatSeconds(responseMs)
        const correct = bar.id === question.barId
        const result: PlaceAnswer = { question, tappedBarId: bar.id, correct, responseMs }
        answers.push(result)
        record(result, bar)
        opts.onAnswer?.(result)
        for (const b of buttons) b.disabled = true
        if (correct) {
          const said = doc.createElement('span')
          said.lang = 'de'
          said.textContent = question.text
          status.replaceChildren('Correct: ', said)
          index++
          show()
          return
        }
        status.textContent = ''
        written?.remove()
        figure.dataset.outcome = 'wrong'
        const right = map.bars.find((b) => b.id === question.barId)
        highlight(figure, bar, 'tapped')
        if (right) highlight(figure, right, 'answer')
        const said = el('p', 'place-drill-said')
        const text = doc.createElement('strong')
        text.lang = 'de'
        text.textContent = question.text
        said.append('Not quite. The conductor said: ', text, '. The right bar is highlighted.')
        const cont = el('button', 'place-drill-continue', 'Continue')
        cont.type = 'button'
        cont.addEventListener('click', () => {
          if (asked !== index) return
          index++
          show()
        })
        card.insertBefore(said, figure)
        card.append(cont)
        cont.focus()
      }
    }

    // Replays don't hide the excerpt or reset the timer once it is running. Only the first play
    // can write the instruction out: a replay that "fails" was usually cut off by the next
    // "Listen again" (cancelling speech fires `error`), and the learner has heard it by then.
    const play = () => {
      const first = startedAt === undefined
      void Promise.resolve()
        .then(() => playInstruction(question))
        .then(
          (heard) => heard !== false,
          () => false,
        )
        .then((heard) => {
          if (!heard && first) showWritten()
          reveal()
        })
    }
    listen.addEventListener('click', play)
    play()
  }

  function record(answer: PlaceAnswer, tapped: Bar) {
    if (!opts.repo) return
    const attempt: NewAttempt = {
      itemId: placeItemId(opts.score.id, answer.question.barId),
      exerciseType: placeExerciseType(answer.question.kind),
      correct: answer.correct,
      answer: tapped.n,
      responseMs: answer.responseMs,
      at: clock(),
    }
    // A failed write must not stop the drill.
    opts.repo.addAttempt(attempt).catch(() => undefined)
  }

  show()
  return {
    root,
    questions,
    answers: () => answers,
    destroy: () => {
      destroyed = true
      stopTimer()
      try {
        stopInstruction()
      } catch {
        // Nothing to stop.
      }
    },
  }
}
