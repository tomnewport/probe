import type { AudioPack } from '../content/packs'
import { downloadPack, formatBytes, isPackDownloaded, type Fetch, type PackCache } from './audio-packs'

export interface PackUiOptions {
  /** The `<ul>` the pack row is appended to. */
  list: HTMLElement
  /** A `role="status"` live region used to announce progress, success and failure. */
  announcer: HTMLElement
  cache: PackCache
  fetchFn: Fetch
  base: string
}

/** Progress is announced at these fractions of the pack size, so screen readers aren't flooded. */
const MILESTONES = [0.25, 0.5, 0.75]

/**
 * Renders one audio pack row in Settings: the pack title and a download button.
 *
 * Accessibility: the button is never `disabled` (that would drop keyboard focus when it
 * is activated); unavailable states use `aria-disabled="true"` and the click handler
 * ignores them. The accessible name includes the pack title, and progress, completion
 * and failure are announced through the `announcer` live region.
 */
export async function renderPack(pack: AudioPack, opts: PackUiOptions): Promise<HTMLButtonElement> {
  const { list, announcer, cache, fetchFn, base } = opts
  const item = document.createElement('li')
  const label = document.createElement('span')
  const button = document.createElement('button')
  button.type = 'button'
  label.textContent = pack.title
  item.append(label, button)
  list.append(item)

  const audioName = `${pack.title} audio`
  const announce = (text: string) => {
    announcer.textContent = text
  }
  // Visible text plus a visually hidden suffix naming the pack, so the accessible
  // name starts with the visible label (WCAG 2.5.3) and identifies the pack.
  const show = (text: string, unavailable: boolean) => {
    const hidden = document.createElement('span')
    hidden.className = 'visually-hidden'
    hidden.textContent = `, ${audioName}`
    button.replaceChildren(text, hidden)
    if (unavailable) button.setAttribute('aria-disabled', 'true')
    else button.removeAttribute('aria-disabled')
  }
  const size = formatBytes(pack.bytes)

  if (pack.files.length === 0) {
    show('No audio yet', true)
    return button
  }
  if (await isPackDownloaded(pack, cache, base)) {
    show(`Downloaded (${size})`, true)
    return button
  }
  show(`Download ${size}`, false)

  button.addEventListener('click', async () => {
    if (button.getAttribute('aria-disabled') === 'true') return
    let next = 0
    announce(`Downloading ${audioName}, ${size}`)
    try {
      await downloadPack(pack, cache, fetchFn, base, (done, total) => {
        show(`Downloading… ${formatBytes(done)} of ${formatBytes(total)}`, true)
        if (total <= 0 || done >= total) return
        let reached: number | undefined
        while (next < MILESTONES.length && done / total >= MILESTONES[next]) reached = MILESTONES[next++]
        if (reached !== undefined) announce(`${audioName}: ${Math.round(reached * 100)}% downloaded`)
      })
      show(`Downloaded (${size})`, true)
      announce(`${audioName} downloaded`)
    } catch {
      show(`Retry download ${size}`, false)
      announce(`${audioName} download failed. Check your connection and try again.`)
    }
  })
  return button
}
