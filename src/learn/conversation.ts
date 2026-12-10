/**
 * Conversation trees (Speed mode): a KBB or colleague prompt plays as audio with its text,
 * the learner replies in their own words, typed or recorded, then compares their reply with
 * the model answers and grades it themselves. Where replies are authored, the learner's
 * choice of reply picks the next prompt.
 */
import { speakerLabel, type Cast } from '../content/cast'
import { MODEL_ANSWERS, type AudioClip, type ConversationNode, type Scene } from '../content/schema'
import { contentUrl } from '../content/packs'
import { createGrammarChecker, type GrammarChecker } from './grammar-check'

/** The learner's self-grade for one reply. */
export type SelfGrade = 'missed' | 'understood' | 'natural'

export const SELF_GRADES: readonly { grade: SelfGrade; label: string }[] = [
  { grade: 'missed', label: 'Missed' },
  { grade: 'understood', label: 'Understood' },
  { grade: 'natural', label: 'Natural' },
]

/** What the learner replied: typed text, or a recording. */
export type ConversationReply = { kind: 'typed'; text: string } | { kind: 'spoken'; audio: Blob }

export interface ConversationAnswer {
  node: ConversationNode
  reply: ConversationReply
  grade: SelfGrade
  /** Milliseconds from the end of the prompt audio to the reply being submitted. */
  responseMs: number
}

/**
 * Plays a prompt and resolves when it has finished playing, been stopped, or couldn't be
 * played, so the reply can be timed from the end of the audio. `stop`, if present, stops
 * whatever is playing (before a replay, or when the learner starts recording).
 */
export type PlayPrompt = ((prompt: { audioId?: string; text: string }) => Promise<void>) & { stop?: () => void }

/** Records the learner's spoken reply. */
export interface Recorder {
  /** Starts recording; rejects if the microphone can't be used. */
  start(): Promise<void>
  /** Stops recording and resolves with the recording. */
  stop(): Promise<Blob>
}

export interface PromptPlayerOptions {
  /** The bundle's audio clips. */
  clips: readonly AudioClip[]
  /** App base URL (`import.meta.env.BASE_URL`). */
  base: string
  /**
   * Plays a URL to the end; defaults to an `<audio>` element. Resolves when it ends or is
   * stopped, and rejects if it can't play.
   */
  playUrl?: (url: string) => Promise<void>
  /** Speaks text to the end; the fallback when there is no clip or it can't be played. */
  speak?: (text: string) => Promise<void>
  /** Stops whatever `playUrl` or `speak` is playing; required with a custom `playUrl` or `speak`. */
  stop?: () => void
}

/** Speaks German text with speech synthesis, resolving when it ends (at once if unavailable). */
export function speakGermanToEnd(text: string, synth: SpeechSynthesis | undefined = globalThis.speechSynthesis): Promise<void> {
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return Promise.resolve()
  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'de-DE'
    utterance.onend = () => resolve()
    utterance.onerror = () => resolve()
    synth.cancel()
    synth.speak(utterance)
  })
}

/**
 * A `PlayPrompt` that plays the prompt's clip from the content folder (served from the
 * downloaded audio pack when offline), falling back to speech synthesis when there is no
 * clip or it can't be played.
 */
