/**
 * Souffleur: Toni, the prompter, holds the score while a singer runs a rehearsal line with one
 * word missing. The learner picks the right form from four before the singer dries (a timer
 * per line). The lines come from the grammar patterns the learner has already been taught
 * (`lines.ts`), so Sie-forms and endings come at speed. A wrong pick, or running out of time,
 * shows Toni prompting the whole line, then Continue.
 */
import { poseImagePath } from '../../content/characters'
import type { Progress } from '../../learner/repository'
import type { Minigame, MinigameContext, MinigameSession } from '../minigame'
import { planRound, type GappedLine } from './lines'

/** Never change once published: it is the route `#/speed/souffleur`. */
export const SOUFFLEUR_ID = 'souffleur'

/** The time to complete a line before the singer dries. */
export const LINE_MS = 10_000
/** Points for a line: this plus one per full second left. */
export const LINE_POINTS = 10
/** How often the countdown is updated. */
export const TICK_MS = 100
/** How long a right answer stays on screen before the next line. */
export const NEXT_MS = 1_200
/** The grammar track's Syllabus route, offered when nothing has been taught yet. */
export const GRAMMAR_TRACK_HASH = '#/syllabus/grammatik'

let lineIds = 0

/** The cast character who prompts: `docs/characters/toni.md`. */
const TONI = 'toni'

export interface SouffleurOptions {
  /** App base URL (`import.meta.env.BASE_URL`), for Toni's pictures. */
  base?: string
  /** The clock in ms; tests use fake timers. */
  now?: () => number
}

export function createSouffleur(options: SouffleurOptions = {}): Minigame {
  return {
    id: SOUFFLEUR_ID,
    title: 'Souffleur',
    description: 'Complete each rehearsal line from four forms before the singer dries.',
    start: (ctx) => startRound(ctx, options),
  }
}

/** The game, as registered. */
export const souffleur = createSouffleur({ base: import.meta.env.BASE_URL })

/** The learner's lesson progress, or none when it can't be read. */
async function readProgress(ctx: MinigameContext): Promise<Progress[]> {
  try {
    const repo = await ctx.repo
    return (await repo?.listProgress?.()) ?? []
  } catch {
    return []
  }
}

