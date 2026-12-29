/**
 * One thing the conductor says in a score drill (Mark it in, Which edition?): it plays first,
 * then the score and the answer controls appear and the timer starts. "Listen again" replays it
 * without resetting the timer. If it can't be heard, it is shown in writing.
 */
import { formatSeconds } from './find-the-place'

export interface ConductorTurnOptions {
  /** The card the turn fills; its earlier content is replaced. */
  card: HTMLElement
  /** What the conductor says, in German. */
  text: string
  /** Says it; resolves `false` (or rejects) when it couldn't be heard. */
  play: () => Promise<boolean | void> | boolean | void
  /** Adds the score and the controls, once it has been said. */
  onReveal: () => void
  now: () => number
}

export interface ConductorTurn {
  /** Stops the timer, for the learner's answer, and returns the milliseconds since the reveal. */
  finish(): number
  /** Drops the turn: nothing more appears, and the timer stops. */
  stop(): void
}

const TICK_MS = 100

/** "The conductor said: **…**" */
export function writtenInstruction(doc: Document, text: string): HTMLElement {
  const said = doc.createElement('p')
  said.className = 'place-drill-said'
  const german = doc.createElement('strong')
  german.lang = 'de'
  german.textContent = text
  said.append('The conductor said: ', german)
  return said
}

export function conductorTurn({ card, text, play, onReveal, now }: ConductorTurnOptions): ConductorTurn {
  const doc = card.ownerDocument
  let startedAt: number | undefined
  let over = false
  let interval: ReturnType<typeof setInterval> | undefined

  const timer = doc.createElement('p')
  timer.className = 'place-drill-timer'
  timer.setAttribute('role', 'timer')
  timer.tabIndex = -1
  timer.textContent = 'Listen…'
  const listen = doc.createElement('button')
  listen.type = 'button'
  listen.className = 'place-drill-listen'
  listen.textContent = 'Listen again'
  listen.hidden = true
  // Keep focus in the drill when the control just used is removed.
  const hadFocus = card.contains(doc.activeElement)
  card.replaceChildren(timer, listen)
  if (hadFocus) timer.focus({ preventScroll: true })

  const stop = () => {
    over = true
    if (interval !== undefined) clearInterval(interval)
    interval = undefined
  }
  const say = () => Promise.resolve().then(play).then((heard) => heard !== false, () => false)

  listen.addEventListener('click', () => void say())
  void say().then((heard) => {
    if (over) return
    if (!heard) card.append(writtenInstruction(doc, text))
    listen.hidden = false
    startedAt = now()
    timer.textContent = formatSeconds(0)
    interval = setInterval(() => (timer.textContent = formatSeconds(now() - startedAt!)), TICK_MS)
    onReveal()
  })

  return {
    stop,
    finish() {
      stop()
      const ms = startedAt === undefined ? 0 : Math.max(0, now() - startedAt)
      timer.textContent = formatSeconds(ms)
      return ms
    },
  }
}
