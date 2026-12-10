import { availableVideo, keepVideo, type VideoProgress } from './cache'
import type { VideoPost } from './model'

export interface VideoAnswer {
  question: number
  choice: number | null
  correct: boolean
  responseMs: number
  at: number
}
export type VideoMode = { kind: 'feed'; answerMs: number } | { kind: 'lesson' } | { kind: 'collection' }
export interface VideoPlayerOptions {
  root: HTMLElement
  post: VideoPost
  base: string
  mode: VideoMode
  now?: () => number
  resolveUrl?: (url: string) => Promise<string | null>
  cacheVideo?: (url: string, signal?: AbortSignal, onProgress?: VideoProgress) => Promise<boolean>
  onAnswer?: (answer: VideoAnswer) => Promise<void>
  onComplete?: (answers: readonly VideoAnswer[]) => Promise<void> | void
  onUnavailable?: () => void
  onError?: () => void
}
export interface VideoPlayer { stop(): void }

/** One playback/quiz implementation. Feed timing and lesson pacing are explicit policies. */
export function renderVideoPost({
  root, post, base, mode, now = Date.now, resolveUrl = availableVideo, cacheVideo = keepVideo,
  onAnswer, onComplete, onUnavailable, onError,
}: VideoPlayerOptions): VideoPlayer {
  const doc = root.ownerDocument
  const win = doc.defaultView!
  const controller = new AbortController()
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
  }
  let stopped = false
  let unavailable = false
  let quiz = false
  let busy = false
  let frame: number | undefined
  let interval: ReturnType<typeof setInterval> | undefined
  let questionIndex = 0
  let shownAt = 0
  let remaining = mode.kind === 'feed' ? mode.answerMs : Infinity
  let deadline = 0
  let spent = 0
  const answers: VideoAnswer[] = []
  const url = new URL(`${base}${post.src}`, doc.baseURI).href

  const video = el('video', undefined, 'video-post-video')
  video.width = post.width
  video.height = post.height
  // Controls appear once there is something to play (see the src assignment at the end).
  video.controls = false
  video.playsInline = true
  video.preload = 'metadata'
  if (post.poster) video.poster = `${base}${post.poster}`
  video.setAttribute('aria-label', `Video by @${post.username}`)
  const mediaStatus = el('p', 'Loading video…', 'video-media-status')
  mediaStatus.setAttribute('role', 'status')
  const cacheStatus = el('p', 'Video downloads when you watch it.', 'video-cache-status')
  const quizRoot = el('div', undefined, 'video-quiz')
  const timer = el('p', undefined, 'video-question-timer')
  timer.setAttribute('role', 'timer')
  timer.setAttribute('aria-live', 'off')
  root.replaceChildren(video, mediaStatus, cacheStatus, quizRoot)

  const clearClock = () => {
    if (interval !== undefined) clearInterval(interval)
    if (frame !== undefined) win.cancelAnimationFrame(frame)
    interval = undefined
    frame = undefined
  }
  const failMedia = () => {
    if (stopped || unavailable || quiz) return
    unavailable = true
    clearClock()
    video.pause()
    video.hidden = true
    mediaStatus.textContent = globalThis.navigator?.onLine === false
      ? 'This video hasn’t been downloaded. Connect to watch it, then it will be available offline.'
      : 'This video is unavailable right now. Try another post, or retry when your connection is ready.'
    cacheStatus.textContent = ''
    onUnavailable?.()
  }

  const startClock = () => {
    clearClock()
    // Closed until the frame below opens the window (also when returning from the background).
    for (const button of quizRoot.querySelectorAll('button')) button.disabled = true
    if (stopped || busy || doc.hidden) return
    // Choices have been attached and painted before the answer window begins.
    frame = win.requestAnimationFrame(() => {
      frame = undefined
      if (stopped || busy || doc.hidden) return
      // The answer window is open: choices take answers from now on (see showQuestion).
      for (const button of quizRoot.querySelectorAll('button')) button.disabled = false
      shownAt = now()
      deadline = shownAt + remaining
      if (mode.kind !== 'feed') return
      const tick = () => {
        if (stopped || busy) return
        const left = Math.max(0, deadline - now())
        timer.textContent = `${Math.ceil(left / 1000)} s left`
        if (left === 0) void submit(null)
      }
      tick()
      if (!busy && !stopped) interval = setInterval(tick, 100)
    })
  }

  const showQuestion = () => {
    if (stopped) return
    busy = false
    remaining = mode.kind === 'feed' ? mode.answerMs : Infinity
    spent = 0
    const question = post.questions[questionIndex]
    const heading = el('h4', `Question ${questionIndex + 1} of 2: ${question.prompt}`)
    heading.tabIndex = -1
    const choices = el('div', undefined, 'video-choices')
    choices.setAttribute('role', 'group')
    choices.setAttribute('aria-label', question.prompt)
    for (const [index, choice] of question.choices.entries()) {
      const button = el('button', choice)
      button.type = 'button'
      // Enabled when the answer window opens (startClock). Until then submit() ignores answers,
      // so an enabled button there would silently drop a press.
      button.disabled = true
      button.addEventListener('click', () => void submit(index))
      choices.append(button)
    }
    timer.textContent = mode.kind === 'feed' ? `${Math.ceil(mode.answerMs / 1000)} s left` : 'Take your time. You can replay the video.'
    quizRoot.replaceChildren(heading, timer, choices)
    mediaStatus.textContent = 'Choose one answer.'
    heading.focus({ preventScroll: true })
    quizRoot.scrollIntoView?.({ block: 'nearest', behavior: 'instant' })
    startClock()
  }

  async function submit(choice: number | null) {
    if (stopped || busy || !quiz || doc.hidden || frame !== undefined) return
    // A click after the deadline is a timeout, even before the next timer tick.
    if (mode.kind === 'feed' && now() >= deadline) choice = null
    busy = true
    clearClock()
    for (const button of quizRoot.querySelectorAll('button')) button.disabled = true
    const at = now()
    const answer: VideoAnswer = {
      question: questionIndex, choice, at,
      correct: choice !== null && choice === post.questions[questionIndex].answerIndex,
      responseMs: Math.max(0, spent + at - shownAt),
    }
    mediaStatus.textContent = 'Saving answer…'
    timer.textContent = ''
    try {
      await onAnswer?.(answer)
      if (stopped) return
      answers.push(answer)
      if (++questionIndex < post.questions.length) showQuestion()
      else {
        quizRoot.replaceChildren()
        mediaStatus.textContent = 'Answers saved.'
        await onComplete?.(answers)
      }
    } catch {
      if (stopped) return
      quizRoot.replaceChildren()
      mediaStatus.textContent = `Your progress couldn’t be saved. Reopen the ${mode.kind === 'lesson' ? 'lesson' : 'feed'} to try again.`
      onError?.()
    }
  }

  const ended = () => {
    if (stopped || quiz || unavailable || mode.kind === 'collection') return
    quiz = true
    if (mode.kind === 'feed') video.controls = false
    showQuestion()
  }
  const playing = () => {
    if (stopped || (quiz && mode.kind === 'feed')) video.pause()
    else mediaStatus.textContent = mode.kind === 'collection' ? 'Liked video' : 'Listen closely. Two questions follow the video.'
  }
  const ready = () => {
    if (stopped || unavailable) return
    if (!quiz) mediaStatus.textContent = 'Ready. Play the video to listen.'
  }
  /**
   * Save the full video before the element first requests it, so that one load reads one source.
   * The service worker answers feed-video range requests from the cache once a copy is there, with
   * a constructed 206 response. Chromium's media loader rejects a load whose first ranges came from
   * the network and later ones from such a response (PIPELINE_ERROR_READ, "data source error"), so
   * saving the copy while a network load was still buffering broke playback.
   * Playback waits for the download, so the status line says so and shows progress when known.
   */
  const saveVideo = async (): Promise<void> => {
    mediaStatus.textContent = 'Downloading video… It plays when ready.'
    cacheStatus.textContent = 'Saving video for offline…'
    let step = -1
    let settled = false
    const progress = (fraction: number) => {
      // Whole tens only, so the polite status region isn't re-announced for every chunk.
      const next = Math.floor(fraction * 10)
      if (stopped || settled || next === step) return
      step = next
      mediaStatus.textContent = `Downloading video… ${next * 10}%. It plays when ready.`
    }
    let saved = false
    try {
      saved = await cacheVideo(url, controller.signal, progress)
    } catch {
      settled = true
      // Rare mixed-source path: keepVideo's fetch goes through the service worker, whose CacheFirst
      // route also saves the response. If our put failed while that one is still in progress, a
      // later range of this network load can come from the new cached copy (the #142 failure).
      if (stopped) return
      mediaStatus.textContent = 'Loading video…'
      cacheStatus.textContent = 'Couldn’t save this video for offline. You can still watch it online.'
      return
    }
    settled = true
    if (stopped) return
    mediaStatus.textContent = 'Loading video…'
    cacheStatus.textContent = saved ? 'Available offline' : 'Couldn’t save this video for offline.'
  }
  const visibility = () => {
    if (doc.hidden) {
      video.pause()
      if (quiz && !busy) {
        if (frame === undefined) {
          spent += Math.max(0, now() - shownAt)
          remaining = Math.max(0, deadline - now())
        }
        clearClock()
      }
    } else if (quiz && !busy) startClock()
  }
  video.addEventListener('ended', ended)
  video.addEventListener('play', playing)
  video.addEventListener('canplay', ready)
  video.addEventListener('loadedmetadata', ready)
  video.addEventListener('error', failMedia)
  doc.addEventListener('visibilitychange', visibility)

  void resolveUrl(url).then(async (src) => {
    if (stopped) return
    if (!src) return failMedia()
    await saveVideo()
    if (stopped || unavailable) return
    video.src = src
    video.controls = !(quiz && mode.kind === 'feed')
  }).catch(failMedia)

  return {
    stop() {
      if (stopped) return
      stopped = true
      clearClock()
      controller.abort()
      doc.removeEventListener('visibilitychange', visibility)
      video.removeEventListener('ended', ended)
      video.removeEventListener('play', playing)
      video.removeEventListener('canplay', ready)
      video.removeEventListener('loadedmetadata', ready)
      video.removeEventListener('error', failMedia)
      video.pause()
      video.removeAttribute('src')
      video.load()
    },
  }
}