export function createPromptPlayer(opts: PromptPlayerOptions): PlayPrompt {
  const clips = new Map(opts.clips.map((c) => [c.id, c]))
  let audio: HTMLAudioElement | undefined
  const playUrl =
    opts.playUrl ??
    ((url: string) =>
      new Promise<void>((resolve, reject) => {
        const current = new Audio(url)
        audio = current
        // A clip paused by `stop()` settles too, so the reply timer still starts.
        current.addEventListener('ended', () => resolve(), { once: true })
        current.addEventListener('pause', () => resolve(), { once: true })
        current.addEventListener('error', () => reject(new Error(`Can't play ${url}`)), { once: true })
        current.play().catch(reject)
      }))
  const speak = opts.speak ?? ((text: string) => speakGermanToEnd(text))
  const stop =
    opts.stop ??
    (() => {
      audio?.pause()
      audio = undefined
      globalThis.speechSynthesis?.cancel()
    })
  // Only the latest prompt may fall back to speech: a clip stopped by a newer one may reject.
  let latest = 0
  const play = async ({ audioId, text }: { audioId?: string; text: string }) => {
    const request = ++latest
    stop()
    const clip = audioId ? clips.get(audioId) : undefined
    if (clip) {
      try {
        await playUrl(`${opts.base.replace(/\/?$/, '/')}${contentUrl(clip.file)}`)
        return
      } catch {
        if (request !== latest) return
        // Fall back to speech below.
      }
    }
    await speak(text)
  }
  return Object.assign(play, {
    stop: () => {
      latest++
      stop()
    },
  })
}

/**
 * A `Recorder` using the microphone and `MediaRecorder`, or `undefined` where the browser
 * can't record (the reply is then typed only).
 */
export function createMediaRecorder(): Recorder | undefined {
  if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) return undefined
  let recorder: MediaRecorder | undefined
  let chunks: Blob[] = []
  return {
    async start() {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      chunks = []
      recorder = new MediaRecorder(stream)
      recorder.addEventListener('dataavailable', (e) => chunks.push(e.data))
      recorder.start()
    },
    stop() {
      return new Promise((resolve) => {
        const current = recorder
        if (!current) return resolve(new Blob())
        current.addEventListener(
          'stop',
          () => {
            current.stream.getTracks().forEach((t) => t.stop())
            resolve(new Blob(chunks, { type: current.mimeType }))
          },
          { once: true },
        )
        current.stop()
        recorder = undefined
      })
    },
  }
}

export interface ConversationOptions {
  /** Every node the tree can reach, e.g. the bundle's `conversations`. */
  nodes: readonly ConversationNode[]
  /** Id of the first prompt. */
  startId: string
  /** The cast (`content/cast.json`): a mapped speaker is shown as "Karl · Pförtner". Others show as authored. */
  cast?: Cast
  /** Plays a prompt; defaults to speech synthesis only. */
  playPrompt?: PlayPrompt
  /** Records spoken replies; `undefined` (the default) offers typed replies only. */
  recorder?: Recorder
  /**
   * Plays a prompt's scene (if it has one) into the card before the prompt is asked, resolving
   * when the scene ends. Without it, scenes are not shown.
   */
  playScene?: (scene: Scene, card: HTMLElement) => Promise<unknown>
  /**
   * Checks a typed reply's grammar, offline; defaults to the built-in checker
   * (`createGrammarChecker()`). `null` turns the check off. If it throws, the reply is
   * reviewed without it.
   */
  checkGrammar?: GrammarChecker | null
  /** Called once per prompt, when the learner grades their reply. */
  onAnswer?: (answer: ConversationAnswer) => void
  /** Called once, after the last prompt (one without authored replies) is graded. */
  onComplete?: () => void
  /** Clock, injectable for tests. */
  now?: () => number
  /** Turns a recording into a URL to play it back; defaults to `URL.createObjectURL`. */
  objectUrl?: (blob: Blob) => string
  /** Releases a URL made by `objectUrl`; defaults to `URL.revokeObjectURL`. */
  revokeObjectUrl?: (url: string) => void
}

export interface Conversation {
  root: HTMLElement
  /** Ids of the prompts asked so far, in order. */
  path: string[]
}

/** Checks a node has enough model answers to compare with, and that its branches resolve. */
function assertNode(node: ConversationNode, byId: ReadonlyMap<string, ConversationNode>): void {
  if (node.modelAnswers.length < MODEL_ANSWERS.min) {
    throw new Error(`Conversation node ${node.id} needs at least ${MODEL_ANSWERS.min} model answers`)
  }
  for (const reply of node.replies ?? []) {
    if (!byId.has(reply.next)) throw new Error(`Conversation node ${node.id} branches to unknown node ${reply.next}`)
  }
}

