/**
 * The feedback button (#85). From the header on every screen, the learner:
 *
 * 1. chooses general feedback or feedback about something on screen;
 * 2. for something on screen, taps it (select mode: a hint bar with Cancel; the tap is caught
 *    before the app sees it, so picking a button doesn't press it), then confirms it;
 * 3. chooses what kind of feedback it is;
 * 4. writes it (it can't be empty);
 * 5. reviews the text for a public GitHub issue, then opens a draft to submit there.
 *    They can copy the complete description if the link carries less or opens blank.
 *    Offline, the learner can still copy the draft.
 *
 * "My answer should be accepted", under a typed answer marked wrong (#269), goes straight to step 5
 * with the typed and expected answers filled in. Nothing is sent unless the learner sends the draft.
 *
 * The dialog itself says that sending feedback needs a free GitHub account.
 */
import { ANSWER_DISPUTE_EVENT, type AnswerDispute } from '../learn/typed-answer'
import type { LearnerRepository } from '../learner/repository'
import type { LogBuffer } from './log'
import {
  MAX_TEXT_LENGTH,
  REPORT_KINDS,
  buildReport,
  describeElement,
  type BuiltReport,
  type ReportContext,
  type ReportKind,
  type SelectedElement,
} from './report'

export interface ReportOptions {
  doc: Document
  /** The header button that opens the flow. */
  button: HTMLButtonElement
  getContext(): ReportContext
  getState?(): Record<string, unknown>
  logs?: LogBuffer
  isOnline(): boolean
  /** Opens the GitHub link in a new tab. */
  open(url: string): void
}

/** Longest answer quoted in an answer report. */
const MAX_ANSWER_LENGTH = 400

type Step = 'about' | 'confirm' | 'kind' | 'text' | 'preview' | 'handoff'

export const GITHUB_ACCOUNT_NOTE =
  'Sending feedback needs a GitHub account. GitHub is where most software projects coordinate their development, and an account is free.'

export interface ReportFlow {
  /** Opens the flow at its first step. */
  start(): void
  /** The report as it would be sent now, once there is one to preview. */
  current(): BuiltReport | undefined
}

function prefillNotice(draft: BuiltReport): string | undefined {
  if (draft.textShortened) return 'The GitHub draft starts with an excerpt. Copy the full description to include the rest.'
  if (!draft.prefilledBody) return 'Copy the description and paste it into the GitHub draft.'
  if (draft.prefilledBody !== draft.body) return 'The GitHub draft includes your feedback with fewer diagnostics. Copy the full description to include all diagnostics.'
}

