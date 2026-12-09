/**
 * Dispo-Uhr: calls from a Tagesplan fall down the screen one at a time, and the learner
 * taps the words of each call's time in the order they are said (`Viertel vor elf`)
 * before it lands. Levels go from full hours to quarters and halves to the 24-hour
 * clock. A missed call is replayed slowly as the lesson: the slip falls again in step with
 * the answer's words lighting up one by one, and the time is spoken slowly.
 */
import type { AudioClip, ContentBundle } from '../../content/schema'
import { createAudioPlayer } from '../../learn/first-exposure'
import type { Minigame, MinigameContext, MinigameSession } from '../minigame'
import { formatTime, LEVELS, planSlips, type Slip } from './clock'

/** Never change once published: it is the route `#/speed/dispo-uhr`. */
export const DISPO_UHR_ID = 'dispo-uhr'

/** How long a slip takes to fall, i.e. the time to tap its words. */
export const SLIP_MS = 15_000
/** Points for a call: this plus one per full second left. */
export const SLIP_POINTS = 10
/** How often the falling slip and its countdown are updated. */
export const TICK_MS = 100
/** In the lesson replay, the time between one word lighting up and the next. */
export const LESSON_WORD_MS = 1200
/** Playback (and speech) rate for the lesson replay. */
export const SLOW_RATE = 0.6
/** Longest wait for a time to finish playing before the game moves on anyway. */
export const AUDIO_WAIT_MS = 4000

/**
 * The vocab items (rehearsals and appointments on a Dispo) a call can be for. Ids missing
 * from the bundle are skipped; with none, a slip shows just its time.
 */
export const CALL_VOCAB_IDS = [
  'vocab.buehnenprobe',
  'vocab.anprobe',
  'vocab.maske',
  'vocab.musikalische-probe',
  'vocab.szenische-probe',
  'vocab.stellprobe',
  'vocab.sitzprobe',
  'vocab.klavierhauptprobe',
  'vocab.buehnenorchesterprobe',
  'vocab.orchesterhauptprobe',
  'vocab.generalprobe',
] as const

/** Plays a time, at the normal rate or slowly. Resolves when it has finished (or was stopped). */
export type PlayTime = (word: { audioId?: string; text: string }, opts: { slow: boolean }) => Promise<void>

export interface DispoUhrOptions {
  /**
   * Plays each time. Defaults to the shared audio player (`createAudioPlayer`), which plays
   * a clip when there is one and falls back to German speech synthesis; times have no clips
   * yet, so they are spoken.
   */
  playTime?: PlayTime
  /** Stops a time still playing (when the game is left). Paired with `playTime`. */
  stopTime?: () => void
  /** App base URL (`import.meta.env.BASE_URL`), for clips. */
  base?: string
  /** The clock in ms; tests use fake timers. */
  now?: () => number
}

/** The German names of the calls, from the bundle's vocab. */
export function callNames(content: ContentBundle): string[] {
  const byId = new Map(content.vocab.map((v) => [v.id, v.de]))
  return CALL_VOCAB_IDS.flatMap((id) => {
    const de = byId.get(id)
    return de ? [de] : []
  })
}

/** Speaks German at a rate; resolves when it ends or fails, at once without speech synthesis. */
function speakAt(text: string, rate: number): Promise<void> {
  const synth = globalThis.speechSynthesis
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return Promise.resolve()
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = 'de-DE'
  utterance.rate = rate
  const ended = new Promise<void>((resolve) => {
    utterance.onend = () => resolve()
    utterance.onerror = () => resolve()
  })
  synth.cancel()
  synth.speak(utterance)
  return ended
}

/** The shared audio player at two rates, with one stop for both. */
function defaultPlayer(clips: readonly AudioClip[], base: string): { play: PlayTime; stop: () => void } {
  let audio: HTMLAudioElement | undefined
  const stop = () => {
    audio?.pause()
    audio = undefined
    globalThis.speechSynthesis?.cancel()
  }
  const at = (rate: number) =>
    createAudioPlayer({
      clips,
      base,
      stop,
      speak: (text) => speakAt(text, rate),
      playUrl: (url) => {
        const element = new Audio(url)
        element.playbackRate = rate
        audio = element
        const finished = new Promise<void>((resolve, reject) => {
          element.addEventListener('ended', () => resolve())
          element.addEventListener('pause', () => resolve())
          element.addEventListener('error', () => reject(new Error('audio error')))
        })
        finished.catch(() => undefined)
        return element.play().then(() => finished)
      },
    })
  const normal = at(1)
  const slow = at(SLOW_RATE)
  return { play: (word, { slow: isSlow }) => (isSlow ? slow : normal)(word), stop }
}

