// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { FakeWindow } from './fake-window'
import { mountShell } from './shell'

// Test against the real markup in index.html.
const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8')
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g, '')

const nav = () => document.querySelector<HTMLElement>('nav')!
const tab = (name: string) =>
  [...nav().querySelectorAll('a')].find((a) => a.textContent?.trim() === name) as HTMLAnchorElement
const visibleScreens = () =>
  [...document.querySelectorAll<HTMLElement>('section[data-screen]')].filter((s) => !s.hidden).map((s) => s.dataset.screen)
const click = (el: HTMLElement, init: MouseEventInit = {}) => {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init })
  el.dispatchEvent(event)
  return event
}

describe('app shell', () => {
  let win: FakeWindow
  beforeEach(() => {
    document.body.innerHTML = body
    document.title = 'Probe'
    win = new FakeWindow('/probe/')
  })

  it('has a labelled main navigation with the three tabs as links', () => {
    mountShell(document, win)
    expect(nav().getAttribute('aria-label')).toBe('Main')
    const links = [...nav().querySelectorAll('li > a')]
    expect(links.map((a) => a.textContent?.trim())).toEqual(['Today', 'Course', 'Phrasebook'])
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['#/', '#/syllabus', '#/phrasebook'])
    expect(document.querySelectorAll('main')).toHaveLength(1)
    expect(document.querySelector('header')).not.toBeNull()
    // Icons are decorative.
    for (const svg of nav().querySelectorAll('svg')) expect(svg.getAttribute('aria-hidden')).toBe('true')
  })

  it('shows Today on start, marks it current, and leaves focus alone', () => {
    mountShell(document, win)
    expect(visibleScreens()).toEqual(['today'])
    expect(tab('Today').getAttribute('aria-current')).toBe('page')
    expect(nav().querySelectorAll('[aria-current]')).toHaveLength(1)
    expect(document.title).toBe('Today · Probe')
    expect(document.activeElement).toBe(document.body)
  })

  it('switches screen on click, updates aria-current and title, and focuses the heading', () => {
    mountShell(document, win)
    const event = click(tab('Phrasebook'))
    expect(event.defaultPrevented).toBe(true)
    expect(visibleScreens()).toEqual(['phrasebook'])
    expect(tab('Phrasebook').getAttribute('aria-current')).toBe('page')
    expect(tab('Today').hasAttribute('aria-current')).toBe(false)
    expect(document.title).toBe('Phrasebook · Probe')
    const heading = document.activeElement as HTMLElement
    expect(heading.tagName).toBe('H1')
    expect(heading.textContent).toBe('Phrasebook')
    expect(win.location.hash).toBe('#/phrasebook')
  })

  it('follows the back button', () => {
    mountShell(document, win)
    click(tab('Phrasebook'))
    win.history.back()
    expect(visibleScreens()).toEqual(['today'])
    expect(tab('Today').getAttribute('aria-current')).toBe('page')
    expect((document.activeElement as HTMLElement).textContent).toBe('Today')
  })

  it('opens a deep link on its screen', () => {
    win = new FakeWindow('/probe/#/syllabus')
    mountShell(document, win)
    expect(visibleScreens()).toEqual(['syllabus'])
    expect(document.title).toBe('Course · Probe')
  })

  it('opens Settings from the header’s menu, with no tab marked current', () => {
    mountShell(document, win)
    const menu = document.querySelector<HTMLDetailsElement>('header details.app-menu')!
    expect(menu.querySelector('summary')!.getAttribute('aria-label')).toBe('More')
    expect([...menu.querySelectorAll('a, button')].map((e) => e.textContent?.trim())).toEqual(['Settings', 'Videos'])
    // Feedback is a control of its own, just before the menu.
    expect(menu.previousElementSibling?.getAttribute('aria-label')).toBe('Feedback')
    click(menu.querySelector<HTMLElement>('a[data-screen="settings"]')!)
    expect(visibleScreens()).toEqual(['settings'])
    expect(nav().querySelectorAll('[aria-current]')).toHaveLength(0)
    expect(menu.querySelector('a[data-screen="settings"]')!.getAttribute('aria-current')).toBe('page')
  })

  it('has a live region for the update prompt that is never hidden', () => {
    const announcer = document.getElementById('update-announcer')!
    expect(announcer.getAttribute('role')).toBe('status')
    expect(announcer.hidden).toBe(false)
    expect(announcer.closest('[hidden]')).toBeNull()
    expect(announcer.textContent).toBe('')
    // The live region sits outside the prompt, which is hidden until a new version waits.
    expect(document.getElementById('update')!.contains(announcer)).toBe(false)
  })

  it('shows the daily practice, sound and haptics, offline storage, audio pack and backup settings on the Settings screen', () => {
    mountShell(document, win)
    const settings = document.querySelector<HTMLElement>('section[data-screen="settings"]')!
    for (const id of ['daily-minutes', 'setting-sound', 'setting-haptics', 'toggles-announcer', 'persistence', 'packs-status', 'packs', 'packs-announcer', 'backup']) {
      expect(settings.querySelector(`#${id}`), id).not.toBeNull()
    }
    expect([...settings.querySelectorAll('h1')].map((h) => h.textContent)).toEqual(['Settings'])
    expect([...settings.querySelectorAll('h2')].map((h) => h.textContent)).toEqual(['Daily practice', 'Sound and haptics', 'Offline storage', 'Audio packs', 'Your progress'])
    const minutes = settings.querySelector<HTMLSelectElement>('#daily-minutes')!
    expect(minutes.labels?.[0]?.textContent).toBe('Minutes a day')
    expect(minutes.disabled).toBe(true)
  })

  it('labels the letter hints, sound, haptics and character reactions toggles, disabled until the stored values load', () => {
    const settings = document.querySelector<HTMLElement>('section[data-screen="settings"]')!
    const toggles = [...settings.querySelectorAll<HTMLInputElement>('.toggles input')]
    expect(toggles.map((input) => [input.id, input.type, input.closest('label')?.textContent?.trim(), input.disabled])).toEqual([
      ['setting-letter-hints', 'checkbox', 'Highlight needed German letters', true],
      ['setting-sound', 'checkbox', 'Sound effects', true],
      ['setting-haptics', 'checkbox', 'Vibration', true],
      ['setting-reactions', 'checkbox', 'Character reactions', true],
    ])
    expect(document.getElementById('toggles-announcer')!.getAttribute('role')).toBe('status')
  })

  it('goes back to Today from a tab chosen while Settings is open', () => {
    mountShell(document, win)
    click(tab('Course'))
    click(document.querySelector<HTMLElement>('header a[data-screen="settings"]')!)
    click(tab('Phrasebook'))
    expect(visibleScreens()).toEqual(['phrasebook'])
    win.history.back()
    expect(visibleScreens()).toEqual(['today'])
  })

  it('lets modified clicks through to the browser', () => {
    mountShell(document, win)
    const event = click(tab('Course'), { ctrlKey: true })
    expect(event.defaultPrevented).toBe(false)
    expect(visibleScreens()).toEqual(['today'])
  })
})
