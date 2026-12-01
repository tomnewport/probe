import {
  backupFileName,
  createBackup,
  parseBackup,
  restoreBackup,
  serializeBackup,
  type Backup,
  type BackupRepository,
} from '../learner/backup'
import type { ImportMode } from '../learner/repository'

/** Saves a file to the learner's device. */
export type Download = (blob: Blob, fileName: string) => void

export interface BackupUiOptions {
  /** The element in Settings that the export and import controls render into. */
  root: HTMLElement
  repo: Promise<BackupRepository>
  /** The clock, in epoch ms (tests pass a fixed one). */
  now?: () => number
  /** Defaults to a temporary `<a download>` link. */
  download?: Download
}

export interface BackupUi {
  /** Resolves when the current export or import has finished (for tests). */
  settled(): Promise<void>
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function downloadWithLink(doc: Document): Download {
  return (blob, fileName) => {
    const url = URL.createObjectURL(blob)
    const link = doc.createElement('a')
    link.href = url
    link.download = fileName
    link.hidden = true
    doc.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}

/** What a backup holds, in words, for the import confirmation. */
export function describeBackup(backup: Backup): string {
  const { progress, reviews, attempts } = backup.records
  const date = new Date(backup.exportedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })
  return (
    `Exported ${date}: ${plural(progress.length, 'lesson', 'lessons')}, ` +
    `${plural(reviews.length, 'review card', 'review cards')} and ${plural(attempts.length, 'answer', 'answers')}.`
  )
}

/**
 * Settings: export the learner's progress to a JSON file, and import one.
 *
 * Export downloads every learner record as a versioned backup file. Import
 * validates the chosen file first; nothing is written until the learner
 * confirms, choosing to merge it with this device's progress (the more recent
 * copy of each record wins) or to replace this device's progress with it.
 */
export function mountBackup({ root, repo, now = Date.now, download }: BackupUiOptions): BackupUi {
  const doc = root.ownerDocument
  const save = download ?? downloadWithLink(doc)
  let pending: Promise<void> = Promise.resolve()

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    return node
  }
  const button = (text: string) => {
    const b = el('button', text)
    b.type = 'button'
    return b
  }

  const intro = el('p', 'Changing phones? Export your progress to a file, then import it on the new device.')
  const exportButton = button('Export progress')

  const fileInput = el('input')
  fileInput.type = 'file'
  fileInput.accept = '.json,application/json'
  fileInput.id = 'backup-file'
  const fileLabel = el('label', 'Import progress from a file')
  fileLabel.htmlFor = fileInput.id

  const confirm = el('div')
  confirm.className = 'backup-confirm'
  confirm.hidden = true
  const summary = el('p')
  summary.id = 'backup-summary'
  const question = el('p', 'Merge it with the progress on this device, or replace this device’s progress with it?')
  question.id = 'backup-question'
  // A labelled group, so moving focus to Merge reads what the file holds and what the choice means.
  confirm.setAttribute('role', 'group')
  confirm.setAttribute('aria-labelledby', `${summary.id} ${question.id}`)
  const mergeButton = button('Merge')
  const replaceButton = button('Replace')
  const cancelButton = button('Cancel')
  const actions = el('div')
  actions.className = 'backup-actions'
  actions.append(mergeButton, replaceButton, cancelButton)
  confirm.append(summary, question, actions)

  const status = el('p')
  status.setAttribute('role', 'status')

  const controls = el('div')
  controls.className = 'backup-controls'
  controls.append(exportButton, fileLabel, fileInput)
  root.replaceChildren(intro, controls, confirm, status)

  let chosen: Backup | undefined
  // Tasks run one at a time. A task that throws must not stop the ones after it.
  const run = (task: () => Promise<void>) => {
    pending = pending.then(task).catch(() => {})
    return pending
  }
  const closeConfirm = () => {
    chosen = undefined
    confirm.hidden = true
    fileInput.value = ''
  }

  exportButton.addEventListener('click', () =>
    run(async () => {
      try {
        const at = now()
        const backup = await createBackup(await repo, at)
        save(new Blob([serializeBackup(backup)], { type: 'application/json' }), backupFileName(at))
        status.textContent = 'Progress exported.'
      } catch {
        status.textContent = 'Couldn’t export your progress. Please try again.'
      }
    }),
  )

  fileInput.addEventListener('change', () =>
    run(async () => {
      const file = fileInput.files?.[0]
      if (!file) return
      let text: string
      try {
        text = await file.text()
      } catch {
        closeConfirm()
        status.textContent = 'Couldn’t read that file. Please choose it again.'
        return
      }
      const result = parseBackup(text)
      if (!result.ok) {
        closeConfirm()
        status.textContent = result.error
        return
      }
      chosen = result.backup
      summary.textContent = describeBackup(chosen)
      status.textContent = ''
      confirm.hidden = false
      mergeButton.focus()
    }),
  )

  const restore = (mode: ImportMode) =>
    run(async () => {
      if (!chosen) return
      const backup = chosen
      closeConfirm()
      try {
        await restoreBackup(await repo, backup, mode)
        status.textContent = mode === 'merge' ? 'Progress merged.' : 'Progress replaced.'
      } catch {
        status.textContent = 'Couldn’t import your progress. Nothing was changed.'
      }
      fileInput.focus()
    })
  mergeButton.addEventListener('click', () => restore('merge'))
  replaceButton.addEventListener('click', () => restore('replace'))
  cancelButton.addEventListener('click', () => {
    closeConfirm()
    status.textContent = 'Import cancelled.'
    fileInput.focus()
  })

  return { settled: () => pending }
}