export function createDispoUhr(options: DispoUhrOptions = {}): Minigame {
  return {
    id: DISPO_UHR_ID,
    title: 'Dispo-Uhr',
    description: 'Tap the words of each call time in the order they are said, before the slip lands.',
    start: (ctx) => startRound(ctx, options),
  }
}

/** The game, as registered. */
export const dispoUhr = createDispoUhr({ base: import.meta.env.BASE_URL })

function startRound(ctx: MinigameContext, options: DispoUhrOptions): MinigameSession {
  const doc = ctx.root.ownerDocument
  const now = options.now ?? (() => Date.now())
  let play = options.playTime
  let stopAudio = options.stopTime ?? (() => {})
  if (!play) {
    const player = defaultPlayer(ctx.content.audio, options.base ?? '/')
    play = player.play
    stopAudio = player.stop
  }
  const playTime = play

  const slips = planSlips(ctx.random, callNames(ctx.content))
  let index = -1
  let stopped = false
  let interval: ReturnType<typeof setInterval> | undefined
  const timeouts = new Set<ReturnType<typeof setTimeout>>()
  const later = (fn: () => void, ms: number) => {
    const t = setTimeout(() => {
      timeouts.delete(t)
      if (!stopped) fn()
    }, ms)
    timeouts.add(t)
  }
  const clearTimers = () => {
    // The countdown has stopped: the host character stops showing time running out (#117).
    ctx.timer?.(null)
    if (interval !== undefined) clearInterval(interval)
    interval = undefined
    for (const t of timeouts) clearTimeout(t)
    timeouts.clear()
  }
  /** Plays a time, giving up waiting after `AUDIO_WAIT_MS`. */
  const playAndWait = (text: string, slow: boolean) =>
    new Promise<void>((resolve) => {
      later(resolve, AUDIO_WAIT_MS)
      void playTime({ text }, { slow }).then(resolve, resolve)
    })

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
    const node = doc.createElement(tag)
    if (className) node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }

  const levelLine = el('p', 'dispo-level')
  const lane = el('div', 'dispo-lane')
  const slipEl = el('div', 'dispo-slip')
  const timeEl = el('span', 'dispo-time')
  const callEl = el('span', 'dispo-call')
  callEl.lang = 'de'
  slipEl.append(timeEl, ' ', callEl)
  lane.append(slipEl)
  const timer = el('p', 'dispo-timer')
  timer.setAttribute('role', 'timer')
  const said = el('p', 'dispo-said')
  said.lang = 'de'
  const tilesEl = el('div', 'dispo-tiles')
  tilesEl.setAttribute('role', 'group')
  const status = el('p', 'dispo-status')
  status.setAttribute('role', 'status')
  const actions = el('div', 'dispo-actions')
  ctx.root.replaceChildren(levelLine, lane, timer, said, tilesEl, status, actions)

  const setFall = (progress: number) => {
    lane.style.setProperty('--fall', String(Math.max(0, Math.min(1, progress))))
  }

  const nextSlip = () => {
    clearTimers()
    stopAudio()
    index++
    if (index >= slips.length) {
      ctx.end()
      return
    }
    const slip = slips[index]
    const first = index === 0
    const newLevel = first || slips[index - 1].level !== slip.level
    levelLine.textContent = `Level ${slip.level.number} of ${LEVELS.length}: ${slip.level.title}`
    // Focus stays inside the tiles group after a correct answer, so its label isn't re-read;
    // the live status line announces each new call instead.
    const nextCall = `Next call: ${slipLabel(slip)}`
    status.textContent = newLevel ? `Level ${slip.level.number}: ${slip.level.title}. ${nextCall}` : nextCall
    showSlip(slip)
    tilesEl.setAttribute('aria-label', `Words for ${slipLabel(slip)}, in the order they are said`)
    said.textContent = ''
    actions.replaceChildren()
    delete slipEl.dataset.outcome

    let next = 0
    let tapped: string[] = []
    let over = false
    const started = now()
    const tiles = slip.tiles.map((word) => {
      const b = el('button', 'dispo-tile', word)
      b.type = 'button'
      b.lang = 'de'
      b.addEventListener('click', () => {
        if (over || stopped || b.getAttribute('aria-disabled') === 'true') return
        if (word !== slip.answer[next]) {
          over = true
          b.dataset.wrong = 'true'
          miss(slip, tiles, `Not „${word}“.`)
          return
        }
        b.setAttribute('aria-disabled', 'true')
        b.dataset.used = 'true'
        tapped = [...tapped, word]
        said.textContent = tapped.join(' ')
        next++
        if (next === slip.answer.length) {
          over = true
          const left = Math.max(0, SLIP_MS - (now() - started))
          const points = SLIP_POINTS + Math.floor(left / 1000)
          ctx.addScore(points)
          slipEl.dataset.outcome = 'correct'
          status.textContent = `Correct: ${formatTime(slip.time)} is „${slip.answer.join(' ')}“. +${points}`
          clearTimers()
          void playAndWait(slip.answer.join(' '), false).then(() => {
            if (!stopped) nextSlip()
          })
        }
      })
      return b
    })
    tilesEl.replaceChildren(...tiles)
    if (!first) tiles[0]?.focus()

    const tick = () => {
      const elapsed = now() - started
      setFall(elapsed / SLIP_MS)
      timer.textContent = `${Math.max(0, Math.ceil((SLIP_MS - elapsed) / 1000))} s`
      ctx.timer?.(over ? null : Math.min(1, elapsed / SLIP_MS))
      if (elapsed >= SLIP_MS && !over) {
        over = true
        miss(slip, tiles, 'Too late.')
      }
    }
    tick()
    interval = setInterval(tick, TICK_MS)
  }

  const slipLabel = (slip: Slip) => (slip.call ? `${formatTime(slip.time)}, ${slip.call}` : formatTime(slip.time))

  const showSlip = (slip: Slip) => {
    timeEl.textContent = formatTime(slip.time)
    callEl.textContent = slip.call ?? ''
    setFall(0)
  }

  /**
   * The lesson: the answer's words light up in order, `LESSON_WORD_MS` apart, while the slip falls
   * again in step with them (one word's worth of fall per word), and the time is spoken slowly.
   */
  const miss = (slip: Slip, tiles: HTMLButtonElement[], why: string) => {
    clearTimers()
    stopAudio()
    slipEl.dataset.outcome = 'missed'
    for (const t of tiles) t.setAttribute('aria-disabled', 'true')
    status.textContent = `${why} ${formatTime(slip.time)} is „${slip.answer.join(' ')}“. Listen again, slowly.`
    timer.textContent = ''
    said.textContent = ''
    setFall(0)
    slipEl.dataset.lesson = 'true'

    const lit = new Set<HTMLButtonElement>()
    const total = slip.answer.length * LESSON_WORD_MS
    const started = now()
    interval = setInterval(() => setFall((now() - started) / total), TICK_MS)
    const reveal = (i: number) => {
      if (i >= slip.answer.length) return
      const tile = tiles.find((t) => !lit.has(t) && t.textContent === slip.answer[i])
      if (tile) {
        lit.add(tile)
        tile.dataset.lesson = String(i + 1)
      }
      said.textContent = slip.answer.slice(0, i + 1).join(' ')
      later(() => reveal(i + 1), LESSON_WORD_MS)
    }
    reveal(0)
    const replayed = new Promise<void>((resolve) => later(resolve, total))
    void Promise.all([replayed, playAndWait(slip.answer.join(' '), true)]).then(() => {
      if (stopped) return
      if (interval !== undefined) clearInterval(interval)
      interval = undefined
      setFall(1)
      const again = el('button', 'dispo-again', 'Listen again')
      again.type = 'button'
      again.addEventListener('click', () => void playTime({ text: slip.answer.join(' ') }, { slow: true }))
      const cont = el('button', 'dispo-continue', 'Continue')
      cont.type = 'button'
      cont.addEventListener('click', () => {
        delete slipEl.dataset.lesson
        nextSlip()
      })
      actions.replaceChildren(again, cont)
      cont.focus()
    })
  }

  nextSlip()

  return {
    stop() {
      stopped = true
      clearTimers()
      stopAudio()
    },
  }
}