const button = (className: string, text: string): HTMLButtonElement => {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = className
  b.textContent = text
  return b
}

let nextFieldId = 0

/**
 * Renders a conversation into `container`, starting at `startId`. For each prompt: the
 * speaker and German text are shown and the audio plays; the reply is timed from the end of
 * the audio (or from the start of the prompt if the learner replies before it ends). The
 * learner types a reply (Enter or Send) or records one (Record, then Stop). Their reply is
 * then shown with the translation and the model answers, and they grade it Missed,
 * Understood or Natural. If the prompt has authored replies, they choose which reply to
 * continue with and the tree follows it; otherwise the conversation ends.
 */
export function renderConversation(container: HTMLElement, opts: ConversationOptions): Conversation {
  const byId = new Map(opts.nodes.map((n) => [n.id, n]))
  const start = byId.get(opts.startId)
  if (!start) throw new Error(`Unknown conversation node ${opts.startId}`)
  for (const node of opts.nodes) assertNode(node, byId)

  const now = opts.now ?? (() => performance.now())
  const checkGrammar = opts.checkGrammar === undefined ? createGrammarChecker() : opts.checkGrammar
  const playPrompt: PlayPrompt =
    opts.playPrompt ??
    Object.assign(({ text }: { text: string }) => speakGermanToEnd(text), {
      stop: () => globalThis.speechSynthesis?.cancel(),
    })
  const stopPrompt = () => playPrompt.stop?.()
  const objectUrl = opts.objectUrl ?? ((blob: Blob) => URL.createObjectURL(blob))
  const revokeObjectUrl = opts.revokeObjectUrl ?? ((url: string) => URL.revokeObjectURL(url))
  // The URL of the last recording played back, revoked when the next prompt is shown.
  let recordingUrl: string | undefined

  const root = document.createElement('div')
  root.className = 'flashcards conversation'
  container.append(root)
  const card = document.createElement('div')
  card.className = 'flashcards-card'
  root.append(card)

  const conversation: Conversation = { root, path: [] }
  ask(start)
  return conversation

  function ask(node: ConversationNode) {
    if (node.scene && opts.playScene) {
      root.dataset.phase = 'scene'
      card.replaceChildren()
      void opts.playScene(node.scene, card).then(() => askNow(node))
      return
    }
    askNow(node)
  }

  function askNow(node: ConversationNode) {
    if (recordingUrl !== undefined) revokeObjectUrl(recordingUrl)
    recordingUrl = undefined
    conversation.path.push(node.id)
    root.dataset.phase = 'reply'
    root.dataset.nodeId = node.id

    const speaker = document.createElement('p')
    speaker.className = 'conversation-speaker'
    speaker.textContent = speakerLabel(opts.cast ?? [], node)
    const prompt = document.createElement('p')
    prompt.className = 'flashcards-prompt conversation-prompt'
    prompt.lang = 'de'
    prompt.textContent = node.prompt
    prompt.id = `conversation-prompt-${++nextFieldId}`
    const listen = button('flashcards-listen', 'Play again')
    card.replaceChildren(speaker, prompt, listen)

    // The reply is timed from the end of the prompt's first playing.
    const shownAt = now()
    let audioEndedAt: number | undefined
    let answered = false
    // Stop any earlier playing first, so a replay never plays on top of it.
    const play = () => {
      stopPrompt()
      return playPrompt({ audioId: node.audioId, text: node.prompt }).catch(() => undefined)
    }
    play().then(() => {
      if (audioEndedAt === undefined) audioEndedAt = now()
    })
    listen.addEventListener('click', () => void play())
    const elapsed = () => Math.max(0, now() - (audioEndedAt ?? shownAt))

    // Set while recording, so a typed reply sent mid-recording also stops the microphone.
    let stopRecording: (() => void) | undefined
    const submit = (reply: ConversationReply) => {
      if (answered) return
      answered = true
      stopRecording?.()
      review(node, reply, elapsed())
    }

    const form = document.createElement('form')
    form.className = 'conversation-reply'
    const label = document.createElement('label')
    const fieldId = `conversation-reply-${nextFieldId}`
    label.htmlFor = fieldId
    label.textContent = 'Your reply, in German'
    const input = document.createElement('input')
    input.id = fieldId
    input.type = 'text'
    input.lang = 'de'
    input.autocomplete = 'off'
    input.setAttribute('autocorrect', 'off')
    input.setAttribute('autocapitalize', 'off')
    input.spellcheck = false
    input.setAttribute('aria-describedby', prompt.id)
    const send = document.createElement('button')
    send.type = 'submit'
    send.className = 'conversation-send'
    send.textContent = 'Send'
    form.append(label, input, send)
    form.addEventListener('submit', (e) => {
      e.preventDefault()
      const text = input.value.trim()
      if (text) submit({ kind: 'typed', text })
    })
    card.append(form)

    if (opts.recorder) {
      const recorder = opts.recorder
      const record = button('conversation-record', 'Record')
      record.setAttribute('aria-pressed', 'false')
      const status = document.createElement('p')
      status.className = 'conversation-record-status'
      status.setAttribute('role', 'status')
      let recording = false
      // Set while `recorder.start()` is pending (e.g. the permission prompt is open).
      let starting = false
      record.addEventListener('click', async () => {
        if (answered || starting) return
        if (!recording) {
          // Keep the prompt out of the learner's recording.
          stopPrompt()
          starting = true
          try {
            await recorder.start()
          } catch {
            status.textContent = "Can't use the microphone. Type your reply instead."
            return
          } finally {
            starting = false
          }
          // A typed reply was sent while the microphone was starting: release it at once.
          if (answered) {
            void recorder.stop()
            return
          }
          recording = true
          stopRecording = () => void recorder.stop()
          record.textContent = 'Stop'
          record.setAttribute('aria-pressed', 'true')
          status.textContent = 'Recording…'
          return
        }
        const respondedAt = elapsed()
        recording = false
        stopRecording = undefined
        const audio = await recorder.stop()
        if (answered) return
        answered = true
        review(node, { kind: 'spoken', audio }, respondedAt)
      })
      card.append(record, status)
    }

    input.focus()
  }

  function review(node: ConversationNode, reply: ConversationReply, responseMs: number) {
    root.dataset.phase = 'grade'
    const yours = document.createElement('div')
    yours.className = 'conversation-yours'
    // Focused after the reply, so a screen reader reads on through the comparison.
    yours.tabIndex = -1
    const yoursLabel = document.createElement('p')
    yoursLabel.textContent = 'You said:'
    yours.append(yoursLabel)
    if (reply.kind === 'typed') {
      const text = document.createElement('p')
      text.className = 'conversation-your-text'
      text.lang = 'de'
      text.textContent = reply.text
      yours.append(text)
    } else {
      const audio = document.createElement('audio')
      audio.className = 'conversation-your-audio'
      audio.controls = true
      recordingUrl = objectUrl(reply.audio)
      audio.src = recordingUrl
      yours.append(audio)
    }

    const children: HTMLElement[] = [yours]
    if (reply.kind === 'typed' && checkGrammar) children.push(grammarFeedback(reply.text, checkGrammar))
    if (node.translation) {
      const translation = document.createElement('p')
      translation.className = 'conversation-translation'
      translation.textContent = `“${node.translation}”`
      children.push(translation)
    }
    const modelsLabel = document.createElement('p')
    modelsLabel.textContent = 'Model answers:'
    const models = document.createElement('ul')
    models.className = 'conversation-models'
    for (const answer of node.modelAnswers) {
      const li = document.createElement('li')
      li.lang = 'de'
      li.textContent = answer
      models.append(li)
    }
    children.push(modelsLabel, models)

    const grades = document.createElement('fieldset')
    grades.className = 'multiple-choice conversation-grades'
    const legend = document.createElement('legend')
    legend.textContent = 'How did you do?'
    grades.append(legend)
    let graded = false
    const gradeButtons = SELF_GRADES.map(({ grade, label }) => {
      const b = button('multiple-choice-option conversation-grade', label)
      b.dataset.grade = grade
      b.addEventListener('click', () => {
        if (graded) return
        graded = true
        for (const other of gradeButtons) other.setAttribute('aria-disabled', 'true')
        b.dataset.chosen = 'true'
        opts.onAnswer?.({ node, reply, grade, responseMs })
        next(node)
      })
      return b
    })
    grades.append(...gradeButtons)
    children.push(grades)

    // Keep the prompt, and replaying it, on screen above the comparison.
    const kept = ['.conversation-speaker', '.conversation-prompt', '.flashcards-listen'].map((s) => card.querySelector<HTMLElement>(s))
    card.replaceChildren(...(kept.filter(Boolean) as HTMLElement[]), ...children)
    yours.focus()
  }

  function next(node: ConversationNode) {
    const replies = node.replies ?? []
    if (replies.length === 0) {
      root.dataset.phase = 'done'
      root.dataset.complete = 'true'
      const done = document.createElement('p')
      done.className = 'flashcards-done'
      done.tabIndex = -1
      done.textContent = 'Conversation complete.'
      card.append(done)
      done.focus()
      opts.onComplete?.()
      return
    }
    root.dataset.phase = 'branch'
    const choices = document.createElement('fieldset')
    choices.className = 'multiple-choice conversation-branches'
    const legend = document.createElement('legend')
    legend.textContent = 'Continue with:'
    choices.append(legend)
    const buttons = replies.map((reply) => {
      const b = button('multiple-choice-option conversation-branch', reply.label)
      b.lang = 'de'
      b.addEventListener('click', () => ask(byId.get(reply.next)!), { once: true })
      return b
    })
    choices.append(...buttons)
    card.append(choices)
    buttons[0].focus()
  }
}