function startRound(ctx: MinigameContext, options: SouffleurOptions): MinigameSession {
  const doc = ctx.root.ownerDocument
  const now = options.now ?? (() => Date.now())
  const base = options.base ?? ctx.base ?? '/'
  let stopped = false
  let interval: ReturnType<typeof setInterval> | undefined
  let timeout: ReturnType<typeof setTimeout> | undefined
  const clearTimers = () => {
    if (interval !== undefined) clearInterval(interval)
    if (timeout !== undefined) clearTimeout(timeout)
    interval = timeout = undefined
  }

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
    const node = doc.createElement(tag)
    if (className) node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }

  // Toni is named in the text around her, so her picture is decorative.
  const toni = el('img', 'souffleur-toni')
  toni.alt = ''
  toni.width = 96
  toni.height = 96
  const setPose = (pose: 'neutral' | 'action' | 'reward') => {
    toni.src = `${base}${poseImagePath(TONI, pose)}`
    toni.dataset.pose = pose
  }
  setPose('neutral')

  const loading = el('p', 'souffleur-loading', 'Toni is finding the place in the score…')
  ctx.root.replaceChildren(loading)

  const play = (lines: GappedLine[]) => {
    const count = el('p', 'souffleur-count')
    const lineEl = el('p', 'souffleur-line')
    lineEl.lang = 'de'
    lineEl.id = `souffleur-line-${++lineIds}`
    const cue = el('p', 'souffleur-cue')
    const stage = el('div', 'souffleur-stage')
    const script = el('div', 'souffleur-script')
    script.append(count, lineEl, cue)
    stage.append(toni, script)
    const bar = el('div', 'souffleur-bar')
    bar.setAttribute('aria-hidden', 'true')
    const timer = el('p', 'souffleur-timer')
    timer.setAttribute('role', 'timer')
    const optionsEl = el('div', 'souffleur-options')
    optionsEl.setAttribute('role', 'group')
    optionsEl.setAttribute('aria-label', 'Choose the missing word')
    optionsEl.setAttribute('aria-describedby', lineEl.id)
    const status = el('p', 'souffleur-status')
    status.setAttribute('role', 'status')
    const actions = el('div', 'souffleur-actions')
    ctx.root.replaceChildren(stage, bar, timer, optionsEl, status, actions)

    let index = -1
    const setLeft = (fraction: number) => bar.style.setProperty('--left', String(Math.max(0, Math.min(1, fraction))))

    /** The line with the gap empty, or filled with `word`. */
    const showLine = (line: GappedLine, word?: string) => {
      const gap = el('span', 'souffleur-gap')
      if (word === undefined) gap.append(el('span', 'visually-hidden', 'blank'))
      else gap.textContent = word
      lineEl.replaceChildren(line.before ? line.before + ' ' : '', gap, line.after)
    }

    const nextLine = () => {
      clearTimers()
      index++
      if (index >= lines.length) {
        ctx.end()
        return
      }
      const line = lines[index]
      setPose('neutral')
      count.textContent = `Line ${index + 1} of ${lines.length}`
      showLine(line)
      cue.textContent = line.cue
      actions.replaceChildren()
      delete stage.dataset.outcome
      status.textContent = index === 0 ? '' : `Line ${index + 1} of ${lines.length}.`

      let over = false
      const started = now()
      const buttons = line.options.map((form) => {
        const b = el('button', 'souffleur-option', form)
        b.type = 'button'
        b.lang = 'de'
        b.addEventListener('click', () => {
          if (over || stopped) return
          over = true
          if (form === line.answer) {
            const left = Math.max(0, LINE_MS - (now() - started))
            const points = LINE_POINTS + Math.floor(left / 1000)
            ctx.addScore(points)
            clearTimers()
            b.dataset.correct = 'true'
            for (const o of buttons) o.setAttribute('aria-disabled', 'true')
            stage.dataset.outcome = 'correct'
            setPose('reward')
            showLine(line, line.answer)
            status.textContent = `Richtig: „${line.de}“ +${points}`
            timeout = setTimeout(() => {
              if (!stopped) nextLine()
            }, NEXT_MS)
          } else {
            b.dataset.wrong = 'true'
            prompt(line, buttons, `Not „${form}“.`)
          }
        })
        return b
      })
      optionsEl.replaceChildren(...buttons)
      if (index > 0) buttons[0]?.focus()

      const tick = () => {
        const elapsed = now() - started
        const left = LINE_MS - elapsed
        setLeft(left / LINE_MS)
        timer.textContent = `${Math.max(0, Math.ceil(left / 1000))} s`
        // In the last third Toni gets ready to prompt.
        if (!over && left <= LINE_MS / 3 && toni.dataset.pose === 'neutral') setPose('action')
        if (left <= 0 && !over) {
          over = true
          prompt(line, buttons, 'The singer dried.')
        }
      }
      tick()
      interval = setInterval(tick, TICK_MS)
    }

    /** A miss: Toni prompts the whole line, with the right form marked, then Continue. */
    const prompt = (line: GappedLine, buttons: HTMLButtonElement[], why: string) => {
      clearTimers()
      stage.dataset.outcome = 'missed'
      setPose('action')
      for (const b of buttons) {
        b.setAttribute('aria-disabled', 'true')
        if (b.textContent === line.answer) b.dataset.correct = 'true'
      }
      showLine(line, line.answer)
      timer.textContent = ''
      status.textContent = `${why} Toni prompts: „${line.de}“`
      const cont = el('button', 'souffleur-continue', 'Continue')
      cont.type = 'button'
      cont.addEventListener('click', () => nextLine())
      actions.replaceChildren(cont)
      cont.focus()
    }

    nextLine()
  }

  /** Nothing taught yet: say where the lines come from, and link to the grammar lessons. */
  const nothingTaught = () => {
    const note = el(
      'p',
      'souffleur-empty',
      'Toni prompts lines from the grammar you have learned. Finish a Grammatik lesson first, then come back.',
    )
    note.tabIndex = -1
    const link = el('a', 'today-action', 'Grammatik lessons')
    link.href = GRAMMAR_TRACK_HASH
    const stage = el('div', 'souffleur-stage')
    stage.append(toni, note)
    ctx.root.replaceChildren(stage, link)
    note.focus()
  }

  void readProgress(ctx).then((progress) => {
    if (stopped) return
    const lines = planRound(ctx.content, progress, ctx.random)
    if (lines.length === 0) nothingTaught()
    else play(lines)
  })

  return {
    stop() {
      stopped = true
      clearTimers()
    },
  }
}
