import { describe, expect, it } from 'vitest'
import {
  createSpeechTranscriber,
  speechRecognitionConstructor,
  TranscriptionError,
  type SpeechRecognitionLike,
} from './speech-recognition'

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

/** A fake `SpeechRecognition`; the test drives its events. */
class FakeRecognition extends EventTarget implements SpeechRecognitionLike {
  static last: FakeRecognition | undefined
  lang = ''
  continuous = false
  interimResults = true
  maxAlternatives = 0
  started = false
  stopped = false
  aborted = false
  failStart = false
  constructor() {
    super()
    FakeRecognition.last = this
  }
  start() {
    if (this.failStart) throw new Error('InvalidStateError')
    this.started = true
    queueMicrotask(() => this.dispatchEvent(new Event('start')))
  }
  stop() {
    this.stopped = true
    queueMicrotask(() => this.end())
  }
  abort() {
    this.aborted = true
  }
  result(...finals: string[]) {
    const results = finals.map((transcript) => Object.assign([{ transcript }], { isFinal: true }))
    this.dispatchEvent(Object.assign(new Event('result'), { results }))
  }
  error(code: string) {
    this.dispatchEvent(Object.assign(new Event('error'), { error: code }))
  }
  end() {
    this.dispatchEvent(new Event('end'))
  }
}

describe('speechRecognitionConstructor', () => {
  it('finds the standard or prefixed constructor, or none', () => {
    expect(speechRecognitionConstructor({ SpeechRecognition: FakeRecognition })).toBe(FakeRecognition)
    expect(speechRecognitionConstructor({ webkitSpeechRecognition: FakeRecognition })).toBe(FakeRecognition)
    expect(speechRecognitionConstructor({})).toBeUndefined()
  })
})

describe('createSpeechTranscriber', () => {
  it("is undefined where the browser can't recognise speech", () => {
    expect(createSpeechTranscriber('de-DE', undefined)).toBeUndefined()
  })

  it('listens in German and resolves with the final results on stop', async () => {
    const t = createSpeechTranscriber('de-DE', FakeRecognition)!
    await t.start()
    const r = FakeRecognition.last!
    expect(r).toMatchObject({ lang: 'de-DE', continuous: true, interimResults: false, started: true })
    r.result('Ich bin', ' die neue Sängerin ')
    expect(await t.stop()).toBe('Ich bin die neue Sängerin')
    expect(r.stopped).toBe(true)
  })

  it('keeps what was heard if recognition ended on its own', async () => {
    const t = createSpeechTranscriber('de-DE', FakeRecognition)!
    await t.start()
    FakeRecognition.last!.result('Guten Tag')
    FakeRecognition.last!.end()
    await flush()
    expect(await t.stop()).toBe('Guten Tag')
  })

  it("resolves with '' when nothing was heard", async () => {
    const t = createSpeechTranscriber('de-DE', FakeRecognition)!
    await t.start()
    FakeRecognition.last!.error('no-speech')
    expect(await t.stop()).toBe('')
  })

  it('rejects with the error code when recognition fails, e.g. with no connection', async () => {
    const t = createSpeechTranscriber('de-DE', FakeRecognition)!
    await t.start()
    FakeRecognition.last!.error('network')
    const error = await t.stop().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(TranscriptionError)
    expect((error as TranscriptionError).code).toBe('network')
  })

  it("rejects start if recognition can't start or fails before it starts", async () => {
    class Failing extends FakeRecognition {
      failStart = true
    }
    await expect(createSpeechTranscriber('de-DE', Failing)!.start()).rejects.toThrow('InvalidStateError')

    class Denied extends FakeRecognition {
      start() {
        queueMicrotask(() => {
          this.error('not-allowed')
          this.end()
        })
      }
    }
    await expect(createSpeechTranscriber('de-DE', Denied)!.start()).rejects.toMatchObject({ code: 'not-allowed' })
  })

  it('abort stops listening and stop then resolves empty', async () => {
    const t = createSpeechTranscriber('de-DE', FakeRecognition)!
    await t.start()
    t.abort()
    expect(FakeRecognition.last!.aborted).toBe(true)
    expect(await t.stop()).toBe('')
  })
})
