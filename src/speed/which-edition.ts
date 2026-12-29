/**
 * "Which edition?" drill (Speed mode, #46): the conductor's edition counts differently, so the
 * place they name isn't in the learner's excerpt. The learner picks the reply that sorts it out:
 * asking for the text when the bar number is all they were given, or, when the conductor also
 * names a word or a rehearsal mark that both editions have, saying which bar that is in theirs.
 */
import type { ScoreExcerpt } from '../content/schema'
import { shuffle } from '../learn/choice-options'
import { renderMultipleChoice } from '../learn/first-exposure'
import type { LearnerRepository, NewAttempt } from '../learner/repository'
import type { ScoreMap } from '../score/map'
import { placeOver, scoreImage } from '../score/view'
import { setLessonProgress } from '../shell/lesson'
import { conductorTurn, writtenInstruction, type ConductorTurn } from './conductor-turn'
import { drillResultText, renderDrillReview } from './drill-review'
import { buildPlaceQuestions, isAuftakt, markName, placeItemId, speakInstruction, type LoadedExcerpt } from './find-the-place'

/** Prefix of the `exerciseType` of the attempts the drill stores: `which-edition:<kind>`. */
export const WHICH_EDITION_EXERCISE = 'which-edition'

/** Questions in a drill unless `count` says otherwise. */
export const WHICH_EDITION_COUNT = 6

/** `ask`: nothing says where it is, so ask. `reconcile`: work out the bar in your own edition. */
export type EditionKind = 'ask' | 'reconcile'

export interface EditionReply {
  de: string
  en: string
  /** Why it doesn't help, shown when it is chosen; absent on the right reply. */
  why?: string
}

export interface EditionQuestion {
  kind: EditionKind
  /** What the conductor says, and its meaning. */
  text: string
  en: string
  /** The place the conductor names that this excerpt doesn't have, e.g. `Takt 117`. */
  missing: string
  /** `id` of the bar they mean, in this excerpt. */
  barId: string
  answer: EditionReply
  /** The replies offered, the answer included, in the order shown. */
  replies: readonly EditionReply[]
}

const OTHER_EDITION = { de: 'Entschuldigung, ich habe eine andere Ausgabe.', en: 'Sorry, I have a different edition.' }

/** Ways to ask for a place both editions share: the text. */
const ASKING: readonly { de: string; en: string }[] = [
  { de: 'Bei welchem Wort ist das?', en: 'Which word is that at?' },
  { de: 'Welcher Text ist da?', en: 'What’s the text there?' },
  { de: 'Wie heißt der Text an der Stelle?', en: 'What are the words at that point?' },
]

const inMyScore = (n: string) => ({ de: `Bei mir ist das Takt ${n}.`, en: `In my score that’s bar ${n}.` })

/** The conductor's bar numbers run this far ahead of the excerpt's. */
const OFFSET_MIN = 100
const OFFSET_RANGE = 80

/** `Buchstabe A` → `letter A`, `Ziffer 12` → `figure 12`. */
const markNameEn = (name: string) => name.replace('Buchstabe', 'letter').replace('Ziffer', 'figure')

/** Rehearsal figures and letters the excerpt doesn't have: of the other sort where it can be. */
function foreignMarks(map: ScoreMap): string[] {
  const own = new Set(map.rehearsalMarks.map((m) => m.label))
  const letters = [...'CDEFGHKLM'].filter((l) => !own.has(l))
  const figures = Array.from({ length: 20 }, (_, i) => String(i + 21)).filter((f) => !own.has(f))
  const usesFigures = [...own].some((l) => /^\d+$/.test(l))
  return (usesFigures ? letters : figures).map(markName)
}

/** The places both editions share, as the conductor adds them (`bei „Licht“`), with their bars. */
function sharedAnchors(map: ScoreMap): { de: string; en: string; barId: string }[] {
  const { word, rehearsal } = buildPlaceQuestions(map)
  const auftakt = isAuftakt(map, 0) ? map.bars[0].id : undefined
  const EN: [RegExp, string][] = [
    [/^Einen Takt/, 'one bar'],
    [/^Zwei Takte/, 'two bars'],
    [/^Drei Takte/, 'three bars'],
    [/ nach /, ' after '],
    [/ vor /, ' before '],
  ]
  return [
    ...word.filter((q) => q.barId !== auftakt).map((q) => ({ de: q.text.replace(/^Bei/, 'bei'), en: q.text.replace(/^Bei „(.*)“$/, 'at “$1”'), barId: q.barId })),
    ...rehearsal.map((q) => ({
      // `Buchstabe A` itself needs a preposition; `Zwei Takte nach …` only its small letter.
      de: /^(Buchstabe|Ziffer)/.test(q.text) ? `bei ${q.text}` : q.text.replace(/^./, (c) => c.toLowerCase()),
      en: /^(Buchstabe|Ziffer)/.test(q.text) ? `at ${markNameEn(q.text)}` : markNameEn(EN.reduce((s, [from, to]) => s.replace(from, to), q.text)),
      barId: q.barId,
    })),
  ]
}

