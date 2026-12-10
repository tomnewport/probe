// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createLogBuffer } from './log'
import { REPORT_INTRO_SETTING, mountReport, mountReportIntro } from './report-ui'

const context = { route: '#/phrasebook', appVersion: '1', browser: 'b', viewport: '1×1' }

function setup(online = true) {
  document.body.innerHTML = '<header><button id="open">Feedback</button></header><main><button id="weiter">Weiter</button></main>'
  const button = document.getElementById('open') as HTMLButtonElement
  const open = vi.fn()
  const logs = createLogBuffer()
  logs.add('warn', 'something odd')
  const state = { online }
  const flow = mountReport({ doc: document, button, getContext: () => context, getState: () => ({ screen: 'phrasebook' }), logs, isOnline: () => state.online, open })
  const dialog = document.querySelector('dialog')!
  const press = (name: string) => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent === name && !x.closest('[hidden]') && !x.closest('dialog:not([open])'))
    if (!b) throw new Error(`No button ${name}: ${dialog.textContent}`)
    b.click()
  }
  const heading = () => dialog.querySelector('h2')!.textContent
  return { button, open, flow, dialog, press, heading, state }
}

const tick = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  document.documentElement.className = ''
})

describe('feedback flow', () => {
  it('sends general feedback: type, text, preview, then GitHub', () => {
    const { button, press, heading, dialog, open, flow } = setup()
    button.click()
    expect(dialog.open).toBe(true)
    expect(heading()).toBe('Send feedback')
    press('General feedback')

    expect(heading()).toBe('What are you reporting?')
    expect([...dialog.querySelectorAll('label')].map((l) => l.textContent!.trim())).toEqual([
      'Something you like', 'A mistake in the language', 'A bug in the app', 'Something confusing', 'A request for a new feature', 'Something else',
    ])
    press('Next')
    expect(dialog.querySelector('[role=alert]')!.textContent).toBe('Choose one to continue.')
    const radio = dialog.querySelector<HTMLInputElement>('input[value=language]')!
    radio.checked = true
    radio.dispatchEvent(new Event('change'))
    press('Next')

    expect(heading()).toBe('What feedback would you like to give?')
    press('Next')
    expect(heading()).toBe('What feedback would you like to give?')
    expect(dialog.querySelector('[role=alert]')!.textContent).toBe('Write your feedback to continue.')
    const area = dialog.querySelector('textarea')!
    area.value = '  '
    area.dispatchEvent(new Event('input'))
    press('Next')
    expect(heading()).toBe('What feedback would you like to give?')
    area.value = 'Abgang should be die Abgänge in the plural.'
    area.dispatchEvent(new Event('input'))
    press('Next')

    expect(heading()).toBe('Check your feedback')
    const preview = dialog.querySelector('pre')!.textContent!
    const report = flow.current()!
    expect(preview).toBe(`${report.title}\n\n${report.body}`)
    expect(preview).toContain('Abgang should be die Abgänge')
    expect(preview).toContain('something odd')
    expect(dialog.textContent).toContain('posted publicly on GitHub')
    expect(dialog.textContent).toContain('needs a GitHub account')
    press('Open GitHub to send')
    expect(open).toHaveBeenCalledWith(report.url)
    expect(new URL(report.url).searchParams.get('template')).toBe('feedback-language.md')
    expect(heading()).toBe('Finish on GitHub')
    press('Close')
    expect(dialog.open).toBe(false)
  })

  it('offline, says so and keeps the feedback, even after closing and reopening', () => {
    const { button, press, heading, dialog, open, state } = setup(false)
    button.click()
    press('General feedback')
    const radio = dialog.querySelector<HTMLInputElement>('input[value=bug]')!
    radio.checked = true
    radio.dispatchEvent(new Event('change'))
    press('Next')
    const area = dialog.querySelector('textarea')!
    area.value = 'Crashes'
    area.dispatchEvent(new Event('input'))
    press('Next')
    press('Open GitHub to send')
    expect(open).not.toHaveBeenCalled()
    expect(dialog.querySelector('[role=status]')!.textContent).toMatch(/offline.*kept/)
    expect(heading()).toBe('Check your feedback')

    // Closed without Cancel (e.g. the tab was left), then opened again once online.
    dialog.close()
    state.online = true
    button.click()
    expect(heading()).toBe('Check your feedback')
    press('Open GitHub to send')
    expect(open).toHaveBeenCalledOnce()
    expect(decodeURIComponent(open.mock.calls[0][0])).toContain('Crashes')
  })

  it('picks an element on screen without pressing it, then confirms it', async () => {
    const { button, press, heading, dialog, flow } = setup()
    const weiter = document.getElementById('weiter')!
    const pressed = vi.fn()
    weiter.addEventListener('click', pressed)

    button.click()
    press('About something on screen')
    expect(dialog.open).toBe(false)
    const bar = document.querySelector<HTMLElement>('.report-select-bar')!
    expect(bar.hidden).toBe(false)
    expect(bar.textContent).toContain('Tap the part of the screen')
    await tick()

    weiter.click()
    expect(pressed).not.toHaveBeenCalled()
    expect(bar.hidden).toBe(true)
    expect(weiter.classList.contains('report-picked')).toBe(true)
    expect(heading()).toBe('Is this the right part?')
    expect(dialog.textContent).toContain('Weiter')

    press('Yes, use this')
    const radio = dialog.querySelector<HTMLInputElement>('input[value=confusing]')!
    radio.checked = true
    radio.dispatchEvent(new Event('change'))
    press('Next')
    const area = dialog.querySelector('textarea')!
    area.value = 'Not sure what Weiter does here'
    area.dispatchEvent(new Event('input'))
    press('Next')
    expect(flow.current()!.body).toContain('- Text: `Weiter`\n- Selector: `#weiter`')

    // After the flow, taps work normally again.
    press('Cancel')
    weiter.click()
    expect(pressed).toHaveBeenCalledOnce()
    expect(weiter.classList.contains('report-picked')).toBe(false)
  })

  it('cancels select mode from the bar or with Escape', async () => {
    const { button, press, heading } = setup()
    button.click()
    press('About something on screen')
    await tick()
    press('Cancel')
    expect(heading()).toBe('Send feedback')
    press('About something on screen')
    await tick()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(heading()).toBe('Send feedback')
    expect(document.querySelector<HTMLElement>('.report-select-bar')!.hidden).toBe(true)
  })
})

describe('mountReportIntro', () => {
  const store = (values: Record<string, unknown> = {}) => ({
    values,
    getSetting: async (key: string) => values[key] as never,
    setSetting: vi.fn(async (key: string, value: unknown) => {
      values[key] = value
      return { id: key, value: value as never, updatedAt: 1 }
    }),
  })

  it('explains feedback and GitHub until dismissed, then never again', async () => {
    const root = document.createElement('aside')
    const repo = store()
    await mountReportIntro(root, repo)
    expect(root.hidden).toBe(false)
    expect(root.textContent).toContain('Feedback is important')
    expect(root.textContent).toContain('GitHub is where most software projects coordinate their development, and an account is free.')
    root.querySelector('button')!.click()
    await vi.waitFor(() => expect(root.hidden).toBe(true))
    expect(repo.setSetting).toHaveBeenCalledWith(REPORT_INTRO_SETTING, true)

    const again = document.createElement('aside')
    await mountReportIntro(again, repo)
    expect(again.hidden).toBe(true)
  })
})
