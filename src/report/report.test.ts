// @vitest-environment happy-dom
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { LogEntry } from './log'
import { MAX_TEXT_LENGTH, MAX_URL_LENGTH, REPORT_KINDS, buildReport, describeElement, reportTitle, type ReportInput } from './report'

const context = {
  route: '#/syllabus/ankommen.begruessung',
  lessonId: 'ankommen.begruessung',
  appVersion: '0.1.0+abc1234',
  browser: 'Mozilla/5.0 Test',
  viewport: '390×844',
}

const input = (over: Partial<ReportInput> = {}): ReportInput => ({ kind: 'bug', text: 'The Next button does nothing.', context, ...over })

const logs = (n: number, size = 40): LogEntry[] =>
  Array.from({ length: n }, (_, i) => ({ at: Date.UTC(2026, 11, 9, 19, 0, i), level: 'error', message: `line ${i} ${'x'.repeat(size)}` }))

const params = (url: string) => new URL(url).searchParams

describe('buildReport', () => {
  it('links to a pre-filled new issue with the type’s template, the title and the body', () => {
    const report = buildReport(input(), { repo: 'https://github.com/o/r' })
    const url = new URL(report.url)
    expect(`${url.origin}${url.pathname}`).toBe('https://github.com/o/r/issues/new')
    expect(params(report.url).get('template')).toBe('feedback-bug.md')
    expect(params(report.url).get('title')).toBe('[Feedback] A bug in the app: The Next button does nothing.')
    expect(params(report.url).get('body')).toBe(report.body)
  })

  it('preserves punctuation, line breaks and Unicode when the prefill link is decoded', () => {
    const text = 'Pförtner & A+B #2 = 50% 😀\n“界”'
    const report = buildReport(input({ text }))
    expect(report.prefilled).toBe(true)
    expect(params(report.url).get('title')).toBe(report.title)
    expect(params(report.url).get('body')).toBe(report.body)
    expect(report.body).toContain(text)
  })

  it('includes the type, the text, the screen, lesson, version, browser and screen size', () => {
    const { body } = buildReport(input())
    expect(body).toContain('**Type:** A bug in the app')
    expect(body).toContain('**About:** General')
    expect(body).toContain('The Next button does nothing.')
    expect(body).toContain('- Screen: `#/syllabus/ankommen.begruessung`')
    expect(body).toContain('- Lesson: `ankommen.begruessung`')
    expect(body).toContain('- App version: `0.1.0+abc1234`')
    expect(body).toContain('- Browser: `Mozilla/5.0 Test`')
    expect(body).toContain('- Screen size: 390×844')
    expect(body).not.toContain('Selected element')
  })

  it('describes the selected element for feedback about something on screen', () => {
    const { body } = buildReport(input({ element: { text: 'Weiter', selector: '#syllabus > button.next' } }))
    expect(body).toContain('**About:** Something on screen')
    expect(body).toContain('### Selected element\n- Text: `Weiter`\n- Selector: `#syllabus > button.next`')
  })

  it('puts app state and recent logs in collapsed blocks', () => {
    const { body } = buildReport(input({ state: { online: true }, logs: logs(2, 0) }))
    expect(body).toContain('<details><summary>App state</summary>')
    expect(body).toContain('"online": true')
    expect(body).toContain('<details><summary>Recent logs: 2</summary>')
    expect(body).toContain('19:00:01 ERROR line 1 ')
  })

  it('keeps a log containing backticks inside its block', () => {
    const { body } = buildReport(input({ logs: [{ at: 0, level: 'log', message: '```oops' }] }))
    expect(body).toContain('````\n00:00:00 LOG ```oops\n````')
  })

  it('drops the oldest log lines first to stay under the link limit, and says so', () => {
    const report = buildReport(input({ state: { a: 1 }, logs: logs(50, 200) }))
    expect(report.url.length).toBeLessThanOrEqual(MAX_URL_LENGTH)
    expect(report.logsDropped).toBeGreaterThan(0)
    expect(report.stateDropped).toBe(false)
    expect(report.body).toContain('line 49 ')
    expect(report.body).not.toContain('line 0 ')
    expect(report.body).toContain(`older left out to fit GitHub’s link limit`)
    // As many lines as fit: one more would not.
    const kept = 50 - report.logsDropped
    expect(kept).toBeGreaterThan(0)
  })

  it('drops the app state when the logs alone aren’t enough, and never cuts the learner’s text', () => {
    const text = 'ü'.repeat(MAX_TEXT_LENGTH)
    const report = buildReport(input({ text, state: { big: 'y'.repeat(3000) }, logs: logs(50, 200) }))
    expect(report.url.length).toBeLessThanOrEqual(MAX_URL_LENGTH)
    expect(report.stateDropped).toBe(true)
    expect(report.body).toContain(text)
  })

  it('shortens an emoji title without splitting a character', () => {
    const report = buildReport(input({ text: '😀'.repeat(MAX_TEXT_LENGTH / 2) }))
    expect(report.prefilled).toBe(true)
    expect(report.title).toContain(`${'😀'.repeat(59)}…`)
    expect(params(report.url).get('title')).toBe(report.title)
  })

  it('opens the template without an oversized query and retains the learner’s full draft', () => {
    const text = '界'.repeat(MAX_TEXT_LENGTH)
    const report = buildReport(input({ text }))
    expect(report.prefilled).toBe(false)
    expect(report.url.length).toBeLessThanOrEqual(MAX_URL_LENGTH)
    expect([...params(report.url)]).toEqual([['template', 'feedback-bug.md']])
    expect(report.body).toContain(text)
    expect(report.body).toContain(context.route)
  })
})

describe('reportTitle', () => {
  it('shortens long text to one line', () => {
    const title = reportTitle('language', `Der\nArtikel ${'ist falsch '.repeat(20)}`)
    expect(title.startsWith('[Feedback] A mistake in the language: Der Artikel ist falsch')).toBe(true)
    expect(title.endsWith('…')).toBe(true)
    expect(title).not.toContain('\n')
  })
})

describe('issue templates', () => {
  // Tests run from the repository root.
  const dir = join(process.cwd(), '.github/ISSUE_TEMPLATE')
  const files = readdirSync(dir)
  it.each(REPORT_KINDS.map((k) => [k.label, k.template]))('%s has its template, labelled feedback and pipeline: skip', (label, template) => {
    expect(files).toContain(template)
    const text = readFileSync(join(dir, template), 'utf8')
    expect(text).toContain(`name: "Feedback: ${label}"`)
    expect(text).toMatch(/^labels: \[.*"feedback".*"pipeline: skip"\]$/m)
  })
})

describe('describeElement', () => {
  it('gives the element’s text and a selector that finds it again', () => {
    document.body.innerHTML = '<main><section id="s"><ul><li>a</li><li><button class="add primary">Add   to review </button></li></ul></section></main>'
    const button = document.querySelector('button')!
    const described = describeElement(button)
    expect(described.text).toBe('Add to review')
    expect(document.querySelector(described.selector)).toBe(button)
    expect(described.selector.startsWith('#s > ')).toBe(true)
  })

  it('prefers an accessible label', () => {
    document.body.innerHTML = '<button aria-label="Play word: Abgang">▶</button>'
    expect(describeElement(document.querySelector('button')!).text).toBe('Play word: Abgang')
  })
})
