import { startNavigation, type NavWindow, type Navigator } from './navigation'
import type { ScreenId } from './routes'

const APP_NAME = 'Probe'

/** The document title for a page whose most specific name is `label`, e.g. "Syllabus · Probe". */
export const pageTitle = (...labels: string[]) => [...labels, APP_NAME].join(' · ')

/**
 * Shows the screen for the current route and wires the navigation links.
 *
 * Expects in `doc`: one `section[data-screen]` per screen, each with an `h1`, and
 * links `a[data-screen]` (the tab bar and the header's Settings link).
 *
 * On every change of screen after start-up, focus moves to the new screen's heading
 * so keyboard and screen-reader users land at the start of the new content.
 *
 * `onShow` is called whenever a screen is shown (including at start-up and when the
 * current tab is chosen again), after the shell has updated the page.
 */
export function mountShell(doc: Document, win: NavWindow, onShow?: (screen: ScreenId) => void): Navigator {
  const screens = [...doc.querySelectorAll<HTMLElement>('section[data-screen]')]
  const links = [...doc.querySelectorAll<HTMLAnchorElement>('a[data-screen]')]

  const show = (screen: ScreenId, { initial }: { initial: boolean }) => {
    let heading: HTMLElement | null = null
    for (const section of screens) {
      const active = section.dataset.screen === screen
      section.hidden = !active
      if (active) heading = section.querySelector('h1')
    }
    for (const link of links) {
      if (link.dataset.screen === screen) link.setAttribute('aria-current', 'page')
      else link.removeAttribute('aria-current')
    }
    const label = heading?.textContent?.trim()
    doc.title = label ? pageTitle(label) : pageTitle()
    if (!initial && heading) {
      heading.tabIndex = -1
      heading.focus()
      doc.defaultView?.scrollTo?.(0, 0)
    }
    onShow?.(screen)
  }

  const navigator = startNavigation(win, show)

  for (const link of links) {
    link.addEventListener('click', (event) => {
      // Let modified clicks (new tab/window) through to the browser.
      if (event.defaultPrevented || event.button !== 0) return
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      navigator.navigate(link.dataset.screen as ScreenId)
    })
  }

  return navigator
}
