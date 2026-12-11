import './style.css'
import { registerSW } from 'virtual:pwa-register'
import { mountShell } from './shell/shell'
import { createUpdatePrompt } from './shell/update-prompt'
import type { PackManifest } from './content/packs'
import type { ContentBundle } from './content/schema'
import { cuePlayer, setCuePlayer } from './feedback/cues'
import { bindFeedbackToggles, browserFeedbackEnvironment, createFeedback, createFeedbackSettings } from './feedback/feedback'
import { openLearnerRepository } from './learner/idb'
import type { CastEntry } from './content/characters'
import { createMediaRecorder, createPromptPlayer, type PlayPrompt } from './learn/conversation'
import { loadSpeechNotice, type SpeechNotice } from './learn/speaking-prompt'
import { createSpeechTranscriber } from './learn/speech-recognition'
import { createRewards } from './progress/checkpoint'
import { mountSpeed } from './minigames/speed'
import { mountPhrasebook } from './phrasebook/phrasebook'
import { mountReviews } from './reviews/reviews'
import { mountProgress } from './progress/progress'
import { mountSyllabus } from './syllabus/syllabus'
import { mountToday } from './today/today'
import { mountDailyMinutesSetting } from './today/daily-minutes-setting'
import { AUDIO_CACHE } from './offline/audio-packs'
import { renderPack } from './offline/pack-ui'
import { persistenceLabel, requestPersistence } from './offline/storage'
import { mountBackup } from './settings/backup'
import { mountKeyboardSetting } from './settings/keyboard'
import { mountLetterHintsSetting } from './settings/letter-hints'
import { createLessonMediaService } from './media/media'
import { mountVideos } from './video-feed/videos'
import { speedReactionHost } from './media/character-reaction'
import { captureLogs, createLogBuffer } from './report/log'
import { mountReport } from './report/report-ui'
import { createVideoCard } from './today/video-card'
import { loadTodayPlan } from './today/plan'
import { logSessionStep } from './today/session'
import { mountCourse } from './today/course'
import { mountSessionBar } from './shell/session-bar'
import { trackKeyboardInset } from './shell/keyboard-inset'
import { isLessonActive } from './shell/lesson'
import { nestedPath, parseHash } from './shell/routes'

// Recent console messages and errors, kept in memory for feedback reports (#85).
const logs = createLogBuffer()
captureLogs(window, logs)

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

const base = import.meta.env.BASE_URL

// Syllabus: tracks and lessons from the precached content bundle, with the learner's progress.
const content = fetch(`${base}content/bundle.json`).then((response) => {
  if (!response.ok) throw new Error(String(response.status))
  return response.json() as Promise<ContentBundle>
})
const repo = openLearnerRepository()
void mountKeyboardSetting($<HTMLSelectElement>('setting-keyboard'), $('keyboard-status'), repo)
void mountLetterHintsSetting($<HTMLInputElement>('setting-letter-hints'), $('letter-hints-status'), repo)

// Haptics and sound: one helper for every reward, following the Settings toggles.
// Screens that play rewards are given `feedback`: the checkpoint after a lesson gets
// `createRewards(feedback)`.
const feedbackSettings = createFeedbackSettings(repo)
const feedback = createFeedback(browserFeedbackEnvironment(window), feedbackSettings.get)
// Right/wrong chimes and the end-of-session fanfare (src/feedback/cues.ts).
setCuePlayer(cuePlayer(feedback))

// The cast (precached with the content), for speaker names in conversations and scenes, scene
// pose images, and the minigames' character pictures (their content-hashed URLs).
const cast = fetch(`${base}content/cast.json`)
  .then((response) => (response.ok ? (response.json() as Promise<CastEntry[]>) : undefined))
  .catch(() => undefined)

// Spoken conversation replies, in lessons and reviews.
const recorder = createMediaRecorder()
// Spoken replies turned into text in the reply field, to check before sending (online, in
// browsers with speech recognition), after a one-time privacy note.
const transcriber = createSpeechTranscriber()
const speechNotice: SpeechNotice = {
  seen: false,
  dismiss() {
    speechNotice.seen = true
    void notice.then((n) => n.dismiss()).catch(() => undefined)
  },
}
const notice = repo.then(loadSpeechNotice)
void notice.then((n) => (speechNotice.seen ||= n.seen)).catch(() => undefined)

// Spoken reward lines at the checkpoint (#109): the character's generated clip, or speech,
// only while sound is on.
let rewardPlayer: PlayPrompt | undefined
const playRewardLine: PlayPrompt = Object.assign(
  async (line: { audioId?: string; text: string }) => {
    rewardPlayer ??= createPromptPlayer({ clips: (await content).audio, base })
    await rewardPlayer(line)
  },
  { stop: () => rewardPlayer?.stop?.() },
)
const rewards = createRewards(feedback, { play: playRewardLine, enabled: () => feedbackSettings.get().sound })

