/**
 * Online transcription with the browser's speech recognition (Web Speech API), in German.
 * Chrome sends the audio to Google and Safari to Apple to recognise it, so it needs a
 * connection; Firefox has no speech recognition, and the speaking prompt then falls back
 * to the offline flow (record, play back, self-grade).
 */

/** Transcribes what the learner says between `start()` and `stop()`. */
export interface Transcriber {
  /** Starts listening; rejects if recognition can't start. */
  start(): Promise<void>
  /**
   * Stops listening and resolves with what was recognised ('' if nothing was). Rejects with
   * a `TranscriptionError` if recognition failed, e.g. with no connection.
   */
  stop(): Promise<string>
  /** Stops listening and discards the result. */
  abort(): void
}

/** Recognition failed; `code` is the Web Speech API error, e.g. `network` or `not-allowed`. */
export class TranscriptionError extends Error {
  constructor(readonly code: string) {
    super(`Speech recognition failed: ${code}`)
    this.name = 'TranscriptionError'
  }
}

/** The parts of the Web Speech API's `SpeechRecognition` used here. */
export interface SpeechRecognitionLike extends EventTarget {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  start(): void
  stop(): void
  abort(): void
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike

interface ResultEvent extends Event {
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>
}

/** The browser's `SpeechRecognition` (prefixed in Chrome and Safari), if it has one. */
export function speechRecognitionConstructor(
  scope: Record<string, unknown> = globalThis as unknown as Record<string, unknown>,
): SpeechRecognitionConstructor | undefined {
  const ctor = scope.SpeechRecognition ?? scope.webkitSpeechRecognition
  return typeof ctor === 'function' ? (ctor as SpeechRecognitionConstructor) : undefined
}

/**
 * A `Transcriber` using the browser's speech recognition for `lang` (default `de-DE`), or
 * `undefined` where the browser has none.
 */
export function createSpeechTranscriber(
  lang = 'de-DE',
  Recognition: SpeechRecognitionConstructor | undefined = speechRecognitionConstructor(),
): Transcriber | undefined {
  if (!Recognition) return undefined
  let session: { recognition: SpeechRecognitionLike; done: Promise<string> } | undefined

  return {
    start() {
      session?.recognition.abort()
      const recognition = new Recognition()
      recognition.lang = lang
      recognition.continuous = true
      recognition.interimResults = false
      recognition.maxAlternatives = 1
      let transcript = ''
      let error: string | undefined
      let started!: () => void
      let failed!: (e: unknown) => void
      const ready = new Promise<void>((resolve, reject) => {
        started = resolve
        failed = reject
      })
      const done = new Promise<string>((resolve, reject) => {
        recognition.addEventListener('start', () => started())
        recognition.addEventListener('result', (e) => {
          const { results } = e as ResultEvent
          // Results are cumulative within a session: rebuild the text from all final ones.
          transcript = Array.from(results)
            .filter((r) => r.isFinal)
            .map((r) => r[0]?.transcript.trim() ?? '')
            .filter(Boolean)
            .join(' ')
        })
        recognition.addEventListener('error', (e) => {
          error = (e as Event & { error?: string }).error ?? 'unknown'
          failed(new TranscriptionError(error))
        })
        recognition.addEventListener('end', () => {
          failed(new TranscriptionError(error ?? 'aborted'))
          // "no-speech" just means nothing was heard.
          if (error && error !== 'no-speech' && !transcript) reject(new TranscriptionError(error))
          else resolve(transcript)
        })
      })
      // Nobody may wait for `done` (e.g. aborted): don't report it as unhandled.
      done.catch(() => undefined)
      session = { recognition, done }
      try {
        recognition.start()
      } catch (e) {
        session = undefined
        return Promise.reject(e)
      }
      return ready
    },
    stop() {
      const current = session
      if (!current) return Promise.resolve('')
      session = undefined
      // Stopping after recognition has ended on its own does nothing; `done` has settled.
      current.recognition.stop()
      return current.done
    },
    abort() {
      session?.recognition.abort()
      session = undefined
    },
  }
}
