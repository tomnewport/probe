/**
 * The feedback button (#85). From the header on every screen, the learner:
 *
 * 1. chooses general feedback or feedback about something on screen;
 * 2. for something on screen, taps it (select mode: a hint bar with Cancel; the tap is caught
 *    before the app sees it, so picking a button doesn't press it), then confirms it;
 * 3. chooses what kind of feedback it is;
 * 4. writes it (it can't be empty);
 * 5. sees exactly what will be posted publicly, then opens GitHub's new-issue page with it
 *    filled in when possible. They can copy either field if GitHub opens without it.
 *    Offline, the learner can still copy the draft.
 *
 * The first time the app is opened, a notice (`mountReportIntro`) says why feedback matters and
 * that sending it needs a free GitHub account.
 */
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

type Step = 'about' | 'confirm' | 'kind' | 'text' | 'preview' | 'handoff'

export const GITHUB_ACCOUNT_NOTE =
  'Sending feedback needs a GitHub account. GitHub is where most software projects coordinate their development, and an account is free.'

export interface ReportFlow {
  /** Opens the flow at its first step. */
  start(): void
  /** The report as it would be sent now, once there is one to preview. */
  current(): BuiltReport | undefined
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
      el('pre', { className: 'report-preview', tabIndex: 0, textContent: `${draft.title}\n\n${draft.body}` }),
      el('div', { className: 'report-actions' },
        btn('Copy title', () => void copy('Title', draft.title)),
        btn('Copy description', () => void copy('Description', draft.body)),
      ),
      manual,
    )
  }

  const render = () => {
    dialog.replaceChildren()
    const title = el('h2', { id: 'report-title', tabIndex: -1 })
    const actions = el('div', { className: 'report-actions' })
    const cancel = btn('Cancel', () => {
      reset()
      closeDialog()
      button.focus()
    })
    dialog.append(title)

    if (step === 'about') {
      title.textContent = 'Send feedback'
      dialog.append(el('p', { textContent: 'Is your feedback general, or about something on the screen?' }))
      actions.append(
        btn('General feedback', () => {
          element = undefined
          clearPicked()
          go('kind')
        }, 'report-primary'),
        btn('About something on screen', startSelecting),
        cancel,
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
      dialog.append(el('p', { textContent: 'This will be posted publicly on GitHub, exactly as shown:' }))
      if (!report.prefilled) {
        dialog.append(el('p', { textContent: 'This draft is too long to fill in automatically. Copy the title and description into GitHub.' }))
      }
      showDraft(report, status)
      dialog.append(el('p', { className: 'report-note', textContent: GITHUB_ACCOUNT_NOTE }), status)
      actions.append(
        btn('Open GitHub to send', () => {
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
      dialog.append(el('p', { textContent: report!.prefilled
        ? 'If GitHub opened with a blank title or description, copy it below and paste it there. Submit the issue in GitHub to send your feedback.'
        : 'Copy the title and description below, paste them into GitHub, then submit the issue.' }))
      showDraft(report!, status)
      dialog.append(status)
      actions.append(btn('Close', () => {
        reset()
        closeDialog()
        button.focus()
      }, 'report-primary'))
    }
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
    button.focus()
  })

  const start = () => {
    if (selecting) return
    // Keep the draft available when the learner returns from GitHub.
    if (step !== 'preview' && step !== 'handoff') reset()
    go(step)
  }
  button.addEventListener('click', start)

  return { start, current: () => report }
}

export const REPORT_INTRO_SETTING = 'report-intro-seen'

/**
 * The first-run notice: feedback matters, and sending it needs a free GitHub account. Shown until
 * dismissed, then never again.
 */
export async function mountReportIntro(root: HTMLElement, repo: Pick<LearnerRepository, 'getSetting' | 'setSetting'> | Promise<Pick<LearnerRepository, 'getSetting' | 'setSetting'>>): Promise<void> {
  root.hidden = true
  const store = await repo
  if ((await store.getSetting(REPORT_INTRO_SETTING)) === true) return
  const doc = root.ownerDocument
  const dismiss = doc.createElement('button')
  dismiss.type = 'button'
  dismiss.textContent = 'Got it'
  // Hidden once stored (a few ms), so a reload straight after can't bring it back. If storing
  // fails it is hidden anyway, for this session.
  dismiss.addEventListener('click', async () => {
    dismiss.disabled = true
    await store.setSetting(REPORT_INTRO_SETTING, true).catch(() => {})
    root.hidden = true
  })
  const heading = doc.createElement('h2')
  heading.textContent = 'Your feedback improves Probe'
  const p1 = doc.createElement('p')
  p1.textContent = 'Feedback is important to keep improving the app. Use the Feedback button (the speech bubble with an exclamation mark) at the top of any screen to tell us what works, what’s wrong or what’s missing.'
  const p2 = doc.createElement('p')
  p2.textContent = GITHUB_ACCOUNT_NOTE
  root.replaceChildren(heading, p1, p2, dismiss)
  root.hidden = false
}