// Character media (#116): one service, so a Speed round's host isn't the last lesson's host.
const lessonMedia = createLessonMediaService()

// Lessons play their exercises on the lesson screen, then show the checkpoint.
const syllabus = mountSyllabus({
  root: $('syllabus'),
  win: window,
  content,
  repo,
  // Each lesson picks its host character and checkpoint scenes and prefetches them (#116); the
  // checkpoint plays the scene for how the lesson went (#109).
  lessons: {
    base,
    recorder,
    transcriber,
    speechNotice,
    cast,
    rewards,
    media: lessonMedia,
    // The host's reactions during exercises follow the Character reactions setting (#117).
    reactionsOn: () => feedbackSettings.get().reactions,
    // Scene lines follow the Sound setting, once the stored value has loaded.
    soundOn: () => feedbackSettings.ready.then(() => feedbackSettings.get().sound),
  },
})

// Today: the day's minutes and one Continue button that plays the session's next step.
const today = mountToday({ root: $('today'), content, repo })

// Today's session, for the screens that end a step (drills, games) to offer Continue.
const session = {
  log: async (kind: 'speed' | 'bonus' | 'video') => logSessionStep(await repo, kind, Date.now()),
  plan: async () => (await loadTodayPlan(await content, await repo, Date.now())).session,
}

// Videos: today's video (a bonus step of the session), then the liked ones, to rewatch without questions.
let castMembers: readonly CastEntry[] = []
void cast.then((c) => (castMembers = c ?? []))
const todayVideo = createVideoCard(
  document,
  { base, now: Date.now, member: (id) => castMembers.find((c) => c.characterId === id) },
  { repo },
)
const videos = mountVideos({ root: $('videos'), repo, base, today: todayVideo, onShow: () => void session.log('video').catch(() => undefined) })

// Reviews: a session of the cards due, started from Today's Reviews card.
const reviews = mountReviews({ root: $('reviews'), content, repo, base, recorder, transcriber, speechNotice, cast })

// Phrasebook: every vocab item, searchable by German or English, with audio and "Add to review".
const phrasebook = mountPhrasebook({ root: $('phrasebook'), content, repo, base })

// Progress: earned module pictures and the speed metric, from the learner's stored progress.
const progress = mountProgress({ root: $('progress'), repo, content, cast, base })

// Speed: the Speed drills and the minigames, reading the same content bundle. Reached from
// Today. Drill answers are stored as attempts, so they show on Progress.
// A timed game's host character shows time running out (#117), following the Character reactions setting.
const speed = mountSpeed({
  root: $('speed'),
  win: window,
  content,
  repo,
  base,
  cast,
  reactions: () => speedReactionHost(document, lessonMedia, { enabled: () => feedbackSettings.get().reactions }),
  session,
})

// In a session: while a lesson, review session or drill is under way, a ✕ and the activity's
// progress ("4 of 12", a segment per question) replace the brand and the tab bar.
mountSessionBar({ doc: document })
// The ä ö ü ß keys sit just above the phone keyboard.
trackKeyboardInset(window)

// Course: the syllabus's top level also shows the 5-day plan and links to Progress and to the drills and games.
const course = mountCourse({ root: $('course-extras'), content, repo })

// App shell: tab bar (Today, Course, Phrasebook), Feedback and the header's menu (Settings, Videos),
// the screens a session step opens (Reviews, Speed, Videos), Progress, and hash routes.
mountShell(document, window, (screen) => {
  closeMenu()
  void today.onScreen(screen)
  void course.onScreen(screen)
  void syllabus.onScreen(screen)
  void phrasebook.onScreen(screen)
  void progress.onScreen(screen)
  void speed.onScreen(screen)
  void reviews.onScreen(screen)
  void videos.onScreen(screen)
})

// The header's menu closes once something in it is chosen.
function closeMenu() {
  document.querySelector<HTMLDetailsElement>('.app-menu')?.removeAttribute('open')
}
document.querySelector('.app-menu-items')?.addEventListener('click', (event) => {
  if ((event.target as Element).closest('a, button')) closeMenu()
})

// Connectivity indicator: shown only when offline.
const status = $('status')
const renderStatus = () => {
  status.textContent = navigator.onLine ? '' : 'Offline'
  status.hidden = navigator.onLine
}
addEventListener('online', renderStatus)
addEventListener('offline', renderStatus)
renderStatus()

