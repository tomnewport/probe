/**
 * Feedback reports (#85): what a learner's report says, and the pre-filled GitHub "new issue"
 * link that sends it. Pure functions, so the whole report can be tested without a browser.
 *
 * Reports go to a public repository, so a report holds only what the learner sees in the
 * preview before sending: their words, where they were in the app, the element they picked,
 * a small app-state summary and recent logs. No progress or other learner data.
 */
import type { LogEntry } from './log'

export const REPORT_REPO = 'https://github.com/tomnewport/probe'

/**
 * GitHub's new-issue page stops working with very long links; about 8,000 characters is the
 * practical limit. Logs, then app state, are cut to stay under it. The learner's words never are.
 */
export const MAX_URL_LENGTH = 8000
/** Longest feedback text in UTF-16 code units. Encoding can make the URL longer. */
export const MAX_TEXT_LENGTH = 1000

export type ReportKind = 'like' | 'language' | 'bug' | 'confusing' | 'feature' | 'other'

/** The types the learner chooses from, in order, each with its issue template (which sets labels). */
export const REPORT_KINDS: readonly { id: ReportKind; label: string; template: string }[] = [
  { id: 'like', label: 'Something you like', template: 'feedback-like.md' },
  { id: 'language', label: 'A mistake in the language', template: 'feedback-language.md' },
  { id: 'bug', label: 'A bug in the app', template: 'feedback-bug.md' },
  { id: 'confusing', label: 'Something confusing', template: 'feedback-confusing.md' },
  { id: 'feature', label: 'A request for a new feature', template: 'feedback-feature.md' },
  { id: 'other', label: 'Something else', template: 'feedback-other.md' },
]

export const kindInfo = (kind: ReportKind) => REPORT_KINDS.find((k) => k.id === kind)!

/** Where the learner was when they gave feedback. */
export interface ReportContext {
  /** The location hash, e.g. `#/syllabus/ankommen.begruessung`; `#/` for Today. */
  route: string
  /** The lesson being played, if one was. */
  lessonId?: string
  appVersion: string
  browser: string
  /** Viewport, e.g. `390×844`. */
  viewport: string
}

/** The on-screen element a report is about. */
export interface SelectedElement {
  text: string
  selector: string
}

export interface ReportInput {
  kind: ReportKind
  text: string
  context: ReportContext
  element?: SelectedElement
  /** A small summary of app state; shown as JSON. */
  state?: Record<string, unknown>
  logs?: LogEntry[]
}

export interface BuiltReport {
  title: string
  body: string
  url: string
  /** Whether the URL carries the title and body, or just opens the template. */
  prefilled: boolean
  /** Log lines left out to fit the link limit. */
  logsDropped: number
  /** Whether the app state was left out to fit the link limit. */
  stateDropped: boolean
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()

function shorten(text: string, length: number): string {
  const characters = [...text]
  if (characters.length <= length) return text
  return `${characters.slice(0, length - 1).join('').trimEnd()}…`
}

export function reportTitle(kind: ReportKind, text: string): string {
  return `[Feedback] ${kindInfo(kind).label}: ${shorten(oneLine(text), 60)}`
}

const code = (s: string) => `\`${s.replace(/`/g, "'")}\``

function formatLog(entry: LogEntry): string {
  return `${new Date(entry.at).toISOString().slice(11, 19)} ${entry.level.toUpperCase()} ${entry.message}`
}

/** A fenced block that the content can't close early. */
function fence(content: string, lang = ''): string {
  let ticks = '```'
  while (content.includes(ticks)) ticks += '`'
  return `${ticks}${lang}\n${content}\n${ticks}`
}

