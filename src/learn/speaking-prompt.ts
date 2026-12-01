/**
 * Speaking prompt, the offline speaking flow: the learner records their answer, plays it
 * back next to the model recording, and grades it themselves, Wrong or Good enough.
 * Nothing here needs a connection: the recording stays in memory, the model clip is served
 * from the downloaded audio pack (falling back to speech synthesis), and the grade is the
 * learner's own.
 */
import { speakGermanToEnd, type PlayPrompt, type Recorder } from './conversation'

/** The learner's self-grade for a spoken answer. */
export type SpeakingGrade = 'wrong' | 'good-enough'

export const SPEAKING_GRADES: readonly { grade: SpeakingGrade; label: string }[] = [
  { grade: 'wrong', label: 'Wrong' },
  { grade: 'good-enough', label: 'Good enough' },
]

/** One thing for the learner to say, with the model answer to compare with. */
export interface SpeakingItem {
  /** Passed back in the answer, e.g. the id of the vocab item or conversation node. */
  id: string
  /** What the learner is asked to say: an English cue, or a German question to answer. */
  prompt: string
  /** Language of `prompt`; defaults to `en`. */
  promptLang?: string
  /** The model answer, in German: its text and, if there is one, the id of its clip. */
  model: { text: string; audioId?: string }
}

export interface SpeakingAnswer {
  item: SpeakingItem
  grade: SpeakingGrade
  /** The learner's recording; absent if they compared without recording. */
  recording?: Blob
}

export interface SpeakingPromptOptions {
  item: SpeakingItem
  /**
   * Records the answer, e.g. `createMediaRecorder()`. Without one (the browser can't record),
   * the learner says the answer aloud and compares it with the model without a recording.
   */
  recorder?: Recorder
  /** Plays the model answer, e.g. `createPromptPlayer()`; defaults to speech synthesis only. */
  playModel?: PlayPrompt
  /** Called once, when the learner grades their answer. */
  onAnswer?: (answer: SpeakingAnswer) => void
  /** Turns a recording into a URL to play it back; defaults to `URL.createObjectURL`. */
  objectUrl?: (blob: Blob) => string
  /** Releases a URL made by `objectUrl`; defaults to `URL.revokeObjectURL`. */
  revokeObjectUrl?: (url: string) => void
}

export interface SpeakingPrompt {
  root: HTMLElement
  /** Stops playback and releases the recording, e.g. when the learner leaves the screen. */
  dispose(): void
}

const button = (className: string, text: string): HTMLButtonElement => {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = className
  b.textContent = text
  return b
}

/**
 * Renders a speaking prompt into `container`. The prompt is shown with Record; Stop ends
 * the recording and shows it (to play back) next to the model answer's text and a Play
 * model button. The learner then grades themselves Wrong or Good enough.
 */