// Service worker: prompt before activating a new version so a drill isn't interrupted.
// The prompt is held back while a lesson is active.
const updatePrompt = createUpdatePrompt($('update'), $('update-announcer'))
const updateSW = registerSW({
  onNeedRefresh() {
    updatePrompt.needRefresh()
  },
  onOfflineReady() {},
})
$('reload').addEventListener('click', () => updateSW(true))

// Android install prompt
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}
let deferred: BeforeInstallPromptEvent | null = null
const installBtn = $<HTMLButtonElement>('install')
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  deferred = e as BeforeInstallPromptEvent
  installBtn.hidden = false
})
installBtn.addEventListener('click', async () => {
  if (!deferred) return
  await deferred.prompt()
  await deferred.userChoice
  deferred = null
  installBtn.hidden = true
})
addEventListener('appinstalled', () => {
  installBtn.hidden = true
})

// Settings: daily practice minutes, which size Today's goal.
void mountDailyMinutesSetting($('daily-minutes'), repo)

// Settings: ask the browser not to evict cached content under storage pressure, and show the result.
requestPersistence(navigator.storage).then((result) => {
  $('persistence').textContent = persistenceLabel[result]
})

// Settings: audio packs, downloaded per track. Sizes come from the precached pack manifest.
const packsStatus = $('packs-status')
const packList = $('packs')
const packsAnnouncer = $('packs-announcer')

async function renderPacks() {
  if (!('caches' in window)) {
    packsStatus.textContent = 'Audio downloads are not supported by this browser.'
    return
  }
  try {
    const response = await fetch(`${base}content/packs.json`)
    if (!response.ok) throw new Error(String(response.status))
    const manifest = (await response.json()) as PackManifest
    const cache = await caches.open(AUDIO_CACHE)
    packsStatus.textContent = 'Download a module’s audio to practise it offline.'
    for (const pack of manifest.packs) {
      await renderPack(pack, { list: packList, announcer: packsAnnouncer, cache, fetchFn: (url) => fetch(url), base })
    }
  } catch {
    packsStatus.textContent = 'Audio packs are unavailable right now.'
  }
}
renderPacks()

// Settings: sound, haptics and character reactions toggles.
const toggleNames = { sound: 'Sound effects', haptics: 'Vibration', reactions: 'Character reactions' }
const togglesAnnouncer = $('toggles-announcer')
void bindFeedbackToggles(
  {
    sound: $<HTMLInputElement>('setting-sound'),
    haptics: $<HTMLInputElement>('setting-haptics'),
    reactions: $<HTMLInputElement>('setting-reactions'),
  },
  feedbackSettings,
  {
    // Cleared on every change, so a stale error goes and a repeated failure is announced again.
    onChange: () => {
      togglesAnnouncer.textContent = ''
    },
    onError: (kind) => {
      togglesAnnouncer.textContent = `${toggleNames[kind]} could not be saved. It is ${feedbackSettings.get()[kind] ? 'on' : 'off'} until you close the app.`
    },
  },
)

// Settings: export progress to a file and import it (e.g. on a new phone), until sync exists.
mountBackup({ root: $('backup'), repo })

// Feedback (#85): the header's Feedback button (beside the ⋯ menu) opens a report that is sent as a pre-filled
// GitHub issue. The report explains that a free GitHub account is needed.
mountReport({
  doc: document,
  button: $<HTMLButtonElement>('report-open'),
  logs,
  isOnline: () => navigator.onLine,
  open: (url) => {
    window.open(url, '_blank', 'noopener')
  },
  getContext: () => {
    const hash = location.hash || '#/'
    const active = isLessonActive()
    const screen = parseHash(hash)
    const lessonId = active && screen === 'syllabus' ? nestedPath(hash)[0] : undefined
    const card = active ? document.querySelector<HTMLElement>(`[data-screen="${screen}"]:not([hidden]) [data-report-card-id]`) : null
    const question = card?.dataset.reportCardId ? { id: card.dataset.reportCardId, prompt: card.dataset.reportPrompt } : undefined
    return {
      route: hash,
      lessonId,
      question,
      appVersion: __APP_VERSION__,
      browser: navigator.userAgent,
      viewport: `${innerWidth}×${innerHeight}`,
    }
  },
  // Only what helps reproduce a problem; no progress or other learner data.
  getState: () => ({
    screen: parseHash(location.hash),
    lessonActive: isLessonActive(),
    online: navigator.onLine,
    installed: matchMedia('(display-mode: standalone)').matches,
    serviceWorker: Boolean(navigator.serviceWorker?.controller),
    settings: feedbackSettings.get(),
    language: navigator.language,
  }),
})
