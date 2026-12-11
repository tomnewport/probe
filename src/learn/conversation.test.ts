// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AudioClip, ConversationNode } from '../content/schema'
import { lessonProgress, setLessonActive } from '../shell/lesson'
import {
  createPromptPlayer,
  renderConversation,
  type ConversationAnswer,
  type ConversationOptions,
  type PlayPrompt,
  type Recorder,
} from './conversation'

const anmelden: ConversationNode = {
  id: 'conv.anmelden',
  speaker: 'Pförtner',
  prompt: 'Guten Morgen! Zu wem möchten Sie?',
  translation: 'Good morning! Who are you here to see?',
  audioId: 'audio.anmelden',
  modelAnswers: ['Ich habe um zehn Probe.', 'Ich möchte zum KBB, bitte.'],
  replies: [
    { label: 'Ich habe Probe.', next: 'conv.ausweis' },
    { label: 'Ich möchte zum KBB.', next: 'conv.kbb' },
  ],
}
const ausweis: ConversationNode = {
  id: 'conv.ausweis',
  speaker: 'Pförtner',
  prompt: 'Haben Sie schon einen Ausweis?',
  modelAnswers: ['Nein, noch nicht.', 'Ja, hier ist er.'],
}
const kbb: ConversationNode = {
  id: 'conv.kbb',
  speaker: 'Pförtner',
  prompt: 'Das KBB ist im zweiten Stock.',
  modelAnswers: ['Danke schön!', 'Vielen Dank, bis später.'],
}
const nodes = [anmelden, ausweis, kbb]

