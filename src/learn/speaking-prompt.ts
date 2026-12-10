/**
 * Speaking prompt: the learner records their answer, plays it back next to the model
 * recording, and grades it, Wrong or Good enough.
 *
 * Offline (the flow from #39) nothing needs a connection: the recording stays in memory, the
 * model clip is served from the downloaded audio pack (falling back to speech synthesis), and
 * the grade is the learner's own.
 *
 * Online, with a `Transcriber` (the browser's speech recognition), what they said is also
 * transcribed and compared with the closest model answer: the words that differ are
 * highlighted, the similarity score (see `similarity.ts`) proposes a grade, and one tap on
 * either grade accepts or overrides it. Without a connection, without speech recognition, or
 * if recognition fails, it is the offline flow.
 */
import { speakGermanToEnd, type PlayPrompt, type Recorder } from './conversation'
import { closestModel, diffWords, proposedGrade, type DiffWord } from './similarity'
import { TranscriptionError, type Transcriber } from './speech-recognition'
import type { LearnerRepository } from '../learner/repository'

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
  /** Other acceptable answers, in German; a transcript is compared with the closest answer. */
  alternatives?: readonly string[]
}

/** What online transcription made of the answer, and the grade it proposed. */
export interface SpeakingScore {
  transcript: string
  /** The model answer (or alternative) closest to the transcript. */
  closest: string
  /** Normalised Levenshtein similarity of the transcript to `closest`, 0–1. */
  similarity: number
  proposed: SpeakingGrade
}

export interface SpeakingAnswer {
  item: SpeakingItem
  grade: SpeakingGrade
  /** The learner's recording; absent if they compared without recording. */
  recording?: Blob
  /** The transcript and its score; absent when the answer wasn't transcribed (offline flow). */
  score?: SpeakingScore
}

/**
 * The one-time privacy note shown before online transcription is first used: `seen` once
 * the learner has dismissed it, and `dismiss` to remember that (e.g. `speechNoticeSetting()`).
 */
export interface SpeechNotice {
  seen: boolean
  dismiss(): void
}

export const SPEECH_NOTICE_TEXT =
  'When you are online, what you record is also sent to Google (in Chrome) or Apple (in Safari) to turn it into text and score it.'

/** Learner setting that is `true` once the privacy note has been dismissed. */
export const SPEECH_NOTICE_SETTING = 'speech-recognition.notice-seen'

