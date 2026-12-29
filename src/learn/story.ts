/**
 * Story reader (Learn mode, comprehension): the learner reads a short story, taps any word to
 * see it in English, then answers its questions in their own words. Short-answer questions
 * are graded by the shared typed rules (`gradeTypedAnswer`); in-depth (`open`) questions are
 * compared with the model answers and graded by the learner. There is no automatic grammar
 * feedback (decided in #3).
 */
import { paragraphSentences, storySentenceAudioId } from '../content/scenes'
import { MODEL_ANSWERS, type Story, type StoryQuestion, type VocabItem } from '../content/schema'
import { SELF_GRADES, type PlayPrompt, type SelfGrade } from './conversation'
import { ordinalMatcher } from './ordinal'
import { renderTypedAnswer, type TypedAnswerResult } from './typed-answer'
import { setLessonProgress } from '../shell/lesson'

/** One answer to a story question. `index` is the question's position in the story, from 0. */
export type StoryAnswer =
  | { kind: 'short'; story: Story; index: number; question: StoryQuestion; result: TypedAnswerResult }
  | { kind: 'open'; story: Story; index: number; question: StoryQuestion; text: string; grade: SelfGrade; responseMs: number }

/** Shown in the gloss line for a word with no English in the story's glossary or the vocab. */
export const NO_GLOSS = 'No translation for this word yet.'
export const GLOSS_HINT = 'Tap a word to see it in English.'

/** A run of story text: a word (which can be tapped) or what lies between words. */
export interface StoryToken {
  text: string
  word: boolean
}

/** Splits text into words (letters, joined by inner hyphens) and the spaces, digits and punctuation between them. */
export function storyTokens(text: string): StoryToken[] {
  const tokens: StoryToken[] = []
  let last = 0
  for (const match of text.matchAll(/\p{L}+(?:-\p{L}+)*/gu)) {
    if (match.index > last) tokens.push({ text: text.slice(last, match.index), word: false })
    tokens.push({ text: match[0], word: true })
    last = match.index + match[0].length
  }
  if (last < text.length) tokens.push({ text: text.slice(last), word: false })
  return tokens
}

const glossKey = (word: string) => word.normalize('NFC').toLowerCase()

/**
 * Looks up a tapped word: the story's own glossary first (the meaning it has in this text),
 * then any vocab item whose German is that word (ignoring case and a leading `sich`). The
 * vocab's first English meaning is used.
 */
export function createGlossary(vocab: readonly Pick<VocabItem, 'de' | 'en'>[]): (story: Story, word: string) => string | undefined {
  const fromVocab = new Map<string, string>()
  for (const item of vocab) {
    const de = glossKey(item.de.trim())
    for (const form of [de, de.replace(/^sich\s+/, '')]) {
      if (!fromVocab.has(form)) fromVocab.set(form, item.en[0])
    }
  }
  return (story, word) => {
    const key = glossKey(word)
    return story.glossary?.[key] ?? fromVocab.get(key)
  }
}

export interface StoryLessonOptions {
  /** The lesson's stories, read in order. */
  stories: readonly Story[]
  /** English for a tapped word, or `undefined` if there is none. */
  gloss: (story: Story, word: string) => string | undefined
  /** Plays a story's audio (or speaks its text); without it there are no play buttons. */
  playStory?: PlayPrompt
  /** Called once per question, when it is answered (short) or self-graded (open). */
  onAnswer?: (answer: StoryAnswer) => void
  /** Called once, after the last question of the last story. */
  onComplete?: () => void
  /** Clock, injectable for tests. */
  now?: () => number
}

export interface StoryLesson {
  root: HTMLElement
}

/** Checks every open question has enough model answers to compare with. */
function assertStory(story: Story): void {
  story.questions.forEach((q, i) => {
    if (q.kind === 'open' && q.answers.length < MODEL_ANSWERS.min) {
      throw new Error(`Story ${story.id} question ${i + 1} needs at least ${MODEL_ANSWERS.min} model answers`)
    }
  })
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag)
  if (className) e.className = className
  if (text !== undefined) e.textContent = text
  return e
}

const button = (className: string, text: string): HTMLButtonElement => {
  const b = el('button', className, text)
  b.type = 'button'
  return b
}

let nextFieldId = 0

/**
 * Renders a story lesson into `container`. Each story shows its title and text, with every
 * word a button: tapping one shows its English in the gloss line below (announced to screen
 * readers). Only one word is in the tab order; the arrow keys, Home and End move between
 * words. With audio, a small button before each sentence plays that sentence alone. The questions follow one at a time under the text, which stays on screen:
 *
 * - **Short:** a typed answer graded by the shared rules; once answered (or revealed with
 *   "I don't know"), Continue moves on.
 * - **Open:** the learner writes a full answer and taps Compare; their answer is shown above
 *   the model answers, and they grade it Missed, Understood or Natural, which moves on.
 *
 * After the last question of the last story, the lesson ends.
 */