/**
 * The grammar check of a typed reply: each problem with its correction and why, and the
 * corrected reply; or that none was found. It checks grammar only, not whether the reply
 * fits, which the learner still judges.
 */
function grammarFeedback(text: string, check: GrammarChecker): HTMLElement {
  const section = document.createElement('section')
  section.className = 'conversation-grammar'
  const heading = document.createElement('p')
  heading.className = 'conversation-grammar-heading'
  heading.textContent = 'Grammar check'
  section.append(heading)
  const note = (message: string) => {
    const p = document.createElement('p')
    p.className = 'conversation-grammar-note'
    p.textContent = message
    return p
  }
  let feedback: ReturnType<GrammarChecker>
  try {
    feedback = check(text)
  } catch {
    section.dataset.status = 'unavailable'
    section.append(note("The grammar check isn't available. Compare your reply with the model answers."))
    return section
  }
  if (feedback.issues.length === 0) {
    section.dataset.status = 'ok'
    section.append(note('No problems found with articles, cases or verb forms. This checks grammar only, not whether your reply fits.'))
    return section
  }
  section.dataset.status = 'issues'
  const issues = document.createElement('ul')
  issues.className = 'conversation-grammar-issues'
  for (const issue of feedback.issues) {
    const li = document.createElement('li')
    const change = document.createElement('p')
    change.className = 'conversation-grammar-change'
    const original = document.createElement('del')
    original.lang = 'de'
    original.textContent = issue.original
    const correction = document.createElement('ins')
    correction.lang = 'de'
    correction.textContent = issue.correction
    change.append(original, ' → ', correction)
    const why = document.createElement('p')
    why.className = 'conversation-grammar-why'
    why.textContent = issue.explanation
    li.append(change, why)
    issues.append(li)
  }
  const suggested = document.createElement('p')
  suggested.className = 'conversation-grammar-suggested'
  const suggestedText = document.createElement('span')
  suggestedText.lang = 'de'
  suggestedText.textContent = feedback.corrected
  suggested.append('Suggested: ', suggestedText)
  section.append(issues, suggested, note('This checks grammar only, not whether your reply fits.'))
  return section
}