/** The privacy note's state, kept in learner settings so it is only shown once. */
export async function loadSpeechNotice(repo: Pick<LearnerRepository, 'getSetting' | 'setSetting'>): Promise<SpeechNotice> {
  const notice: SpeechNotice = {
    seen: (await repo.getSetting(SPEECH_NOTICE_SETTING)) === true,
    dismiss() {
      notice.seen = true
      void repo.setSetting(SPEECH_NOTICE_SETTING, true).catch(() => undefined)
    },
  }
  return notice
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
  /**
   * Transcribes the answer when online, e.g. `createSpeechTranscriber()`. Without one, or
   * offline, it is the offline flow.
   */
  transcriber?: Transcriber
  /** Whether there is a connection; defaults to `navigator.onLine`. */
  isOnline?: () => boolean
  /** The one-time privacy note before transcription; without it, the note is shown every time. */
  speechNotice?: SpeechNotice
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


/** A text whose words not matching the other text are highlighted. */
const diffText = (className: string, words: DiffWord[]): HTMLParagraphElement => {
  const p = document.createElement('p')
  p.className = className
  p.lang = 'de'
  words.forEach(({ word, match }, k) => {
    if (k > 0) p.append(' ')
    if (match) {
      p.append(word)
    } else {
      const mark = document.createElement('mark')
      mark.className = 'speaking-diff'
      mark.textContent = word
      // Screen readers mostly don't announce <mark>, so say it too.
      const hidden = document.createElement('span')
      hidden.className = 'visually-hidden'
      hidden.lang = 'en'
      hidden.textContent = ' (different)'
      mark.append(hidden)
      p.append(mark)
    }
  })
  return p
}

/** Why a transcript couldn't be scored, for the learner. */
const transcriptionProblem = (error: unknown): string =>
  error instanceof TranscriptionError && error.code === 'network'
    ? "No connection, so your answer wasn't transcribed. Compare it with the model and grade yourself."
    : error === 'empty'
      ? "Couldn't make out any words. Compare your answer with the model and grade yourself."
      : "Speech recognition didn't work this time. Compare your answer with the model and grade yourself."

/**
 * Renders a speaking prompt into `container`. The prompt is shown with Record; Stop ends
 * the recording and shows it (to play back) next to the model answer's text and a Play
 * model button. Online, with a transcriber, it also shows what was recognised against the
 * closest model answer, with the differences highlighted, the similarity score and the grade
 * it proposes. The learner then grades it Wrong or Good enough: one tap accepts or overrides.
 */
export function renderSpeakingPrompt(container: HTMLElement, opts: SpeakingPromptOptions): SpeakingPrompt {
  const { item, recorder, transcriber } = opts
  const playModel: PlayPrompt =
    opts.playModel ??
    Object.assign(({ text }: { text: string }) => speakGermanToEnd(text), {
      stop: () => globalThis.speechSynthesis?.cancel(),
    })
  const objectUrl = opts.objectUrl ?? ((blob: Blob) => URL.createObjectURL(blob))
  const revokeObjectUrl = opts.revokeObjectUrl ?? ((url: string) => URL.revokeObjectURL(url))
  const isOnline = opts.isOnline ?? (() => globalThis.navigator?.onLine !== false)
  const notice = opts.speechNotice ?? { seen: false, dismiss: () => {} }
  // Audio is only sent for transcription once the privacy note has been acknowledged, even if
  // the prompt was shown offline (without the note) and the connection came back since.
  let noticeAcknowledged = notice.seen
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
  compareWithout.addEventListener('click', () => compare(undefined, undefined))

  // Transcription is offered with a transcriber while online; whether it is still online is
  // checked again when recording starts.
  const canTranscribe = () => transcriber !== undefined && isOnline()

  /** What the learner can do to answer: Record (with a recorder or transcription), or compare. */
  const controls = (): HTMLElement[] => {
    if (!recorder && !canTranscribe()) {
      status.textContent = "This browser can't record. Say your answer aloud, then compare."
      return [status, compareWithout]
    }
    const record = button('speaking-record', 'Record')
    record.setAttribute('aria-pressed', 'false')
    let recording = false
    // Set while starting (e.g. the permission prompt is open).
    let starting = false
    // Set while stopping, so a double tap on Stop can't start a new recording.
    let stopping = false
    // Whether this recording is being transcribed, and whether the recorder is recording it.
    let listening = false
    let recordingWithRecorder = false
    const cantRecord = (message: string) => {
      status.textContent = message
      if (!compareWithout.isConnected) card.append(compareWithout)
    }
    record.addEventListener('click', async () => {
      if (compared || starting || stopping) return
      if (!recording) {
        starting = true
        listening = canTranscribe() && noticeAcknowledged
        let recorderStarted: boolean
        try {
          const [rec, tr] = await Promise.allSettled([
            recorder ? recorder.start() : Promise.reject(new Error('no recorder')),
            listening ? transcriber!.start() : Promise.reject(new Error('not transcribing')),
          ])
          recorderStarted = rec.status === 'fulfilled'
          // Without transcription, it is the offline flow.
          if (listening && tr.status === 'rejected') listening = false
        } finally {
          starting = false
        }
        if (recorder && !recorderStarted) {
          if (listening) transcriber!.abort()
          listening = false
          cantRecord("Can't use the microphone. Say your answer aloud, then compare.")
          return
        }
        if (!recorderStarted && !listening) {
          cantRecord("Can't listen to your answer. Say it aloud, then compare.")
          return
        }
        const release = () => {
          if (recorderStarted) void recorder!.stop().catch(() => undefined)
          if (listening) transcriber!.abort()
        }
        // Disposed while the microphone was starting: release it at once.
        if (compared) {
          release()
          return
        }
        recording = true
        stopRecording = release
        record.textContent = 'Stop'
        record.setAttribute('aria-pressed', 'true')
        status.textContent = recorderStarted ? 'Recording…' : 'Listening…'
        recordingWithRecorder = recorderStarted
        return
      }
      recording = false
      stopping = true
      stopRecording = undefined
      record.setAttribute('aria-disabled', 'true')
      if (listening) status.textContent = 'Transcribing…'
      const [audio, transcript] = await Promise.allSettled([
        recordingWithRecorder ? recorder!.stop() : Promise.resolve(undefined),
        listening ? transcriber!.stop() : Promise.resolve(undefined),
      ])
      stopping = false
      compare(
        // A lost recording: compare without it.
        audio.status === 'fulfilled' ? audio.value : undefined,
        !listening
          ? undefined
          : transcript.status === 'rejected'
            ? { error: transcript.reason }
            : transcript.value
              ? { transcript: transcript.value }
              : { error: 'empty' },
      )
    })
    return [record, status]
  }

  if (canTranscribe() && !notice.seen) {
    const note = document.createElement('div')
    note.className = 'speaking-notice'
    note.setAttribute('role', 'note')
    const text = document.createElement('p')
    text.textContent = SPEECH_NOTICE_TEXT
    const ok = button('speaking-notice-dismiss', 'Got it')
    ok.addEventListener('click', () => {
      notice.dismiss()
      noticeAcknowledged = true
      const next = controls()
      note.replaceWith(...next)
      next[0].focus()
    })
    note.append(text, ok)
    card.append(note)
  } else {
    card.append(...controls())
  }

  function compare(recording: Blob | undefined, transcription: { transcript: string } | { error: unknown } | undefined) {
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

    let score: SpeakingScore | undefined
    let diff: ReturnType<typeof diffWords> | undefined
    if (transcription && 'transcript' in transcription) {
      const { transcript } = transcription
      const { model: closest, similarity } = closestModel(transcript, [item.model.text, ...(item.alternatives ?? [])])
      score = { transcript, closest, similarity, proposed: proposedGrade(similarity) }
      diff = diffWords(transcript, closest)
      const said = document.createElement('div')
      said.className = 'speaking-transcript'
      const label = document.createElement('p')
      label.textContent = 'You said:'
      said.append(label, diffText('speaking-transcript-text', diff.said))
      children.push(said)
      first ??= said
    } else if (transcription) {
      const problem = document.createElement('p')
      problem.className = 'speaking-transcript-problem'
      problem.textContent = transcriptionProblem(transcription.error)
      children.push(problem)
    }

    const modelAnswer = score?.closest ?? item.model.text
    const model = document.createElement('div')
    model.className = 'speaking-model'
    const modelLabel = document.createElement('p')
    modelLabel.textContent = score && score.closest !== item.model.text ? 'Closest model answer:' : 'Model answer:'
    const modelText = diff
      ? diffText('speaking-model-text', diff.model)
      : Object.assign(document.createElement('p'), { className: 'speaking-model-text', lang: 'de', textContent: modelAnswer })
    const play = button('flashcards-listen speaking-play-model', 'Play model')
    play.addEventListener('click', () => {
      playModel.stop?.()
      // Only the main model answer has a clip; an alternative is spoken.
      const audioId = modelAnswer === item.model.text ? item.model.audioId : undefined
      void playModel({ audioId, text: modelAnswer }).catch(() => undefined)
    })
    model.append(modelLabel, modelText, play)
    children.push(model)

    if (score) {
      const match = document.createElement('p')
      match.className = 'speaking-score'
      const percent = Math.round(score.similarity * 100)
      const proposedLabel = SPEAKING_GRADES.find((g) => g.grade === score.proposed)!.label
      match.textContent = `Match: ${percent}%. Proposed grade: ${proposedLabel}.`
      children.push(match)
    }

    const grades = document.createElement('fieldset')
    grades.className = 'multiple-choice speaking-grades'
    const legend = document.createElement('legend')
    legend.textContent = score ? 'Accept the proposed grade, or change it:' : 'How did you do?'
    grades.append(legend)
    let graded = false
    const gradeButtons = SPEAKING_GRADES.map(({ grade, label }) => {
      const b = button('multiple-choice-option speaking-grade', label)
      b.dataset.grade = grade
      if (score?.proposed === grade) {
        b.dataset.proposed = 'true'
        b.setAttribute('aria-label', `${label} (proposed)`)
      }
      b.addEventListener('click', () => {
        if (graded) return
        graded = true
        for (const other of gradeButtons) other.setAttribute('aria-disabled', 'true')
        b.dataset.chosen = 'true'
        root.dataset.phase = 'done'
        playModel.stop?.()
        opts.onAnswer?.({ item, grade, ...(recording ? { recording } : {}), ...(score ? { score } : {}) })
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
