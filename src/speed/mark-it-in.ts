/**
 * "Mark it in" drill (Speed mode, #45): the conductor gives a change ("Wir machen einen Strich
 * von Takt 3 bis einschließlich Takt 5"), and the learner pencils it into the engraved excerpt
 * with a tool, then checks it and reads it back. Marks snap to bars and words, so they are
 * compared by what they mean, not where the finger landed.
 */
import type { ScoreExcerpt } from '../content/schema'
import type { LearnerRepository, NewAttempt } from '../learner/repository'
import type { Bar, Box } from '../score/map'
import { placeOver, scoreImage, scorePoint } from '../score/view'
import { setLessonProgress } from '../shell/lesson'
import { conductorTurn, writtenInstruction, type ConductorTurn } from './conductor-turn'
import { drillResultText, renderDrillReview } from './drill-review'
import { barAt, placeItemId, speakInstruction, type LoadedExcerpt } from './find-the-place'
import {
  TOOLS,
  checkMarks,
  describeMark,
  markBoxes,
  markKey,
  markNear,
  pickMarkQuestions,
  wordAt,
  wordRegions,
  type Mark,
  type MarkCheck,
  type MarkQuestion,
  type Tool,
} from './marks'

/** Prefix of the `exerciseType` of the attempts the drill stores: `mark-it-in:<kind>`. */
export const MARK_IT_IN_EXERCISE = 'mark-it-in'

export interface MarkAnswer {
  question: MarkQuestion
  /** The marks on the page when Check was pressed. */
  marks: readonly Mark[]
  correct: boolean
  /** Milliseconds from the score appearing to Check. */
  responseMs: number
}

export interface MarkItInOptions {
  score: ScoreExcerpt
  excerpt: LoadedExcerpt
  /** The instructions, in order; defaults to `pickMarkQuestions(map, undefined, random)`. */
  questions?: readonly MarkQuestion[]
  /** Says something in German; resolves `false` if it couldn't be heard. Defaults to speech synthesis. */
  say?: (text: string) => Promise<boolean | void> | boolean | void
  /** Stops `say`, when the drill is left. Defaults to cancelling speech synthesis. */
  stopSaying?: () => void
  /** Each instruction is stored as one attempt, on the first bar it names. */
  repo?: Pick<LearnerRepository, 'addAttempt'>
  onComplete?: (answers: readonly MarkAnswer[]) => void
  random?: () => number
  now?: () => number
  clock?: () => number
}

export interface MarkItInDrill {
  root: HTMLElement
  questions: readonly MarkQuestion[]
  answers(): readonly MarkAnswer[]
  destroy(): void
}

const SVG_NS = 'http://www.w3.org/2000/svg'