export function mountReport(opts: ReportOptions): ReportFlow {
  const { doc, button } = opts
  const dialog = doc.createElement('dialog')
  dialog.className = 'report-dialog'
  dialog.setAttribute('aria-labelledby', 'report-title')
  doc.body.append(dialog)

  const hint = doc.createElement('div')
  hint.className = 'report-select-bar'
  hint.setAttribute('role', 'region')
  hint.setAttribute('aria-label', 'Choose what your feedback is about')
  hint.hidden = true
  doc.body.append(hint)

  let step: Step = 'about'
  let kind: ReportKind | undefined
  let text = ''
  let element: SelectedElement | undefined
  let picked: Element | undefined
  let report: BuiltReport | undefined
  let selecting = false
  /** Where focus goes when the flow closes, if not to the header button. */
  let returnTo: HTMLElement | undefined

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag)
    for (const [key, value] of Object.entries(props)) {
      if (key === 'role') node.setAttribute('role', String(value))
      else (node as unknown as Record<string, unknown>)[key] = value
    }
    node.append(...children)
    return node
  }
  const btn = (label: string, onClick: () => void, className = '') => {
    const b = el('button', { type: 'button', textContent: label, className })
    b.addEventListener('click', onClick)
    return b
  }

  const showDialog = () => {
    if (dialog.open) return
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
  }
  const closeDialog = () => {
    if (typeof dialog.close === 'function' && dialog.open) dialog.close()
    else dialog.removeAttribute('open')
  }

  const reset = () => {
    step = 'about'
    kind = undefined
    text = ''
    element = undefined
    report = undefined
    clearPicked()
  }

  const clearPicked = () => {
    picked?.classList.remove('report-picked')
    picked = undefined
  }

  const restoreFocus = () => {
    if (returnTo?.isConnected) returnTo.focus()
    else button.focus()
    returnTo = undefined
  }

  const dismiss = () => {
    reset()
    closeDialog()
    restoreFocus()
  }

  const showDraft = (draft: BuiltReport, status: HTMLElement) => {
    const manualLabel = el('label', { htmlFor: 'report-copy-text' })
    const manualText = el('textarea', { id: 'report-copy-text', rows: 4, readOnly: true })
    const manual = el('div', { hidden: true }, manualLabel, manualText)
    const copy = async (field: string, value: string) => {
      const clipboard = doc.defaultView?.navigator.clipboard
      if (clipboard) {
        try {
          await clipboard.writeText(value)
          manual.hidden = true
          status.textContent = `${field} copied. Paste it into GitHub.`
          return
        } catch {
          // Clipboard permission may be unavailable in the browser hosting the app.
        }
      }
      manualLabel.textContent = field
      manualText.value = value
      manual.hidden = false
      status.textContent = 'Select and copy the text, then paste it into GitHub.'
      manualText.focus()
      manualText.select()
    }
    dialog.append(
      el('pre', { className: 'report-preview', tabIndex: 0, textContent: `${draft.title}\n\n${draft.prefilledBody ?? draft.body}` }),
      el('details', {}, el('summary', { textContent: 'Full diagnostics' }),
        el('pre', { className: 'report-preview', tabIndex: 0, textContent: JSON.stringify(draft.diagnostics, null, 2) }),
      ),
      el('div', { className: 'report-actions' },
        btn('Copy title', () => void copy('Title', draft.title)),
        btn(draft.prefilledBody && draft.prefilledBody !== draft.body ? 'Copy full description' : 'Copy description',
          () => void copy('Description', draft.body)),
      ),
      manual,
    )
  }

  const render = () => {
    dialog.replaceChildren()
    dialog.classList.toggle('report-chooser', step === 'about')
    const title = el('h2', { id: 'report-title', tabIndex: -1 })
    const actions = el('div', { className: 'report-actions' })
    const cancel = btn('Cancel', dismiss)

    if (step === 'about') {
      title.textContent = 'Send feedback'
      const close = btn('×', dismiss, 'report-chooser-close')
      close.setAttribute('aria-label', 'Close feedback')
      dialog.append(el('div', { className: 'report-chooser-heading' }, title, close))
      actions.append(
        btn('General feedback', () => {
          element = undefined
          clearPicked()
          go('kind')
        }),
        btn('About something on screen', startSelecting),
      )
    } else if (step === 'confirm') {
      title.textContent = 'Is this the right part?'
      dialog.append(
        el('p', { textContent: 'Your feedback will be about:' }),
        el('p', { className: 'report-picked-text', textContent: element?.text || '(an element with no text)' }),
      )
      actions.append(btn('Yes, use this', () => go('kind'), 'report-primary'), btn('Choose again', startSelecting), cancel)
    } else if (step === 'kind') {
      title.textContent = 'What are you reporting?'
      const fieldset = el('fieldset', { className: 'report-kinds' }, el('legend', { textContent: 'Are you reporting:' }))
      for (const k of REPORT_KINDS) {
        const input = el('input', { type: 'radio', name: 'report-kind', value: k.id, checked: k.id === kind })
        input.addEventListener('change', () => {
          kind = k.id
          error.textContent = ''
        })
        fieldset.append(el('label', {}, input, ` ${k.label}`))
      }
      const error = el('p', { className: 'report-error', role: 'alert' })
      dialog.append(fieldset, error)
      actions.append(
        btn('Next', () => {
          if (!kind) error.textContent = 'Choose one to continue.'
          else go('text')
        }, 'report-primary'),
        btn('Back', () => go(element ? 'confirm' : 'about')),
        cancel,
      )
    } else if (step === 'text') {
      title.textContent = 'What feedback would you like to give?'
      const area = el('textarea', { id: 'report-text', maxLength: MAX_TEXT_LENGTH, rows: 6, value: text })
      area.setAttribute('aria-describedby', 'report-text-error')
      area.addEventListener('input', () => {
        text = area.value
        error.textContent = ''
      })
      const error = el('p', { id: 'report-text-error', className: 'report-error', role: 'alert' })
      dialog.append(el('label', { htmlFor: 'report-text', textContent: 'Your feedback' }), area, error)
      actions.append(
        btn('Next', () => {
          if (!text.trim()) {
            error.textContent = 'Write your feedback to continue.'
            area.focus()
          } else go('preview')
        }, 'report-primary'),
        btn('Back', () => go('kind')),
        cancel,
      )
    } else if (step === 'preview') {
      report = buildReport({
        kind: kind!,
        text,
        context: opts.getContext(),
        element,
        state: opts.getState?.(),
        logs: opts.logs?.entries(),
      })
      title.textContent = 'Check your feedback'
      const status = el('p', { className: 'report-error', role: 'status' })
      dialog.append(el('p', { textContent: 'Review your draft before opening GitHub. The issue will be public when you submit it there.' }))
      const notice = prefillNotice(report)
      if (notice) dialog.append(el('p', { textContent: notice }))
      showDraft(report, status)
      dialog.append(el('p', { className: 'report-note', textContent: GITHUB_ACCOUNT_NOTE }), status)
      actions.append(
        btn('Open GitHub draft', () => {
          if (!opts.isOnline()) {
            status.textContent = 'You’re offline. Your feedback is kept here: send it when you’re back online.'
            return
          }
          opts.open(report!.url)
          go('handoff')
        }, 'report-primary'),
        btn('Back', () => go('text')),
        cancel,
      )
    } else {
      title.textContent = 'Finish on GitHub'
      const status = el('p', { className: 'report-error', role: 'status' })
      dialog.append(el('p', { textContent: 'Submit the issue on GitHub to send your feedback. If the title or description is blank, copy it here and paste it into the draft.' }))
      const notice = prefillNotice(report!)
      if (notice) dialog.append(el('p', { textContent: notice }))
      showDraft(report!, status)
      dialog.append(status)
      actions.append(btn('Close', dismiss, 'report-primary'))
    }
    if (step !== 'about') dialog.prepend(title)
    dialog.append(actions)
    title.focus()
  }

  const go = (next: Step) => {
    step = next
    showDialog()
    render()
  }

  // Select mode: the next tap or click outside the hint bar picks an element instead of using it.
  const hintText = el('p', { textContent: 'Tap the part of the screen your feedback is about.' })
  const stopSelecting = () => {
    selecting = false
    hint.hidden = true
    doc.documentElement.classList.remove('report-selecting')
    doc.removeEventListener('click', onPick, true)
    doc.removeEventListener('keydown', onKey, true)
  }
  hint.append(
    hintText,
    btn('Cancel', () => {
      stopSelecting()
      go(element ? 'confirm' : 'about')
    }),
  )

  const onPick = (event: Event) => {
    const target = event.target as Element | null
    if (!target || hint.contains(target)) return
    event.preventDefault()
    event.stopPropagation()
    stopSelecting()
    clearPicked()
    picked = target
    picked.classList.add('report-picked')
    element = describeElement(target)
    go('confirm')
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      stopSelecting()
      go(element ? 'confirm' : 'about')
    }
  }

  function startSelecting() {
    closeDialog()
    clearPicked()
    selecting = true
    hint.hidden = false
    doc.documentElement.classList.add('report-selecting')
    // Added after this click has finished, so it isn't picked itself.
    setTimeout(() => {
      if (!selecting) return
      doc.addEventListener('click', onPick, true)
      doc.addEventListener('keydown', onKey, true)
      ;(hint.querySelector('button') as HTMLButtonElement).focus()
    }, 0)
  }

  // Escape closes the dialog and retains a draft the learner already previewed.
  dialog.addEventListener('cancel', () => {
    if (step !== 'preview' && step !== 'handoff') reset()
    restoreFocus()
  })

  const start = () => {
    if (selecting) return
    // Keep the draft available when the learner returns from GitHub.
    if (step !== 'preview' && step !== 'handoff') reset()
    go(step)
  }
  button.addEventListener('click', start)
  doc.addEventListener(ANSWER_DISPUTE_EVENT, (event) => {
    if (selecting) return
    const { input, answer } = (event as CustomEvent<AnswerDispute>).detail
    reset()
    kind = 'language'
    // Room for the wording and both answers, however much was typed.
    const fit = (s: string) => (s.length > MAX_ANSWER_LENGTH ? `${s.slice(0, MAX_ANSWER_LENGTH)}…` : s)
    text = `My answer should be accepted: “${fit(input)}”\n\nThe app expected: “${fit(answer)}”`
    returnTo = event.target instanceof HTMLElement ? event.target : undefined
    go('preview')
  })

  return { start, current: () => report }
}