export function renderSpeakingPrompt(container: HTMLElement, opts: SpeakingPromptOptions): SpeakingPrompt {
  const { item, recorder } = opts
  const playModel: PlayPrompt =
    opts.playModel ??
    Object.assign(({ text }: { text: string }) => speakGermanToEnd(text), {
      stop: () => globalThis.speechSynthesis?.cancel(),
    })
  const objectUrl = opts.objectUrl ?? ((blob: Blob) => URL.createObjectURL(blob))
  const revokeObjectUrl = opts.revokeObjectUrl ?? ((url: string) => URL.revokeObjectURL(url))
  let recordingUrl: string | undefined
  // Set once the learner compares (with or without a recording); later clicks are ignored.
  let compared = false
  // Set while recording, so leaving the prompt also releases the microphone.
  let stopRecording: (() => void) | undefined

  const root = document.createElement('div')
  root.className = 'flashcards speaking'
  root.dataset.phase = 'record'
  container.append(root)
  const card = document.createElement('div')
  card.className = 'flashcards-card'
  root.append(card)

  const prompt = document.createElement('p')
  prompt.className = 'flashcards-prompt speaking-prompt'
  prompt.lang = item.promptLang ?? 'en'
  prompt.textContent = item.prompt
  const instruction = document.createElement('p')
  instruction.className = 'speaking-instruction'
  instruction.textContent = 'Say it in German.'
  const status = document.createElement('p')
  status.className = 'speaking-status'
  status.setAttribute('role', 'status')
  card.append(prompt, instruction)

  // Without a recorder, or if the microphone can't be used, compare without a recording.
  const compareWithout = button('speaking-compare', 'Compare with the model')
  compareWithout.addEventListener('click', () => compare(undefined))

  if (recorder) {
    const record = button('speaking-record', 'Record')
    record.setAttribute('aria-pressed', 'false')
    let recording = false
    // Set while `recorder.start()` is pending (e.g. the permission prompt is open).
    let starting = false
    // Set while `recorder.stop()` is pending, so a double tap on Stop can't start a new recording.
    let stopping = false
    record.addEventListener('click', async () => {
      if (compared || starting || stopping) return
      if (!recording) {
        starting = true
        try {
          await recorder.start()
        } catch {
          status.textContent = "Can't use the microphone. Say your answer aloud, then compare."
          if (!compareWithout.isConnected) card.append(compareWithout)
          return
        } finally {
          starting = false
        }
        // Disposed while the microphone was starting: release it at once.
        if (compared) {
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
      recording = false
      stopping = true
      stopRecording = undefined
      record.setAttribute('aria-disabled', 'true')
      let audio: Blob | undefined
      try {
        audio = await recorder.stop()
      } catch {
        // The recording was lost: compare without it.
      } finally {
        stopping = false
      }
      compare(audio)
    })
    card.append(record, status)
  } else {
    status.textContent = "This browser can't record. Say your answer aloud, then compare."
    card.append(status, compareWithout)
  }

  function compare(recording: Blob | undefined) {
    if (compared) return
    compared = true
    root.dataset.phase = 'grade'

    const children: HTMLElement[] = []
    // The first block of the comparison, focused so a screen reader reads on through it.
    let first: HTMLElement | undefined
    if (recording) {
      const yours = document.createElement('div')
      yours.className = 'speaking-yours'
      const label = document.createElement('p')
      label.textContent = 'Your recording:'
      const audio = document.createElement('audio')
      audio.className = 'speaking-your-audio'
      audio.controls = true
      recordingUrl = objectUrl(recording)
      audio.src = recordingUrl
      yours.append(label, audio)
      children.push(yours)
      first = yours
    }

    const model = document.createElement('div')
    model.className = 'speaking-model'
    const modelLabel = document.createElement('p')
    modelLabel.textContent = 'Model answer:'
    const modelText = document.createElement('p')
    modelText.className = 'speaking-model-text'
    modelText.lang = 'de'
    modelText.textContent = item.model.text
    const play = button('flashcards-listen speaking-play-model', 'Play model')
    play.addEventListener('click', () => {
      playModel.stop?.()
      void playModel({ audioId: item.model.audioId, text: item.model.text }).catch(() => undefined)
    })
    model.append(modelLabel, modelText, play)
    children.push(model)

    const grades = document.createElement('fieldset')
    grades.className = 'multiple-choice speaking-grades'
    const legend = document.createElement('legend')
    legend.textContent = 'How did you do?'
    grades.append(legend)
    let graded = false
    const gradeButtons = SPEAKING_GRADES.map(({ grade, label }) => {
      const b = button('multiple-choice-option speaking-grade', label)
      b.dataset.grade = grade
      b.addEventListener('click', () => {
        if (graded) return
        graded = true
        for (const other of gradeButtons) other.setAttribute('aria-disabled', 'true')
        b.dataset.chosen = 'true'
        root.dataset.phase = 'done'
        playModel.stop?.()
        opts.onAnswer?.({ item, grade, ...(recording ? { recording } : {}) })
      })
      return b
    })
    grades.append(...gradeButtons)
    children.push(grades)

    // Keep the prompt on screen above the comparison.
    card.replaceChildren(prompt, ...children)
    first ??= model
    first.tabIndex = -1
    first.focus()
  }

  return {
    root,
    dispose() {
      compared = true
      stopRecording?.()
      stopRecording = undefined
      playModel.stop?.()
      if (recordingUrl !== undefined) revokeObjectUrl(recordingUrl)
      recordingUrl = undefined
    },
  }
}
