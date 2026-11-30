import './style.css'
import { registerSW } from 'virtual:pwa-register'
import { mountShell } from './shell/shell'
import { createUpdatePrompt } from './shell/update-prompt'
import { isLessonActive, onLessonActiveChange } from './shell/lesson'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

// App shell: tab bar (Today, Syllabus, Phrasebook, Progress), Settings, and hash routes.
mountShell(document, window)

// Connectivity indicator
const status = $('status')
const renderStatus = () => {
  status.textContent = navigator.onLine ? 'Online' : 'Offline: running from cache'
}
addEventListener('online', renderStatus)
addEventListener('offline', renderStatus)
renderStatus()

// Service worker: prompt before activating a new version so a drill isn't interrupted.
// The prompt is held back while a lesson is active.
const updatePrompt = createUpdatePrompt($('update'))
updatePrompt.setLessonActive(isLessonActive())
onLessonActiveChange((active) => updatePrompt.setLessonActive(active))
const updateSW = registerSW({
  onNeedRefresh() {
    updatePrompt.needRefresh()
  },
  onOfflineReady() {
    status.textContent = 'Ready to work offline'
  },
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

// Ask the browser not to evict cached content under storage pressure (best effort).
navigator.storage?.persist?.()
