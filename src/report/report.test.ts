// @vitest-environment happy-dom
import { createHash } from 'node:crypto'
import { inflateRawSync } from 'node:zlib'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { LogEntry } from './log'
import { MAX_SIGN_IN_URL_LENGTH, MAX_TEXT_LENGTH, MAX_URL_LENGTH, REPORT_KINDS, buildReport, describeElement, reportTitle, type ReportInput } from './report'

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

function decode(body: string) {
  const packed = body.match(/^probe1\.([A-Za-z0-9_-]+)$/m)![1]
  return JSON.parse(inflateRawSync(Buffer.from(packed, 'base64url')).toString('utf8'))
}

function expectFits(url: string) {
  expect(url.length).toBeLessThanOrEqual(MAX_URL_LENGTH)
  const login = 'https://github.com/login?' + new URLSearchParams({ return_to: url })
  expect(login.length).toBeLessThanOrEqual(MAX_SIGN_IN_URL_LENGTH)
}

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
    expect(report.prefilledBody).toBe(report.body)
    expect(params(report.url).get('title')).toBe(report.title)
    expect(params(report.url).get('body')).toBe(report.body)
    expect(report.body).toContain(text)
  })

  it('keeps the feedback and route readable and packs the troubleshooting details', () => {
    const { body } = buildReport(input())
    expect(body).toContain('**Type:** A bug in the app')
    expect(body).toContain('**About:** General')
    expect(body).toContain('The Next button does nothing.')
    expect(body).toContain('- Screen: `#/syllabus/ankommen.begruessung`')
    expect(body).toContain('- Lesson: `ankommen.begruessung`')
    expect(body).toContain('feedback-decoder.html')
    expect(body).not.toContain('Mozilla/5.0 Test')
    expect(decode(body)).toEqual({ context, logs: [] })
  })

  it('keeps the selected text readable and packs the selector', () => {
    const element = { text: 'Weiter', selector: '#syllabus > button.next' }
    const { body } = buildReport(input({ element }))
    expect(body).toContain('**About:** Something on screen')
    expect(body).toContain('### Selected element\n- Text: `Weiter`')
    expect(decode(body).element).toEqual(element)
  })

  it('keeps the question ID and authored prompt readable in a review report', () => {
    const question = { id: 'vocab.schluessel:en-de', prompt: 'key' }
    const report = buildReport(input({ context: { ...context, route: '#/reviews', lessonId: undefined, question } }))
    expect(report.prefilledBody).toContain('- Question: `vocab.schluessel:en-de`\n- Prompt: `key`')
    expect(decode(report.body).context.question).toEqual(question)
  })

  it('compresses repeated debug details and preserves multiline logs, Unicode and backticks', () => {
    const state = { online: true }
    const entries = [...logs(50, 200), { at: 0, level: 'log' as const, message: '```oops\nä – 界' }]
    const report = buildReport(input({ state, logs: entries }))
    expect(report.prefilledBody).toBe(report.body)
    expect(report.url.length).toBeLessThan(1600)
    expect(decode(report.body)).toEqual({ context, state, logs: entries })
  })

  it('prefills the full feedback and recent logs when the complete diagnostics exceed the link limit', () => {
    const entries = logs(50, 0).map((entry, index) => ({
      ...entry,
      message: Array.from({ length: 10 }, (_, n) =>
        createHash('sha256').update(`${index}:${n}`).digest('base64url')).join(''),
    }))
    const state = { online: true }
    const report = buildReport(input({ state, logs: entries }))
    expectFits(report.url)
    expect(report.textShortened).toBe(false)
    expect(report.prefilledBody).toContain(input().text)
    expect(params(report.url).get('body')).toBe(report.prefilledBody)
    expect(decode(report.body).logs).toEqual(entries)
    const packed = decode(report.prefilledBody!)
    expect(packed.state).toEqual(state)
    expect(packed.logs.length).toBeGreaterThan(0)
    expect(packed.logsOmitted).toBeGreaterThan(0)
    expect(packed.logs).toEqual(entries.slice(packed.logsOmitted))
  })

  it('reduces a draft that fits the direct link but would lose its prefill during sign-in', () => {
    const text = '界'.repeat(520)
    const report = buildReport(input({ text }))
    const complete = new URL(report.url)
    complete.searchParams.set('body', report.body)
    expect(complete.href.length).toBeLessThan(MAX_URL_LENGTH)
    expectFits(report.url)
    expect(report.textShortened).toBe(true)
    expect(report.prefilledBody).toContain('界'.repeat(200))
    expect(report.prefilledBody).toContain('Feedback shortened')
    expect(report.prefilledBody).not.toContain(text)
    expect(decode(report.prefilledBody!).context).toEqual(context)
    expect(report.body).toContain(text)
  })

  it('prefills oversized Unicode feedback as an excerpt and preserves the complete copy', () => {
    const text = '界'.repeat(MAX_TEXT_LENGTH)
    const report = buildReport(input({ text }))
    expectFits(report.url)
    expect(report.textShortened).toBe(true)
    expect(params(report.url).get('title')).toBe(report.title)
    expect(params(report.url).get('body')).toContain('界'.repeat(200))
    expect(params(report.url).get('body')).not.toContain(text)
    expect(report.body).toContain(text)
    expect(report.body).toContain(context.route)
  })

  it('shortens an emoji title without splitting a character', () => {
    const report = buildReport(input({ text: '😀'.repeat(MAX_TEXT_LENGTH / 2) }))
    expect(report.title).toContain(`${'😀'.repeat(59)}…`)
    expect(params(report.url).get('title')).toBe(report.title)
    expect(report.prefilledBody).not.toMatch(/[\uD800-\uDBFF]…/u)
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
