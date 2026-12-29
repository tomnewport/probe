/**
 * Feedback reports (#85): what a learner's report says, and the pre-filled GitHub "new issue"
 * link that sends it. Pure functions, so the whole report can be tested without a browser.
 *
 * Reports go to a public repository, so a report holds only what the learner sees in the
 * preview before sending: their words, where they were in the app, the element they picked,
 * a small app-state summary and recent logs. No progress or other learner data.
 */
import { deflateSync } from 'fflate'
import type { LogEntry } from './log'

export const REPORT_REPO = 'https://github.com/tomnewport/probe'

/** Leave room for both the issue URL and GitHub's percent-encoded sign-in return URL. */
export const MAX_URL_LENGTH = 6000
export const MAX_SIGN_IN_URL_LENGTH = 7500
const DECODER_URL = 'https://tomnewport.github.io/probe/feedback-decoder.html'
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
  /** The current authored exercise. Typed answers are not collected here: only
   * "My answer should be accepted" quotes one, in the report's own text (#269). */
  question?: { id: string; prompt?: string }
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
  /** A small summary of app state. */
  state?: Record<string, unknown>
  logs?: LogEntry[]
}

interface Diagnostics extends Pick<ReportInput, 'context' | 'element' | 'state' | 'logs'> {
  logsOmitted?: number
  stateOmitted?: true
}

export interface BuiltReport {
  title: string
  /** The complete description, available to copy even if only an excerpt fits in the URL. */
  body: string
  url: string
  prefilledBody?: string
  textShortened: boolean
  diagnostics: Diagnostics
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

/** v1 is compact UTF-8 JSON, raw DEFLATE, then unpadded base64url. */
function packDiagnostics(diagnostics: Diagnostics): string {
  const compressed = deflateSync(new TextEncoder().encode(JSON.stringify(diagnostics)))
  let binary = ''
  for (const byte of compressed) binary += String.fromCharCode(byte)
  return `probe1.${btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`
}

function reportBody(input: ReportInput, text: string, packed?: string): string {
  const { context, element } = input
  const lines = [
    `**Type:** ${kindInfo(input.kind).label}`,
    `**About:** ${element ? 'Something on screen' : 'General'}`,
    '',
    text,
    '',
    '### Where',
    `- Screen: ${code(shorten(context.route, 160))}`,
  ]
  if (context.lessonId) lines.push(`- Lesson: ${code(shorten(context.lessonId, 120))}`)
  if (context.question) {
    lines.push(`- Question: ${code(shorten(context.question.id, 120))}`)
    if (context.question.prompt) lines.push(`- Prompt: ${code(shorten(oneLine(context.question.prompt), 180))}`)
  }
  if (element) {
    lines.push('', '### Selected element', `- Text: ${element.text ? code(shorten(element.text, 120)) : '(none)'}`)
  }
  if (packed) {
    lines.push('', `[Decode diagnostics](${DECODER_URL})`, '', '```', packed, '```')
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

function fitsGitHub(url: string, maxLength: number): boolean {
  if (url.length > maxLength) return false
  const draft = new URL(url)
  const login = new URL('/login', draft.origin)
  login.searchParams.set('return_to', draft.href)
  return login.href.length <= MAX_SIGN_IN_URL_LENGTH
}

/**
 * Fit the whole report if possible. Prefer the learner's complete text over diagnostics, and
 * fall back to a readable excerpt when the text itself exceeds the link budget.
 */
export function buildReport(input: ReportInput, { repo = REPORT_REPO, maxLength = MAX_URL_LENGTH } = {}): BuiltReport {
  const title = reportTitle(input.kind, input.text)
  const template = kindInfo(input.kind).template
  const text = input.text.trim()
  const { context, element, state, logs = [] } = input
  const diagnostics = { context, element, state, logs }
  const body = reportBody(input, text, packDiagnostics(diagnostics))
  const draft = (prefilledBody: string, textShortened = false): BuiltReport | undefined => {
    const url = issueUrl(repo, template, title, prefilledBody)
    if (fitsGitHub(url, maxLength)) return { title, body, url, prefilledBody, textShortened, diagnostics }
  }
  const complete = draft(body)
  if (complete) return complete

  const contextOnly = packDiagnostics({
    context, element, logsOmitted: logs.length || undefined, stateOmitted: state ? true : undefined,
  })
  const core = draft(reportBody(input, text))
  if (core) {
    // Keep a recent tail of the logs. Halving bounds the number of times we compress on the UI thread.
    for (let keep = Math.floor(logs.length / 2);; keep = Math.floor(keep / 2)) {
      const reduced = draft(reportBody(input, text, packDiagnostics({
        ...diagnostics, logs: logs.slice(logs.length - keep), logsOmitted: logs.length - keep || undefined,
      })))
      if (reduced) return reduced
      if (!keep) break
    }
    return draft(reportBody(input, text, contextOnly)) ?? core
  }

  const characters = [...text]
  const fitExcerpt = (packed?: string) => {
    let best: BuiltReport | undefined
    let lo = 1
    let hi = characters.length - 1
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2)
      const prefix = characters.slice(0, mid).join('').trimEnd()
      const excerpt = `${prefix}…\n\n_Feedback shortened to fit this link. The full description can be copied from Probe._`
      const candidate = draft(reportBody(input, excerpt, packed), true)
      if (candidate) {
        best = candidate
        lo = mid + 1
      } else hi = mid - 1
    }
    return best
  }
  const excerpt = fitExcerpt(contextOnly) ?? fitExcerpt()
  if (excerpt) return excerpt
  const titleUrl = issueUrl(repo, template, title)
  const url = fitsGitHub(titleUrl, maxLength) ? titleUrl : issueUrl(repo, template)
  return { title, body, url, textShortened: false, diagnostics }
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