/**
 * Picks `count` questions, half of each kind, in a random order. Every question has its own
 * conductor's numbering, so a bar worked out in one can't be used to guess another.
 */
export function pickEditionQuestions(map: ScoreMap, count = WHICH_EDITION_COUNT, random: () => number = Math.random): EditionQuestion[] {
  const bars = map.bars.slice(isAuftakt(map, 0) ? 1 : 0)
  // The wrong bars offered need at least two others.
  if (bars.length < 3) return []
  const highest = Math.max(...bars.map((b) => Number(b.n) || 0))
  const offsets = shuffle(Array.from({ length: OFFSET_RANGE }, (_, i) => highest + OFFSET_MIN + i), random)
  const foreign = shuffle(foreignMarks(map), random)
  // One anchor a bar, so the bar asked for changes each time.
  const anchors = shuffle(sharedAnchors(map), random).filter((a, i, all) => all.findIndex((b) => b.barId === a.barId) === i)
  const targets = shuffle(bars, random)
  const kinds = shuffle(Array.from({ length: count }, (_, i): EditionKind => (i % 2 ? 'reconcile' : 'ask')), random)

  const questions: EditionQuestion[] = []
  let asked = 0
  for (const kind of kinds) {
    const anchor = kind === 'reconcile' ? anchors.pop() : undefined
    if (kind === 'reconcile' && !anchor) continue
    const bar = anchor ? bars.find((b) => b.id === anchor.barId)! : targets[asked % targets.length]
    // Every third question or so names a rehearsal mark from the other edition instead of a bar,
    // unless the anchor is a rehearsal mark: an edition wouldn't mix letters and figures.
    const mark = random() < 0.35 && !/Buchstabe|Ziffer/.test(anchor?.de ?? '') ? foreign.pop() : undefined
    const missing = mark ?? `Takt ${offsets.pop()! + bars.indexOf(bar)}`
    const missingEn = mark ? markNameEn(mark) : missing.replace('Takt', 'bar')
    const where = anchor ? { de: `, ${anchor.de}`, en: `, ${anchor.en}` } : { de: '', en: '' }

    const near = shuffle(bars.filter((b) => b !== bar), random).sort((a, b) => Math.abs(bars.indexOf(a) - bars.indexOf(bar)) - Math.abs(bars.indexOf(b) - bars.indexOf(bar)))
    const agree: EditionReply = {
      de: `Ja, ${missing}, ich hab’s.`,
      en: `Yes, ${missingEn}, I’ve got it.`,
      why: `Your score has no ${missingEn}, so you haven’t got it yet.`,
    }
    // The replies open alike, so only the part that matters tells them apart.
    const sorry = (r: { de: string; en: string }) => ({ de: `${OTHER_EDITION.de} ${r.de}`, en: `${OTHER_EDITION.en} ${r.en}` })
    let answer: EditionReply
    let wrong: EditionReply[]
    if (anchor) {
      answer = sorry(inMyScore(bar.n))
      wrong = [
        ...near.slice(0, 2).map((b) => ({ ...sorry(inMyScore(b.n)), why: `The place is in bar ${bar.n} of your score, not bar ${b.n}.` })),
        agree,
      ]
    } else {
      answer = sorry(ASKING[asked % ASKING.length])
      wrong = [
        agree,
        { ...sorry(inMyScore(targets[(asked + 1) % targets.length].n)), why: 'That’s a guess: nothing the conductor said tells you which bar it is.' },
        {
          ...sorry({ de: `${missing} gibt es bei mir nicht.`, en: `There’s no ${missingEn} in my score.` }),
          why: 'True, but it leaves the conductor to work out what you need. Ask for the text.',
        },
      ]
      asked++
    }
    questions.push({
      kind,
      text: mark ? `Noch einmal ab ${missing}${where.de}, bitte.` : `Wir fangen bei ${missing} an${where.de}.`,
      en: mark ? `Once more from ${missingEn}${where.en}, please.` : `We’ll start at ${missingEn}${where.en}.`,
      missing,
      barId: bar.id,
      answer,
      replies: shuffle([answer, ...wrong], random),
    })
  }
  return questions
}

export interface EditionAnswer {
  question: EditionQuestion
  reply: EditionReply
  correct: boolean
  /** Milliseconds from the score appearing to the reply. */
  responseMs: number
}

export interface WhichEditionOptions {
  score: ScoreExcerpt
  excerpt: LoadedExcerpt
  /** The questions, in order; defaults to `pickEditionQuestions(map, undefined, random)`. */
  questions?: readonly EditionQuestion[]
  /** Says something in German; resolves `false` if it couldn't be heard. Defaults to speech synthesis. */
  say?: (text: string) => Promise<boolean | void> | boolean | void
  stopSaying?: () => void
  /** Each reply is stored as an attempt on the bar the conductor meant. */
  repo?: Pick<LearnerRepository, 'addAttempt'>
  onComplete?: (answers: readonly EditionAnswer[]) => void
  random?: () => number
  now?: () => number
  clock?: () => number
}

export interface WhichEditionDrill {
  root: HTMLElement
  questions: readonly EditionQuestion[]
  answers(): readonly EditionAnswer[]
  destroy(): void
}