export function renderMarkItInDrill(container: HTMLElement, opts: MarkItInOptions): MarkItInDrill {
  const { map, svg } = opts.excerpt
  const questions = opts.questions ?? pickMarkQuestions(map, undefined, opts.random)
  if (questions.length === 0) throw new Error('A mark-it-in drill needs at least one instruction')
  const now = opts.now ?? (() => performance.now())
  const clock = opts.clock ?? Date.now
  const say = opts.say ?? ((text: string) => speakInstruction(text))
  const stopSaying = opts.stopSaying ?? (() => globalThis.speechSynthesis?.cancel())
  const answers: MarkAnswer[] = []

  const doc = container.ownerDocument
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
    const node = doc.createElement(tag)
    node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }
  const button = (className: string, text: string, onClick: () => void) => {
    const b = el('button', className, text)
    b.type = 'button'
    b.addEventListener('click', onClick)
    return b
  }

  const root = el('div', 'place-drill mark-drill')
  const progress = el('p', 'place-drill-progress activity-progress')
  const card = el('div', 'place-drill-card')
  root.append(progress, card)
  container.append(root)

  let index = 0
  let turn: ConductorTurn | undefined

  function show() {
    turn?.stop()
    const question = questions[index]
    if (!question) return finish()
    progress.textContent = `Instruction ${index + 1} of ${questions.length}`
    setLessonProgress({ done: index, total: questions.length })
    turn = conductorTurn({ card, text: question.text, play: () => say(question.text), now, onReveal: () => reveal(question) })
  }

  /** The score with its pencil marks, the tools, and Check. */
  function reveal(question: MarkQuestion) {
    let marks: Mark[] = [...question.initial]
    let tool: Tool | undefined
    // The first bar of a cut, while the last is still to be tapped.
    let cutFrom: Bar | undefined
    let checked = false

    const figure = el('div', 'place-drill-score')
    const image = scoreImage(doc, svg, opts.score.title)
    const layer = doc.createElementNS(SVG_NS, 'svg')
    layer.setAttribute('class', 'mark-drill-marks')
    layer.setAttribute('viewBox', map.viewBox.join(' '))
    layer.setAttribute('aria-hidden', 'true')
    const targets = el('div', 'place-drill-bars')
    figure.append(image, layer, targets)

    const hint = el('p', 'mark-drill-hint', 'Pick a tool, then tap the score.')
    hint.setAttribute('role', 'status')

    const toolbar = el('div', 'mark-drill-tools')
    toolbar.setAttribute('role', 'group')
    toolbar.setAttribute('aria-label', 'Pencil tools')
    const toolButtons = TOOLS.map(({ tool: t, label, en, symbol }) => {
      const b = button('mark-drill-tool', '', () => pick(t))
      b.dataset.tool = t
      b.setAttribute('aria-pressed', 'false')
      b.setAttribute('aria-label', label === en ? label : `${label} (${en})`)
      if (symbol) {
        const sign = el('span', 'mark-drill-symbol', symbol)
        sign.setAttribute('aria-hidden', 'true')
        b.append(sign)
      }
      const name = el('span', 'mark-drill-name', label)
      name.lang = 'de'
      b.append(name)
      toolbar.append(b)
      return b
    })

    const check = button('place-drill-continue mark-drill-check', 'Check', () => judge())
    card.append(figure, hint, toolbar, check)
    draw()
    toolButtons[0].focus({ preventScroll: true })

    function pick(next: Tool) {
      if (checked) return
      tool = next
      cutFrom = undefined
      for (const b of toolButtons) b.setAttribute('aria-pressed', String(b.dataset.tool === next))
      hint.textContent =
        next === 'strich'
          ? 'Tap the first bar of the cut.'
          : next === 'atem'
            ? 'Tap the word to breathe after.'
            : next === 'fermate'
              ? 'Tap the word that is held.'
              : next === 'radieren'
                ? marks.length
                  ? 'Tap a pencil mark to rub it out.'
                  : 'There are no pencil marks to rub out.'
                : 'Tap the bar it goes in.'
      draw()
    }

    const add = (mark: Mark) => {
      const there = marks.some((m) => markKey(m) === markKey(mark))
      if (!there) marks = [...marks, mark]
      hint.textContent = there ? 'That is already marked.' : 'Marked. Use radieren if it’s in the wrong place.'
    }

    const onBar = (bar: Bar) => {
      if (tool === 'strich') {
        if (!cutFrom) {
          cutFrom = bar
          hint.textContent = 'Now tap the last bar of the cut.'
        } else {
          const [a, b] = [map.bars.indexOf(cutFrom), map.bars.indexOf(bar)].sort((x, y) => x - y)
          cutFrom = undefined
          add({ tool: 'strich', from: map.bars[a].id, to: map.bars[b].id })
        }
      } else if (tool && tool !== 'atem' && tool !== 'fermate' && tool !== 'radieren') add({ tool, bar: bar.id })
      draw()
    }
    const onWord = (word: number) => {
      if (tool === 'atem' || tool === 'fermate') add({ tool, word })
      draw()
    }
    const rub = (mark: Mark | undefined) => {
      if (mark) marks = marks.filter((m) => m !== mark)
      hint.textContent = mark ? 'Rubbed out.' : 'No pencil mark there.'
      draw()
    }

    // As in Find the place: pointer taps go through the targets and are hit-tested against the
    // map; a keyboard "click" lands on the focused target.
    figure.addEventListener('click', (event) => {
      if (checked) return
      if ((event.target as Element).closest('.mark-drill-target')) return
      if (!tool) {
        hint.textContent = 'Pick a tool first.'
        return
      }
      const point = scorePoint(image, map.viewBox, event)
      if (!point) return
      if (tool === 'radieren') return rub(markNear(map, marks, point))
      const bar = barAt(map, ...point)
      if (!bar) return
      if (tool === 'atem' || tool === 'fermate') {
        const word = wordAt(map, bar, point[0], tool)
        if (word !== undefined) onWord(word)
      } else onBar(bar)
    })

    /** Redraws the marks and the current tool's keyboard targets, keeping the focused one. */
    function draw(outcome?: MarkCheck) {
      const focused = (doc.activeElement as HTMLElement | null)?.dataset?.target
      layer.replaceChildren()
      const wrong = new Set(outcome?.extra.map(markKey))
      for (const m of marks) drawMark(layer, m, outcome ? (wrong.has(markKey(m)) ? 'wrong' : 'right') : 'pencil')
      if (outcome) {
        for (const { task, done } of outcome.tasks) {
          if (done) continue
          // A mark still missing is drawn in; one that should have gone is shown as wrong.
          if (task.erase) layer.querySelector(`[data-mark="${markKey(task.mark)}"]`)?.setAttribute('class', 'mark-drill-mark is-wrong')
          else drawMark(layer, task.mark, 'missing')
        }
        for (const m of outcome.lost) drawMark(layer, m, 'missing')
      }
      if (cutFrom) {
        const [x, y, w, h] = cutFrom.staff
        layer.append(shape('rect', { x, y, width: w, height: h, class: 'mark-drill-cut-start' }))
      }

      targets.replaceChildren()
      if (outcome) return
      const target = (key: string, label: string, box: Box, onClick: () => void) => {
        const b = button('place-drill-bar mark-drill-target', '', onClick)
        b.dataset.target = key
        b.setAttribute('aria-label', label)
        placeOver(b, box, map.viewBox)
        targets.append(b)
      }
      if (tool === 'radieren') {
        for (const m of marks) target(markKey(m), `Pencil mark: ${m.tool === 'strich' ? 'cut' : describeMark(map, m).replace(/ (from|in) bar .*/, '')}`, markBoxes(map, m)[0], () => rub(m))
      } else if (tool === 'atem' || tool === 'fermate') {
        const seen = new Set<Bar['box'][1]>()
        for (const bar of map.bars) {
          if (seen.has(bar.box[1])) continue
          seen.add(bar.box[1])
          for (const { word, syllable, box } of wordRegions(map, bar, tool)) {
            // One target per word: where its breath goes after, or its fermata on.
            if (syllable === (tool === 'atem' ? map.words[word].notes.length - 1 : 0)) target(`w${word}`, map.words[word].text, box, () => onWord(word))
          }
        }
      } else if (tool) {
        map.bars.forEach((bar, i) => target(bar.id, `Bar position ${i + 1} of ${map.bars.length}`, bar.box, () => onBar(bar)))
      }
      const again = focused && [...targets.querySelectorAll<HTMLElement>('[data-target]')].find((t) => t.dataset.target === focused)
      if (again) again.focus({ preventScroll: true })
      else if (focused) toolButtons.find((b) => b.dataset.tool === tool)?.focus({ preventScroll: true })
    }

    function judge() {
      if (checked) return
      checked = true
      cutFrom = undefined
      const responseMs = turn!.finish()
      const outcome = checkMarks(question, marks)
      const answer: MarkAnswer = { question, marks, correct: outcome.correct, responseMs }
      answers.push(answer)
      record(answer)
      draw(outcome)
      figure.dataset.outcome = outcome.correct ? 'correct' : 'wrong'
      card.querySelector('.place-drill-said')?.remove()

      const result = el('div', 'mark-drill-result')
      result.setAttribute('role', 'status')
      if (!outcome.correct) result.append(writtenInstruction(doc, question.text), el('p', 'mark-drill-meaning', question.en))
      const list = el('ul', 'mark-drill-verdicts')
      const line = (ok: boolean, text: string) => list.append(el('li', ok ? 'is-right' : 'is-wrong', `${ok ? '✓' : '✗'} ${text}`))
      for (const { task, done } of outcome.tasks) {
        const what = describeMark(map, task.mark)
        line(done, task.erase ? (done ? `Rubbed out: ${what}` : `Still there: ${what}`) : done ? what : `Missing: ${what}`)
      }
      for (const m of outcome.extra) line(false, `Not asked for: ${describeMark(map, m)}`)
      for (const m of outcome.lost) line(false, `Should have stayed: ${describeMark(map, m)}`)
      result.append(list)

      hint.remove()
      toolbar.remove()
      check.replaceWith(result, readBack(question))
    }
  }

  /** After marking: the learner confirms the change aloud, then compares with a model. */
  function readBack(question: MarkQuestion) {
    const asked = index
    const box = el('div', 'mark-drill-readback')
    const compare = button('place-drill-continue', 'Compare', () => {
      const model = el('p', 'mark-drill-model', question.readBack)
      model.lang = 'de'
      const next = button('place-drill-continue', 'Continue', () => {
        if (asked !== index) return
        index++
        show()
      })
      compare.replaceWith(model, next)
      next.focus()
      void Promise.resolve(say(question.readBack)).catch(() => undefined)
    })
    box.append(el('p', 'mark-drill-prompt', 'Now read it back to the conductor, out loud and in German.'), compare)
    // Focus follows Check, which has just gone.
    queueMicrotask(() => compare.isConnected && compare.focus())
    return box
  }

  function record({ question, marks, correct, responseMs }: MarkAnswer) {
    if (!opts.repo) return
    const first = question.tasks[0].mark
    const barId = first.tool === 'strich' ? first.from : 'word' in first ? map.bars.find((b) => b.n === map.words[first.word].bars[0])!.id : first.bar
    const attempt: NewAttempt = {
      itemId: placeItemId(opts.score.id, barId),
      exerciseType: `${MARK_IT_IN_EXERCISE}:${question.kind}`,
      correct,
      answer: marks.map(markKey).join(' '),
      responseMs,
      at: clock(),
    }
    // A failed write must not stop the drill.
    opts.repo.addAttempt(attempt).catch(() => undefined)
  }

  function finish() {
    progress.textContent = `${questions.length} of ${questions.length} instructions`
    setLessonProgress({ done: questions.length, total: questions.length })
    root.dataset.complete = 'true'
    const correct = answers.filter((a) => a.correct).length
    const average = answers.reduce((sum, a) => sum + a.responseMs, 0) / answers.length
    const done = el('p', 'place-drill-done session-end-result', drillResultText(correct, answers.length, average))
    done.tabIndex = -1
    const review = renderDrillReview(
      doc,
      answers.map(({ question, marks, correct }) => ({
        de: question.text,
        en: question.en,
        correct,
        note: marks.length ? `Your score had: ${marks.map((m) => describeMark(map, m)).join('; ')}` : 'Your score had no pencil marks',
        play: () => void say(question.text),
      })),
      'instructions',
    )
    card.replaceChildren(el('h3', 'session-end-title', 'Drill complete'), done, review)
    done.focus()
    opts.onComplete?.(answers)
  }

  /** An element of the marks layer. */
  function shape(tag: string, attrs: Record<string, string | number>, text?: string) {
    const node = doc.createElementNS(SVG_NS, tag)
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value))
    if (text !== undefined) node.textContent = text
    return node
  }

  /** Draws a mark as a singer pencils it: a bracketed cut (Vi- … -de), a comma, a fermata, a dynamic. */
  function drawMark(layer: Element, m: Mark, state: 'pencil' | 'right' | 'wrong' | 'missing') {
    const group = shape('g', { class: `mark-drill-mark is-${state}`, 'data-mark': markKey(m) })
    const boxes = markBoxes(map, m)
    boxes.forEach(([x, y, w, h], i) => {
      if (m.tool === 'strich') {
        const line = y + 8
        const [first, last] = [i === 0, i === boxes.length - 1]
        group.append(
          shape('rect', { x, y: line, width: w, height: h - 8, class: 'mark-drill-cut' }),
          shape('path', { d: `${first ? `M${x} ${line + 26}V${line}` : `M${x} ${line}`}H${x + w}${last ? `V${line + 26}` : ''}` }),
        )
        if (first) group.append(shape('text', { x: x + 8, y: line + 28 }, 'Vi-'))
        if (last) group.append(shape('text', { x: x + w - 8, y: line + 28, 'text-anchor': 'end' }, '-de'))
      } else if (m.tool === 'atem') {
        group.append(shape('path', { d: `M${x + 2} ${y + 34}Q${x + 11} ${y + 24} ${x + 10} ${y + 17}A8 8 0 1 1 ${x + 18} ${y + 8}Q${x + 19} ${y + 24} ${x + 2} ${y + 34}Z`, class: 'mark-drill-breath' }))
      } else if (m.tool === 'fermate') {
        group.append(
          shape('path', { d: `M${x} ${y + h}a${w / 2} ${h} 0 0 1 ${w} 0` }),
          shape('circle', { cx: x + w / 2, cy: y + h - 5, r: 4, class: 'mark-drill-dot' }),
        )
      } else {
        const sign = m.tool === 'cresc' ? 'cresc.' : m.tool === 'dim' ? 'dim.' : m.tool
        group.append(shape('text', { x, y: y + h - 8, class: 'mark-drill-dynamic' }, sign))
      }
    })
    layer.append(group)
  }

  show()
  return {
    root,
    questions,
    answers: () => answers,
    destroy() {
      turn?.stop()
      try {
        stopSaying()
      } catch {
        // Nothing to stop.
      }
    },
  }
}
