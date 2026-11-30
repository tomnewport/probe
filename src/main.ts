import './style.css'
import { registerSW } from 'virtual:pwa-register'
import type { AudioPack, PackManifest } from './content/packs'
import { AUDIO_CACHE, downloadPack, formatBytes, isPackDownloaded } from './offline/audio-packs'
import { persistenceLabel, requestPersistence } from './offline/storage'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

// Connectivity indicator
const status = $('status')
const renderStatus = () => {
  status.textContent = navigator.onLine ? 'Online' : 'Offline: running from cache'
}
addEventListener('online', renderStatus)
addEventListener('offline', renderStatus)
renderStatus()

// Service worker: prompt before activating a new version so a drill isn't interrupted.
const updateBox = $('update')
const updateSW = registerSW({
  onNeedRefresh() {
    updateBox.hidden = false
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

// Settings: ask the browser not to evict cached content under storage pressure, and show the result.
requestPersistence(navigator.storage).then((result) => {
  $('persistence').textContent = persistenceLabel[result]
})

// Settings: audio packs, downloaded per track. Sizes come from the precached pack manifest.
const base = import.meta.env.BASE_URL
const packsStatus = $('packs-status')
const packList = $('packs')

async function renderPack(pack: AudioPack, cache: Cache) {
  const item = document.createElement('li')
  const label = document.createElement('span')
  const button = document.createElement('button')
  label.textContent = pack.title
  item.append(label, button)
  packList.append(item)

  const show = (text: string, disabled: boolean) => {
    button.textContent = text
    button.disabled = disabled
  }
  if (pack.files.length === 0) return show('No audio yet', true)
  if (await isPackDownloaded(pack, cache, base)) return show(`Downloaded (${formatBytes(pack.bytes)})`, true)
  show(`Download ${formatBytes(pack.bytes)}`, false)
  button.addEventListener('click', async () => {
    try {
      await downloadPack(pack, cache, (url) => fetch(url), base, (done, total) =>
        show(`Downloading… ${formatBytes(done)} of ${formatBytes(total)}`, true),
      )
      show(`Downloaded (${formatBytes(pack.bytes)})`, true)
    } catch {
      show(`Retry download ${formatBytes(pack.bytes)}`, false)
    }
  })
}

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
    for (const pack of manifest.packs) await renderPack(pack, cache)
  } catch {
    packsStatus.textContent = 'Audio packs are unavailable right now.'
  }
}
renderPacks()