/**
 * Renders the drill. The conductor's line plays, then the excerpt and four German replies
 * appear and the timer starts. A right reply moves on; after a wrong one the drill shows what
 * was said, why the reply doesn't help and (for `reconcile`) the bar, until Continue.
 */
export function renderWhichEditionDrill(container: HTMLElement, opts: WhichEditionOptions): WhichEditionDrill {
  const { map, svg } = opts.excerpt
  const questions = opts.questions ?? pickEditionQuestions(map, undefined, opts.random)
  if (questions.length === 0) throw new Error('A which-edition drill needs at least one question')
  const now = opts.now ?? (() => performance.now())
  const clock = opts.clock ?? Date.now
  const say = opts.say ?? ((text: string) => speakInstruction(text))
  const stopSaying = opts.stopSaying ?? (() => globalThis.speechSynthesis?.cancel())
  const answers: EditionAnswer[] = []

  const doc = container.ownerDocument
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
    const node = doc.createElement(tag)
    node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }

  const root = el('div', 'place-drill edition-drill')
  const progress = el('p', 'place-drill-progress activity-progress')
  const card = el('div', 'place-drill-card')
  const status = el('p', 'visually-hidden')
  status.setAttribute('role', 'status')
  root.append(progress, card, status)
  container.append(root)

  let index = 0
  let turn: ConductorTurn | undefined

  function show() {
    turn?.stop()
    const question = questions[index]
    if (!question) return finish()
    progress.textContent = `Question ${index + 1} of ${questions.length}`
    setLessonProgress({ done: index, total: questions.length })
    turn = conductorTurn({ card, text: question.text, play: () => say(question.text), now, onReveal: () => reveal(question) })
  }

  function reveal(question: EditionQuestion) {
    const asked = index
    const figure = el('div', 'place-drill-score')
    figure.append(scoreImage(doc, svg, opts.score.title))
    card.append(el('p', 'edition-drill-yours', 'Your vocal score'), figure)
    const choice = renderMultipleChoice(card, {
      options: question.replies.map((r) => r.de),
      answer: question.answer.de,
      label: 'What do you say?',
      lang: 'de',
      onResult: ({ input }) => {
        const responseMs = turn!.finish()
        const reply = question.replies.find((r) => r.de === input)!
        const correct = reply === question.answer
        const answer: EditionAnswer = { question, reply, correct, responseMs }
        answers.push(answer)
        record(answer)
        if (correct) {
          const said = doc.createElement('span')
          said.lang = 'de'
          said.textContent = question.answer.de
          status.replaceChildren('Correct: ', said)
          index++
          show()
          return
        }
        status.textContent = ''
        card.querySelector('.place-drill-said')?.remove()
        if (question.kind === 'reconcile') {
          const mark = el('div', 'place-drill-highlight place-drill-answer')
          placeOver(mark, map.bars.find((b) => b.id === question.barId)!.box, map.viewBox)
          figure.append(mark)
        }
        const why = el('div', 'edition-drill-why')
        why.append(
          el('p', 'edition-drill-reason', reply.why),
          writtenInstruction(doc, question.text),
          el('p', 'edition-drill-meaning', question.en),
          el('p', 'edition-drill-meaning', `The reply means: ${question.answer.en}`),
        )
        const next = el('button', 'place-drill-continue', 'Continue')
        next.type = 'button'
        next.addEventListener('click', () => {
          if (asked !== index) return
          index++
          show()
        })
        card.append(why, next)
        next.focus()
      },
    })
    choice.buttons[0]?.focus({ preventScroll: true })
  }

  function record({ question, reply, correct, responseMs }: EditionAnswer) {
    if (!opts.repo) return
    const attempt: NewAttempt = {
      itemId: placeItemId(opts.score.id, question.barId),
      exerciseType: `${WHICH_EDITION_EXERCISE}:${question.kind}`,
      correct,
      answer: reply.de,
      responseMs,
      at: clock(),
    }
    // A failed write must not stop the drill.
    opts.repo.addAttempt(attempt).catch(() => undefined)
  }

  function finish() {
    progress.textContent = `${questions.length} of ${questions.length} questions`
    setLessonProgress({ done: questions.length, total: questions.length })
    root.dataset.complete = 'true'
    const correct = answers.filter((a) => a.correct).length
    const average = answers.reduce((sum, a) => sum + a.responseMs, 0) / answers.length
    const done = el('p', 'place-drill-done session-end-result', drillResultText(correct, answers.length, average))
    done.tabIndex = -1
    // The reply is what's worth keeping, so the review lists (and says) that.
    const review = renderDrillReview(
      doc,
      answers.map(({ question, reply, correct }) => ({
        de: question.answer.de,
        en: `${question.answer.en} (In reply to: ${question.en})`,
        correct,
        note: `You said: ${reply.de}`,
        play: () => void say(question.answer.de),
      })),
      'replies',
    )
    card.replaceChildren(el('h3', 'session-end-title', 'Drill complete'), done, review)
    done.focus()
    opts.onComplete?.(answers)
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