function reportBody(input: ReportInput, logs: LogEntry[], logsDropped: number, includeState: boolean): string {
  const { context, element } = input
  const lines = [
    `**Type:** ${kindInfo(input.kind).label}`,
    `**About:** ${element ? 'Something on screen' : 'General'}`,
    '',
    input.text.trim(),
    '',
    '### Where',
    `- Screen: ${code(context.route)}`,
  ]
  if (context.lessonId) lines.push(`- Lesson: ${code(context.lessonId)}`)
  lines.push(`- App version: ${code(context.appVersion)}`, `- Browser: ${code(context.browser)}`, `- Screen size: ${context.viewport}`)
  if (element) {
    lines.push('', '### Selected element', `- Text: ${element.text ? code(element.text) : '(none)'}`, `- Selector: ${code(element.selector)}`)
  }
  if (includeState && input.state) {
    lines.push('', '<details><summary>App state</summary>', '', fence(JSON.stringify(input.state, null, 2), 'json'), '', '</details>')
  }
  if (logs.length > 0 || logsDropped > 0) {
    const note = logsDropped > 0 ? ` (${logsDropped} older left out to fit GitHub’s link limit)` : ''
    lines.push('', `<details><summary>Recent logs: ${logs.length}${note}</summary>`, '')
    lines.push(logs.length > 0 ? fence(logs.map(formatLog).join('\n')) : '(none)', '', '</details>')
  }
  lines.push('', '_Sent from the feedback button in the app._')
  return lines.join('\n')
}

export function issueUrl(repo: string, template: string, title?: string, body?: string): string {
  const q = new URLSearchParams({ template })
  if (title !== undefined) q.set('title', title)
  if (body !== undefined) q.set('body', body)
  return `${repo}/issues/new?${q.toString()}`
}

/**
 * The report and its link. Older log lines are dropped one at a time until the link fits, then
 * the app state. If the core report still exceeds the link limit, open the template alone
 * and keep the draft available to copy.
 */
export function buildReport(input: ReportInput, { repo = REPORT_REPO, maxLength = MAX_URL_LENGTH } = {}): BuiltReport {
  const title = reportTitle(input.kind, input.text)
  const template = kindInfo(input.kind).template
  const all = input.logs ?? []
  const build = (keep: number, includeState: boolean): BuiltReport => {
    const logs = all.slice(all.length - keep)
    const body = reportBody(input, logs, all.length - keep, includeState)
    return {
      title,
      body,
      url: issueUrl(repo, template, title, body),
      prefilled: true,
      logsDropped: all.length - keep,
      stateDropped: !includeState && input.state !== undefined,
    }
  }
  let report = build(all.length, true)
  if (report.url.length <= maxLength) return report
  // Fewest log lines dropped that fits, found by binary search.
  let lo = 0
  let hi = all.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (build(mid, true).url.length <= maxLength) lo = mid
    else hi = mid - 1
  }
  report = build(lo, true)
  if (report.url.length <= maxLength) return report
  report = build(0, false)
  if (report.url.length <= maxLength) return report
  return { ...report, url: issueUrl(repo, template), prefilled: false }
}

/** A CSS selector path for an element, for a developer to find it again. */
export function selectorFor(el: Element, root?: Element): string {
  const parts: string[] = []
  let node: Element | null = el
  while (node && node !== root && parts.length < 6) {
    if (node.id) {
      parts.unshift(`#${CSS.escape(node.id)}`)
      break
    }
    let part = node.tagName.toLowerCase()
    const classes = [...node.classList].slice(0, 2)
    if (classes.length) part += classes.map((c) => `.${CSS.escape(c)}`).join('')
    const parent: Element | null = node.parentElement
    if (parent) {
      const same = [...parent.children].filter((c) => c.tagName === node!.tagName)
      if (same.length > 1) part += `:nth-of-type(${same.indexOf(node) + 1})`
    }
    parts.unshift(part)
    node = parent
  }
  return parts.join(' > ')
}

/** What a report says about a picked element: its visible text (or label) and a selector. */
export function describeElement(el: Element): SelectedElement {
  const label = el.getAttribute('aria-label') ?? el.getAttribute('alt') ?? ''
  const text = oneLine(label || (el as HTMLElement).innerText || el.textContent || '')
  return { text: shorten(text, 120), selector: selectorFor(el) }
}