export function renderStoryLesson(container: HTMLElement, opts: StoryLessonOptions): StoryLesson {
  if (opts.stories.length === 0) throw new Error('A story lesson needs at least one story')
  opts.stories.forEach(assertStory)
  const now = opts.now ?? (() => performance.now())

  const root = el('div', 'flashcards story')
  container.append(root)
  showStory(0)
  return { root }

  function showStory(storyIndex: number) {
    const story = opts.stories[storyIndex]
    root.dataset.storyId = story.id
    root.dataset.phase = 'read'

    const title = el('h3', 'story-title', story.title)
    title.lang = 'de'
    title.tabIndex = -1
    const progress = el('p', 'flashcards-progress', `Story ${storyIndex + 1} of ${opts.stories.length}`)

    const text = el('div', 'story-text')
    text.lang = 'de'
    const words: HTMLButtonElement[] = []
    const gloss = el('p', 'story-gloss', GLOSS_HINT)
    gloss.setAttribute('role', 'status')
    let sentenceCount = 0
    for (const paragraph of story.paragraphs) {
      const p = el('p')
      for (const [i, sentence] of paragraphSentences(paragraph).entries()) {
        if (i > 0) p.append(' ')
        // The button stays with the first word: a no-break space joins them.
        if (opts.playStory) p.append(sentenceButton(sentence, sentenceCount), '\u00a0')
        sentenceCount++
        const tokens = storyTokens(sentence)
        // Punctuation touching a word (an opening „ before it, a , . ! or “ after it) goes in one
        // no-wrap unit with the word's button, so a line never breaks between them.
        let opening = ''
        for (let i = 0; i < tokens.length; i++) {
          const token = tokens[i]
          if (!token.word) {
            opening = /\S*$/.exec(token.text)![0]
            p.append(token.text.slice(0, token.text.length - opening.length))
            continue
          }
          const next = tokens[i + 1]
          const closing = next && !next.word ? /^\S*/.exec(next.text)![0] : ''
          if (next && closing) tokens[i + 1] = { text: next.text.slice(closing.length), word: false }
          const w = button('story-word', token.text)
          w.tabIndex = words.length === 0 ? 0 : -1
          w.addEventListener('click', () => {
            for (const other of words) {
              other.removeAttribute('aria-current')
              other.tabIndex = -1
            }
            w.setAttribute('aria-current', 'true')
            w.tabIndex = 0
            const english = opts.gloss(story, token.text)
            const de = el('strong', undefined, token.text)
            de.lang = 'de'
            gloss.replaceChildren(de, english === undefined ? `: ${NO_GLOSS}` : `: ${english}`)
            gloss.dataset.word = token.text
          })
          words.push(w)
          if (opening || closing) {
            const unit = el('span', 'story-unit')
            unit.append(opening, w, closing)
            p.append(unit)
          } else {
            p.append(w)
          }
          opening = ''
        }
        if (opening) p.append(opening)
      }
      text.append(p)
    }
    // Roving focus: one word in the tab order, arrow keys move between them.
    text.addEventListener('keydown', (e) => {
      const i = words.indexOf(e.target as HTMLButtonElement)
      if (i < 0) return
      const to =
        e.key === 'ArrowRight' || e.key === 'ArrowDown' ? Math.min(i + 1, words.length - 1)
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? Math.max(i - 1, 0)
        : e.key === 'Home' ? 0
        : e.key === 'End' ? words.length - 1
        : undefined
      if (to === undefined) return
      e.preventDefault()
      words[i].tabIndex = -1
      words[to].tabIndex = 0
      words[to].focus()
    })

    const children: HTMLElement[] = [progress, title]
    const playStory = opts.playStory
    if (playStory) {
      const listen = button('flashcards-listen story-listen', 'Listen')
      listen.addEventListener('click', () => {
        playStory.stop?.()
        void playStory({ audioId: story.audioId, text: story.paragraphs.join(' ') }).catch(() => undefined)
      })
      children.push(listen)
    }
    const questions = el('div', 'flashcards-card story-question')
    children.push(text, gloss, questions)
    root.replaceChildren(...children)
    title.focus()

    ask(0)

    /** Plays one sentence on its own (#241), stopping whatever was playing. */
    function sentenceButton(sentence: string, index: number): HTMLButtonElement {
      const b = button('story-play', '▶')
      b.lang = 'en'
      b.setAttribute('aria-label', `Play sentence ${index + 1}`)
      b.addEventListener('click', () => {
        opts.playStory?.stop?.()
        void opts.playStory?.({ audioId: storySentenceAudioId(story.id, index), text: sentence }).catch(() => undefined)
      })
      return b
    }

    function ask(index: number) {
      const question = story.questions[index]
      root.dataset.phase = 'question'
      root.dataset.question = String(index + 1)
      root.dataset.reportCardId = `${story.id}#q${index + 1}`
      root.dataset.reportPrompt = question.prompt
      const count = el('p', 'flashcards-progress activity-progress', `Question ${index + 1} of ${story.questions.length}`)
      setLessonProgress({ done: index, total: story.questions.length })
      questions.replaceChildren(count)
      const next = () => {
        if (index + 1 < story.questions.length) {
          // Same story: let the clip keep playing while the learner answers.
          ask(index + 1)
          questions.querySelector<HTMLElement>('input, textarea')?.focus()
        } else {
          playStory?.stop?.()
          if (storyIndex + 1 < opts.stories.length) showStory(storyIndex + 1)
          else finish()
        }
      }
      if (question.kind === 'short') askShort(question, index, next)
      else askOpen(question, index, next)
    }

    function askShort(question: StoryQuestion, index: number, next: () => void) {
      renderTypedAnswer(questions, {
        accepted: question.answers,
        label: question.prompt,
        ...(question.ordinal && { matcher: ordinalMatcher(question.ordinal) }),
        onResult: (result) => {
          opts.onAnswer?.({ kind: 'short', story, index, question, result })
          const cont = button('flashcards-continue', 'Continue')
          cont.addEventListener('click', next, { once: true })
          questions.append(cont)
          cont.focus()
        },
      })
    }

    function askOpen(question: StoryQuestion, index: number, next: () => void) {
      const started = now()
      const form = el('form', 'story-open')
      const id = `story-answer-${++nextFieldId}`
      const label = el('label', undefined, question.prompt)
      label.htmlFor = id
      const hint = el('p', 'story-open-hint', 'Answer in a full sentence, then compare it with the model answers.')
      hint.id = `${id}-hint`
      const field = el('textarea')
      field.id = id
      field.rows = 3
      field.setAttribute('aria-describedby', hint.id)
      field.setAttribute('autocapitalize', 'sentences')
      const compare = el('button', 'conversation-send story-compare', 'Compare')
      compare.type = 'submit'
      form.append(label, hint, field, compare)
      questions.append(form)

      form.addEventListener('submit', (e) => {
        e.preventDefault()
        const text = field.value.trim()
        if (!text) {
          field.focus()
          return
        }
        review(question, index, text, Math.max(0, now() - started), next)
      })
    }

    function review(question: StoryQuestion, index: number, text: string, responseMs: number, next: () => void) {
      root.dataset.phase = 'grade'
      const prompt = el('p', 'story-prompt', question.prompt)
      const yours = el('div', 'conversation-yours story-yours')
      // Focused after Compare, so a screen reader reads on through the comparison.
      yours.tabIndex = -1
      yours.append(el('p', undefined, 'You wrote:'), el('p', 'conversation-your-text', text))
      const modelsLabel = el('p', undefined, 'Model answers:')
      const models = el('ul', 'conversation-models')
      for (const answer of question.answers) models.append(el('li', undefined, answer))

      const grades = el('fieldset', 'multiple-choice conversation-grades')
      grades.append(el('legend', undefined, 'How did you do?'))
      let graded = false
      const gradeButtons = SELF_GRADES.map(({ grade, label }) => {
        const b = button('multiple-choice-option conversation-grade', label)
        b.dataset.grade = grade
        b.addEventListener('click', () => {
          if (graded) return
          graded = true
          for (const other of gradeButtons) other.setAttribute('aria-disabled', 'true')
          b.dataset.chosen = 'true'
          opts.onAnswer?.({ kind: 'open', story, index, question, text, grade, responseMs })
          next()
        })
        return b
      })
      grades.append(...gradeButtons)
      const count = questions.querySelector('.flashcards-progress')!
      questions.replaceChildren(count, prompt, yours, modelsLabel, models, grades)
      yours.focus()
    }
  }

  function finish() {
    root.dataset.phase = 'done'
    root.dataset.complete = 'true'
    delete root.dataset.reportCardId
    delete root.dataset.reportPrompt
    const done = el('p', 'flashcards-done', 'Story complete.')
    done.tabIndex = -1
    root.append(done)
    done.focus()
    opts.onComplete?.()
  }
}