/** A prompt player whose playback the test ends by calling `finish()`. */
function controlledPlayer() {
  const played: { audioId?: string; text: string }[] = []
  let finish = () => {}
  const stop = vi.fn()
  const play: PlayPrompt = Object.assign(
    (prompt: { audioId?: string; text: string }) => {
      played.push(prompt)
      return new Promise<void>((resolve) => (finish = resolve))
    },
    { stop },
  )
  return { play, played, stop, finish: () => finish() }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('renderConversation', () => {
  let container: HTMLElement
  let answers: ConversationAnswer[]
  let completed: number
  let clock: number
  let player: ReturnType<typeof controlledPlayer>

  beforeEach(() => {
    document.body.replaceChildren()
    container = document.createElement('div')
    document.body.append(container)
    answers = []
    completed = 0
    clock = 1000
    player = controlledPlayer()
  })

  const render = (extra: Partial<ConversationOptions> = {}) =>
    renderConversation(container, {
      nodes,
      startId: 'conv.anmelden',
      playPrompt: player.play,
      now: () => clock,
      onAnswer: (a) => answers.push(a),
      onComplete: () => completed++,
      objectUrl: () => 'blob:recording',
      ...extra,
    })

  const q = <T extends Element = HTMLElement>(selector: string) => container.querySelector<T>(selector)!
  const qa = (selector: string) => [...container.querySelectorAll<HTMLElement>(selector)]
  const typeReply = (text: string) => {
    q<HTMLTextAreaElement>('.conversation-reply textarea').value = text
    q<HTMLFormElement>('.conversation-reply').requestSubmit()
  }
  const send = () => q<HTMLFormElement>('.conversation-reply').requestSubmit()
  const grade = (label: string) => qa('.conversation-grade').find((b) => b.textContent === label)!.click()

  it('marks the chosen self-grade in wine, not red and struck through like a wrong multiple-choice pick', () => {
    const style = document.createElement('style')
    // Read from disk: Vitest turns CSS imports into empty modules.
    style.textContent = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../style.css'), 'utf8')
    document.head.append(style)
    try {
      render()
      typeReply('Hallo')
      grade('Natural')
      const chosen = getComputedStyle(q('[data-grade="natural"]'))
      expect(chosen.textDecorationLine || chosen.textDecoration).not.toContain('line-through')
      expect(chosen.borderTopWidth).toBe('3px')
      expect(chosen.fontWeight).toBe('700')
      expect(chosen.opacity).toBe('1')
      // Wine (#6e1f2e), as in the speaking prompt, never the wrong-pick red (#b23b3b).
      expect([chosen.color, chosen.borderTopColor]).toEqual(['#6e1f2e', '#6e1f2e'])
      expect(getComputedStyle(q('[data-grade="missed"]')).opacity).toBe('0.6')
    } finally {
      style.remove()
    }
  })

  it('says what to do in one line, keeps the English hidden until asked, and replays from an icon', () => {
    render()
    expect(q('.conversation-task').textContent).toBe('Reply to Pförtner in German')
    expect(q('.conversation-task').getAttribute('for')).toBe(q('.conversation-reply textarea').id)
    expect(q('.conversation-bubble .conversation-replay').getAttribute('aria-label')).toBe('Replay line')
    const english = q('.conversation-english')
    expect(q('.conversation-line-english').hidden).toBe(true)
    english.click()
    expect(english.getAttribute('aria-pressed')).toBe('true')
    expect(q('.conversation-line-english').textContent).toBe(anmelden.translation)
    expect(q('.conversation-line-english').hidden).toBe(false)
    expect(q('.conversation-reply .osk').getAttribute('aria-label')).toBe('Keyboard')
  })

  it('shows the turn\'s English task, when it has one, as the field\'s label', () => {
    const task = 'You have a different edition. Ask whether that is figure 17.'
    render({ nodes: [{ ...anmelden, task }, ausweis, kbb] })
    expect(q('.conversation-task').textContent).toBe(task)
    expect(q<HTMLTextAreaElement>('.conversation-reply textarea').placeholder).toBe('Reply in German')
  })

  it('counts replies in the header, out of the most still to come', () => {
    setLessonActive(true)
    render()
    expect(lessonProgress()).toEqual({ done: 0, total: 2 })
    typeReply('Ich habe Probe.')
    grade('Understood')
    qa('.conversation-branch')[0].click()
    expect(lessonProgress()).toEqual({ done: 1, total: 2 })
    typeReply('Nein.')
    grade('Natural')
    expect(lessonProgress()).toEqual({ done: 2, total: 2 })
    setLessonActive(false)
  })

  it('shows the prompt as text and plays its audio', () => {
    render()
    expect(q('.conversation-speaker').textContent).toBe('Pförtner')
    expect(q('.conversation-prompt').textContent).toBe('Guten Morgen! Zu wem möchten Sie?')
    expect(q('.conversation-prompt').lang).toBe('de')
    expect(player.played).toEqual([{ audioId: 'audio.anmelden', text: 'Guten Morgen! Zu wem möchten Sie?' }])
  })

  it('shows a mapped speaker as the character’s name and role, and others as authored', () => {
    const cast = [
      {
        characterId: 'karl',
        name: 'Karl',
        role: 'Pförtner',
        speakerAliases: ['Pförtner'],
        voice: { languageCode: 'de-DE', name: 'de-DE-Chirp3-HD-Algieba' },
        poses: ['neutral'],
      },
    ]
    render({ cast })
    expect(q('.conversation-speaker').textContent).toBe('Karl · Pförtner')
    container.replaceChildren()
    render({ cast, nodes: [{ ...anmelden, speaker: 'KBB', replies: undefined }] })
    expect(q('.conversation-speaker').textContent).toBe('KBB')
  })

  it('replays the prompt on request, stopping the earlier playing first', () => {
    render()
    expect(player.stop).toHaveBeenCalledOnce()
    q('.flashcards-listen').click()
    expect(player.played).toHaveLength(2)
    expect(player.stop).toHaveBeenCalledTimes(2)
  })

  it('keeps the replay icon available while comparing with the model answers', () => {
    render()
    typeReply('Hallo')
    q('.flashcards-listen').click()
    expect(player.played).toHaveLength(2)
  })

  it('focuses the reply after it is sent, so the comparison is read in order', () => {
    render()
    typeReply('Hallo')
    expect(document.activeElement).toBe(q('.conversation-yours'))
  })

  it('takes a typed reply with suggestions off, and ignores an empty one', () => {
    render()
    const input = q<HTMLTextAreaElement>('.conversation-reply textarea')
    expect(input.getAttribute('autocomplete')).toBe('off')
    expect(input.spellcheck).toBe(false)
    expect(document.activeElement).toBe(input)
    typeReply('   ')
    expect(container.firstElementChild!.getAttribute('data-phase')).toBe('reply')
    typeReply('Ich möchte zum KBB.')
    expect(container.firstElementChild!.getAttribute('data-phase')).toBe('grade')
    expect(q('.conversation-your-text').textContent).toBe('Ich möchte zum KBB.')
  })

  it('times the reply from the end of the prompt audio', async () => {
    render()
    clock = 4000 // the prompt plays for 3 s
    player.finish()
    await flush()
    clock = 6500
    typeReply('Ich möchte zum KBB.')
    grade('Natural')
    expect(answers[0].responseMs).toBe(2500)
  })

  it('times from the end of the first playing, not a replay', async () => {
    render()
    clock = 3000
    player.finish()
    await flush()
    q('.flashcards-listen').click()
    clock = 5000
    player.finish()
    await flush()
    clock = 5500
    typeReply('Hallo')
    grade('Understood')
    expect(answers[0].responseMs).toBe(2500)
  })

  it('times a reply sent before the audio ends from when the prompt was shown', () => {
    render()
    clock = 1800
    typeReply('Hallo')
    grade('Missed')
    expect(answers[0].responseMs).toBe(800)
  })

  it('shows the translation and at least two model answers, then the three grades', () => {
    render()
    typeReply('Ich möchte zum KBB.')
    expect(q('.conversation-translation').textContent).toContain('Who are you here to see?')
    expect(qa('.conversation-models li').map((li) => li.textContent)).toEqual(anmelden.modelAnswers)
    expect(qa('.conversation-grade').map((b) => b.textContent)).toEqual(['Missed', 'Understood', 'Natural'])
    expect(q('.conversation-prompt').textContent).toBe(anmelden.prompt)
  })

  it('shows grammar feedback on a typed reply, apart from the self-grade (#169)', () => {
    render()
    typeReply('Ja, um meinen Handy')
    const grammar = q('.conversation-grammar')
    expect(grammar.dataset.status).toBe('issues')
    expect(q('.conversation-grammar-change del').textContent).toBe('um meinen Handy')
    expect(q('.conversation-grammar-change ins').textContent).toBe('um mein Handy')
    expect(q('.conversation-grammar-why').textContent).toContain('neuter (das Handy)')
    expect(q('.conversation-grammar-suggested').textContent).toBe('Suggested: Ja, um mein Handy')
    expect(grammar.textContent).toContain('grammar only, not whether your reply fits')
    // Its own panel, before the model answers; the self-grade is unchanged.
    expect(grammar.closest('.conversation-grades')).toBeNull()
    expect(grammar.compareDocumentPosition(q('.conversation-models')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    grade('Understood')
    expect(answers[0]).toMatchObject({ reply: { kind: 'typed', text: 'Ja, um meinen Handy' }, grade: 'understood' })
  })

  it('accepts a grammatical reply that differs from the model answers', () => {
    render()
    typeReply('Ich gehe heute zur Probe im zweiten Stock.')
    expect(q('.conversation-grammar').dataset.status).toBe('ok')
    expect(qa('.conversation-grammar-issues li')).toEqual([])
  })

  it('reviews and grades as before when the grammar check is unavailable', () => {
    render({
      checkGrammar: () => {
        throw new Error('unavailable')
      },
    })
    typeReply('Ja, um meinen Handy')
    expect(q('.conversation-grammar').dataset.status).toBe('unavailable')
    expect(qa('.conversation-models li')).toHaveLength(2)
    grade('Natural')
    qa('.conversation-branch')[1].click()
    expect(q('.conversation-prompt').textContent).toBe('Das KBB ist im zweiten Stock.')
  })

  it('leaves the grammar check out when it is turned off', () => {
    render({ checkGrammar: null })
    typeReply('Ja, um meinen Handy')
    expect(qa('.conversation-grammar')).toEqual([])
    expect(qa('.conversation-grade')).toHaveLength(3)
  })

  it('reports the self-grade once with the reply', () => {
    render()
    typeReply('Ich möchte zum KBB.')
    grade('Understood')
    grade('Natural')
    expect(answers).toHaveLength(1)
    expect(answers[0]).toMatchObject({
      node: { id: 'conv.anmelden' },
      reply: { kind: 'typed', text: 'Ich möchte zum KBB.' },
      grade: 'understood',
    })
  })

  it('branches on the chosen reply where replies are authored', () => {
    const conversation = render()
    typeReply('Ich möchte zum KBB.')
    grade('Natural')
    const branches = qa('.conversation-branch')
    expect(branches.map((b) => b.textContent)).toEqual(['Ich habe Probe.', 'Ich möchte zum KBB.'])
    branches[1].click()
    expect(q('.conversation-prompt').textContent).toBe('Das KBB ist im zweiten Stock.')
    expect(player.played.at(-1)).toEqual({ audioId: undefined, text: 'Das KBB ist im zweiten Stock.' })
    expect(conversation.path).toEqual(['conv.anmelden', 'conv.kbb'])
  })

  it('follows the other branch too', () => {
    const conversation = render()
    typeReply('Ich habe Probe.')
    grade('Natural')
    qa('.conversation-branch')[0].click()
    expect(conversation.path).toEqual(['conv.anmelden', 'conv.ausweis'])
  })

  it('ends after grading a prompt with no authored replies', () => {
    render({ startId: 'conv.kbb' })
    typeReply('Danke!')
    expect(completed).toBe(0)
    grade('Natural')
    expect(qa('.conversation-branch')).toEqual([])
    expect(completed).toBe(1)
    expect(container.firstElementChild!.getAttribute('data-complete')).toBe('true')
  })

  it('records while the keyboard\'s talk key is held, and keeps it to send when let go', async () => {
    const recording = new Blob(['audio'])
    const recorder: Recorder = { start: vi.fn(async () => {}), stop: vi.fn(async () => recording) }
    render({ recorder })
    const talk = q('.osk-talk')
    expect(talk.getAttribute('aria-label')).toBe('Hold to talk')
    expect(q('.conversation-reply').classList.contains('conversation-reply-talk')).toBe(true)
    talk.dispatchEvent(new Event('pointerdown', { cancelable: true }))
    expect(talk.getAttribute('aria-pressed')).toBe('true')
    await flush()
    expect(recorder.start).toHaveBeenCalledOnce()
    expect(q('.conversation-record-status').textContent).toBe('Recording…')
    talk.dispatchEvent(new Event('pointerup'))
    await flush()
    expect(recorder.stop).toHaveBeenCalledOnce()
    // Letting go never sends: Send does.
    expect(container.firstElementChild!.getAttribute('data-phase')).toBe('reply')
    expect(q('.conversation-record-status').textContent).toBe('Recorded. Send it, or type your reply.')
    send()
    expect(q('.conversation-your-audio')).not.toBeNull()
  })

  it('stops a push-to-talk recording let go before the microphone was ready', async () => {
    let ready = () => {}
    const recorder: Recorder = { start: vi.fn(() => new Promise<void>((r) => (ready = r))), stop: vi.fn(async () => new Blob(['a'])) }
    render({ recorder })
    const talk = q('.osk-talk')
    talk.dispatchEvent(new Event('pointerdown', { cancelable: true }))
    talk.dispatchEvent(new Event('pointerup'))
    ready()
    await flush()
    await flush()
    expect(recorder.stop).toHaveBeenCalledOnce()
    send()
    expect(q('.conversation-your-audio')).not.toBeNull()
  })

  /** A transcriber whose result is `text`. */
  const transcriberOf = (text: string | Error) => ({
    start: vi.fn(async () => {}),
    stop: vi.fn(async () => (text instanceof Error ? Promise.reject(text) : text)),
    abort: vi.fn(),
  })
  const seen = { seen: true, dismiss: () => {} }

  it('fills in the field with what was said when the talk key is let go, to check and send', async () => {
    const recording = new Blob(['audio'])
    const recorder: Recorder = { start: vi.fn(async () => {}), stop: vi.fn(async () => recording) }
    const transcriber = transcriberOf('Ich bin der neue Pianist')
    render({ recorder, transcriber, isOnline: () => true, speechNotice: seen })
    const talk = q('.osk-talk')
    talk.dispatchEvent(new Event('pointerdown', { cancelable: true }))
    await flush()
    expect(transcriber.start).toHaveBeenCalledOnce()
    talk.dispatchEvent(new Event('pointerup'))
    await flush()
    await flush()
    const input = q<HTMLTextAreaElement>('.conversation-reply textarea')
    expect(input.value).toBe('Ich bin der neue Pianist')
    expect(document.activeElement).toBe(input)
    expect(q('.conversation-record-status').textContent).toBe('Check it, then Send.')
    expect(container.firstElementChild!.getAttribute('data-phase')).toBe('reply')
    // Corrected, then sent: the text is the reply, with the recording to play back.
    input.value = 'Ich bin der neue Pianist.'
    send()
    expect(q('.conversation-your-text').textContent).toBe('Ich bin der neue Pianist.')
    expect(q('.conversation-your-audio')).not.toBeNull()
    expect(qa('.conversation-grammar')).toHaveLength(1)
    grade('Natural')
    expect(answers[0].reply).toEqual({ kind: 'typed', text: 'Ich bin der neue Pianist.', audio: recording })
  })

  it('adds what was said to what is already typed', async () => {
    const recorder: Recorder = { start: async () => {}, stop: async () => new Blob(['a']) }
    render({ recorder, transcriber: transcriberOf('Pianist'), isOnline: () => true, speechNotice: seen })
    const input = q<HTMLTextAreaElement>('.conversation-reply textarea')
    input.value = 'Ich bin der neue '
    q('.conversation-record').click()
    await flush()
    q('.conversation-record').click()
    await flush()
    await flush()
    expect(input.value).toBe('Ich bin der neue Pianist')
  })

  it('keeps the recording to send when the words could not be made out', async () => {
    const recorder: Recorder = { start: async () => {}, stop: async () => new Blob(['a']) }
    render({ recorder, transcriber: transcriberOf(new Error('network')), isOnline: () => true, speechNotice: seen })
    q('.conversation-record').click()
    await flush()
    q('.conversation-record').click()
    await flush()
    await flush()
    expect(q<HTMLTextAreaElement>('.conversation-reply textarea').value).toBe('')
    expect(q('.conversation-record-status').textContent).toContain("Couldn't make out the words")
    send()
    expect(q('.conversation-your-audio')).not.toBeNull()
  })

  it('does not transcribe offline, or before the privacy note is acknowledged', async () => {
    const recorder: Recorder = { start: async () => {}, stop: async () => new Blob(['a']) }
    const offline = transcriberOf('Hallo')
    render({ recorder, transcriber: offline, isOnline: () => false, speechNotice: seen })
    expect(qa('.conversation-notice')).toEqual([])
    q('.conversation-record').click()
    await flush()
    expect(offline.start).not.toHaveBeenCalled()

    container.replaceChildren()
    const transcriber = transcriberOf('Hallo')
    const dismiss = vi.fn()
    const notice = { seen: false, dismiss: () => { notice.seen = true; dismiss() } }
    render({ recorder, transcriber, isOnline: () => true, speechNotice: notice })
    expect(q('.conversation-notice').textContent).toContain('Google')
    q('.conversation-record').click()
    await flush()
    expect(transcriber.start).not.toHaveBeenCalled()
    q('.conversation-record').click()
    await flush()
    q('.speaking-notice-dismiss').click()
    expect(dismiss).toHaveBeenCalledOnce()
    expect(qa('.conversation-notice')).toEqual([])
    q('.conversation-record').click()
    await flush()
    expect(transcriber.start).toHaveBeenCalledOnce()
  })

  it('plays a model answer from its speaker icon', async () => {
    render()
    typeReply('Hallo')
    const icons = qa('.conversation-model-listen')
    expect(icons).toHaveLength(2)
    const { modelAnswers } = nodes.find((n) => n.id === 'conv.anmelden')!
    expect(icons[0].getAttribute('aria-label')).toBe(`Hear “${modelAnswers[0]}”`)
    icons[1].click()
    // In the learner's voice: its generated clip, if there is one, else speech.
    expect(player.played.at(-1)).toEqual({ audioId: 'tts.conv.anmelden.answer.2', text: modelAnswers[1] })
  })

  it('has no talk key without a recorder', () => {
    render()
    expect(container.querySelector('.osk-talk')).toBeNull()
  })

  it('records a spoken reply and plays it back next to the model answers', async () => {
    const recording = new Blob(['audio'], { type: 'audio/webm' })
    const recorder: Recorder = { start: vi.fn(async () => {}), stop: vi.fn(async () => recording) }
    render({ recorder })
    clock = 2000
    player.finish()
    await flush()
    const record = q('.conversation-record')
    expect(record.textContent).toBe('Record')
    record.click()
    await flush()
    expect(recorder.start).toHaveBeenCalledOnce()
    expect(record.textContent).toBe('Stop')
    expect(record.getAttribute('aria-pressed')).toBe('true')
    record.click()
    await flush()
    expect(recorder.stop).toHaveBeenCalledOnce()
    expect(record.textContent).toBe('Record')
    // Timed to Send.
    clock = 5000
    send()
    expect(q<HTMLAudioElement>('.conversation-your-audio').getAttribute('src')).toBe('blob:recording')
    expect(qa('.conversation-models li')).toHaveLength(2)
    // A recording has no transcript to check.
    expect(qa('.conversation-grammar')).toEqual([])
    grade('Natural')
    expect(answers[0]).toMatchObject({ reply: { kind: 'spoken', audio: recording }, grade: 'natural', responseMs: 3000 })
  })

  it('says so and keeps typing available when the microphone is refused', async () => {
    const recorder: Recorder = { start: async () => Promise.reject(new Error('denied')), stop: async () => new Blob() }
    render({ recorder })
    q('.conversation-record').click()
    await flush()
    expect(q('.conversation-record-status').textContent).toContain("Can't use the microphone")
    expect(q('.conversation-record').textContent).toBe('Record')
    typeReply('Hallo')
    expect(container.firstElementChild!.getAttribute('data-phase')).toBe('grade')
  })

  it('stops the prompt when recording starts', async () => {
    const recorder: Recorder = { start: vi.fn(async () => {}), stop: vi.fn(async () => new Blob()) }
    render({ recorder })
    player.stop.mockClear()
    q('.conversation-record').click()
    expect(player.stop).toHaveBeenCalledOnce()
    await flush()
    expect(recorder.start).toHaveBeenCalledOnce()
  })

  it('releases the microphone when a typed reply is sent while it is starting', async () => {
    let started = () => {}
    const recorder: Recorder = {
      start: vi.fn(() => new Promise<void>((resolve) => (started = resolve))),
      stop: vi.fn(async () => new Blob()),
    }
    render({ recorder })
    const record = q('.conversation-record')
    record.click()
    record.click() // a second click while starting is ignored
    expect(recorder.start).toHaveBeenCalledOnce()
    typeReply('Hallo')
    expect(container.firstElementChild!.getAttribute('data-phase')).toBe('grade')
    expect(recorder.stop).not.toHaveBeenCalled()
    started()
    await flush()
    expect(recorder.stop).toHaveBeenCalledOnce()
    expect(record.textContent).toBe('Record')
  })

  it('revokes the recording URL when moving to the next prompt', async () => {
    const revokeObjectUrl = vi.fn()
    const recorder: Recorder = { start: async () => {}, stop: async () => new Blob(['audio']) }
    render({ recorder, revokeObjectUrl })
    q('.conversation-record').click()
    await flush()
    q('.conversation-record').click()
    await flush()
    send()
    grade('Natural')
    expect(revokeObjectUrl).not.toHaveBeenCalled()
    qa('.conversation-branch')[0].click()
    expect(revokeObjectUrl).toHaveBeenCalledWith('blob:recording')
  })

  it('stops a recording in progress when a typed reply is sent', async () => {
    const recorder: Recorder = { start: vi.fn(async () => {}), stop: vi.fn(async () => new Blob()) }
    render({ recorder })
    q('.conversation-record').click()
    await flush()
    typeReply('Hallo')
    expect(recorder.stop).toHaveBeenCalledOnce()
  })

  it('offers typed replies only without a recorder', () => {
    render()
    expect(qa('.conversation-record')).toEqual([])
  })

  it('rejects a node with fewer than two model answers or a broken branch', () => {
    expect(() => render({ nodes: [{ ...kbb, modelAnswers: ['Danke!'] }], startId: 'conv.kbb' })).toThrow(/2 model answers/)
    expect(() => render({ nodes: [anmelden, kbb], startId: 'conv.anmelden' })).toThrow(/unknown node conv.ausweis/)
    expect(() => render({ startId: 'conv.missing' })).toThrow(/Unknown conversation node/)
  })
})

describe('createPromptPlayer', () => {
  const clips: AudioClip[] = [{ id: 'audio.anmelden', file: 'audio/anmelden.mp3', source: 'tts' }]

  it('plays the clip to the end', async () => {
    const playUrl = vi.fn(async () => {})
    const speak = vi.fn(async () => {})
    await createPromptPlayer({ clips, base: '/probe', playUrl, speak })({ audioId: 'audio.anmelden', text: 'Hallo' })
    expect(playUrl).toHaveBeenCalledWith('/probe/content/audio/anmelden.mp3')
    expect(speak).not.toHaveBeenCalled()
  })

  it('stops the earlier clip before a replay, without falling back to speech for it', async () => {
    const events: string[] = []
    const pending: { reject: (e: Error) => void }[] = []
    const playUrl = vi.fn(
      () =>
        new Promise<void>((_, reject) => {
          events.push('play')
          pending.push({ reject })
        }),
    )
    const speak = vi.fn(async () => {})
    const stop = vi.fn(() => events.push('stop'))
    const player = createPromptPlayer({ clips, base: '/', playUrl, speak, stop })
    const first = player({ audioId: 'audio.anmelden', text: 'Hallo' })
    void player({ audioId: 'audio.anmelden', text: 'Hallo' })
    expect(events).toEqual(['stop', 'play', 'stop', 'play'])
    // The interrupted clip rejecting (e.g. an aborted play()) must not start speech.
    pending[0].reject(new Error('aborted'))
    await first
    expect(speak).not.toHaveBeenCalled()
  })

  it('stop() stops playback', () => {
    const stop = vi.fn()
    const player = createPromptPlayer({ clips, base: '/', playUrl: async () => {}, speak: async () => {}, stop })
    player.stop?.()
    expect(stop).toHaveBeenCalledOnce()
  })

  it('settles the default clip player when the clip is paused, so the reply timer starts', async () => {
    const instances: EventTarget[] = []
    class FakeAudio extends EventTarget {
      constructor(public src: string) {
        super()
        instances.push(this)
      }
      play() {
        return Promise.resolve()
      }
      pause() {
        this.dispatchEvent(new Event('pause'))
      }
    }
    vi.stubGlobal('Audio', FakeAudio)
    try {
      const speak = vi.fn(async () => {})
      const player = createPromptPlayer({ clips, base: '/', speak })
      const first = player({ audioId: 'audio.anmelden', text: 'Hallo' })
      void player({ audioId: 'audio.anmelden', text: 'Hallo' })
      await first
      expect(instances).toHaveLength(2)
      expect(speak).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('speaks the text when there is no clip or it cannot be played', async () => {
    const speak = vi.fn(async () => {})
    const player = createPromptPlayer({ clips, base: '/', playUrl: () => Promise.reject(new Error('offline')), speak })
    await player({ text: 'Ohne Clip' })
    await player({ audioId: 'audio.anmelden', text: 'Mit Clip' })
    expect(speak.mock.calls).toEqual([['Ohne Clip'], ['Mit Clip']])
  })
})
