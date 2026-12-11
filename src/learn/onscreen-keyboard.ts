/**
 * Probe's own on-screen keyboard for typed answers on phones. It replaces the phone's keyboard
 * (the field gets `inputmode="none"`), so it never pushes the question around. Its layout follows
 * the answer's language: English QWERTY, or German QWERTZ with ä, ö, ü and ß in their usual
 * places. There is no Enter key (an answer is accepted as it is typed, and a stray Enter would
 * commit a half-typed one) and no layout switch (the app knows the language). On devices with a mouse or trackpad as the main
 * pointer it isn't shown, and the physical keyboard is used.
 *
 * Keys keep focus (and the caret) in the field: they insert at the caret with `setRangeText` and
 * fire the same `input` event typing does, so grading works as with any keyboard. ⇧ capitalises
 * the next letter. With `talk`, a microphone key records while held (push to talk).
 */

export type KeyboardLayout = 'en' | 'de'

/** The shortest time a pressed key stays lit, in ms. */
const PRESS_MS = 120

const LETTERS: Record<KeyboardLayout, readonly string[]> = {
  en: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
  de: ['qwertzuiopü', 'asdfghjklöä', 'yxcvbnmß'],
}

/** The German letters, which can be marked as still needed for the model answer. */
export const GERMAN_LETTERS = ['ä', 'ö', 'ü', 'ß'] as const

export interface OnScreenKeyboard {
  root: HTMLElement
  layout(): KeyboardLayout
  setLayout(layout: KeyboardLayout): void
  /** Marks letters the model answer still needs (the "Highlight needed German letters" setting). */
  markNeeded(needed: ReadonlySet<string>): void
}

/** Whether the main pointer is touch, where the on-screen keyboard replaces the phone's. */
export const usesOnScreenKeyboard = (win: Window = window): boolean =>
  win.matchMedia?.('(pointer: coarse)').matches ?? false

/** A push-to-talk key: held down, it records; let go, it stops (and the caller sends it). */
export interface TalkKey {
  press(): void
  release(): void
}

const MIC_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></svg>'

export function createOnScreenKeyboard(
  input: HTMLInputElement,
  initial: KeyboardLayout,
  opts: { talk?: TalkKey } = {},
): OnScreenKeyboard {
  const doc = input.ownerDocument
  let layout = initial
  let shift = false
  let needed: ReadonlySet<string> = new Set()
  let pressedAt = 0

  const root = doc.createElement('div')
  root.className = 'osk'
  root.setAttribute('role', 'group')
  root.setAttribute('aria-label', 'Keyboard')

  const button = (className: string, text: string, label?: string) => {
    const b = doc.createElement('button')
    b.type = 'button'
    b.className = className
    b.textContent = text
    if (label) b.setAttribute('aria-label', label)
    // Keep focus, the caret and the selection in the field when a key is pressed.
    // A pressed key lights up; done by hand because preventing the default also stops :active
    // on some phones. It stays lit for at least PRESS_MS so a quick tap is still seen.
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      b.classList.add('osk-pressed')
      pressedAt = Date.now()
    })
    const release = () => {
      const left = PRESS_MS - (Date.now() - pressedAt)
      if (left > 0) setTimeout(() => b.classList.remove('osk-pressed'), left)
      else b.classList.remove('osk-pressed')
    }
    b.addEventListener('pointerup', release)
    b.addEventListener('pointercancel', release)
    b.addEventListener('pointerleave', release)
    b.addEventListener('mousedown', (e) => e.preventDefault())
    return b
  }

  const insert = (text: string) => {
    if (input.readOnly) return
    if (doc.activeElement !== input) input.focus({ preventScroll: true })
    const start = input.selectionStart ?? input.value.length
    const end = input.selectionEnd ?? input.value.length
    input.setRangeText(text, start, end, 'end')
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }))
  }

  const backspace = () => {
    if (input.readOnly) return
    if (doc.activeElement !== input) input.focus({ preventScroll: true })
    const start = input.selectionStart ?? input.value.length
    const end = input.selectionEnd ?? input.value.length
    if (start === end && start === 0) return
    // Remove a whole character, even one made of two code units.
    const from = start === end ? start - (/[\uDC00-\uDFFF]/.test(input.value[start - 1] ?? '') ? 2 : 1) : start
    input.setRangeText('', from, end, 'end')
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }))
  }

  // Built once, so a hold survives the layout re-rendering (e.g. Shift).
  let talk: HTMLButtonElement | undefined
  const talkKey = (keys: TalkKey) => {
    if (talk) return talk
    const key = button('osk-key osk-wide osk-talk', '', 'Hold to talk')
    key.innerHTML = MIC_ICON
    key.setAttribute('aria-pressed', 'false')
    let held = false
    const down = () => {
      if (held || input.readOnly) return
      held = true
      key.setAttribute('aria-pressed', 'true')
      keys.press()
    }
    const up = () => {
      if (!held) return
      held = false
      key.setAttribute('aria-pressed', 'false')
      keys.release()
    }
    key.addEventListener('pointerdown', (e) => {
      key.setPointerCapture?.(e.pointerId)
      down()
    })
    key.addEventListener('pointerup', up)
    key.addEventListener('pointercancel', up)
    // From a keyboard or switch (a click with no pointer), a press starts and the next stops.
    key.addEventListener('click', (e) => {
      if (e.detail !== 0) return
      if (held) up()
      else down()
    })
    talk = key
    return key
  }

  const render = () => {
    root.dataset.layout = layout
    root.replaceChildren()
    const rows = LETTERS[layout].map((letters, i) => {
      const row = doc.createElement('div')
      row.className = 'osk-row'
      if (i === 2) {
        const shiftKey = button('osk-key osk-wide osk-shift', '⇧', 'Shift')
        shiftKey.setAttribute('aria-pressed', String(shift))
        shiftKey.addEventListener('click', () => {
          shift = !shift
          render()
        })
        row.append(shiftKey)
      }
      for (const letter of letters) {
        const char = shift && letter !== 'ß' ? letter.toUpperCase() : letter
        const key = button('osk-key', char)
        if ((GERMAN_LETTERS as readonly string[]).includes(letter)) {
          key.classList.add('osk-german')
          if (needed.has(letter)) {
            key.dataset.needed = ''
            const hint = doc.createElement('span')
            hint.className = 'visually-hidden osk-hint'
            hint.textContent = ' (needed in the model answer)'
            key.append(hint)
          }
        }
        key.addEventListener('click', () => {
          insert(char)
          if (shift) {
            shift = false
            render()
          }
        })
        row.append(key)
      }
      if (i === 2) {
        const back = button('osk-key osk-wide osk-back', '⌫', 'Delete')
        back.addEventListener('click', backspace)
        row.append(back)
      }
      return row
    })
    const bottom = doc.createElement('div')
    bottom.className = 'osk-row'
    const comma = button('osk-key', ',')
    comma.addEventListener('click', () => insert(','))
    const space = button('osk-key osk-space', 'space', 'Space')
    space.addEventListener('click', () => insert(' '))
    const stop = button('osk-key', '.')
    stop.addEventListener('click', () => insert('.'))
    if (opts.talk) bottom.append(talkKey(opts.talk))
    bottom.append(comma, space, stop)
    root.append(...rows, bottom)
  }
  render()

  return {
    root,
    layout: () => layout,
    setLayout(next) {
      layout = next
      render()
    },
    markNeeded(next) {
      const same = next.size === needed.size && [...next].every((c) => needed.has(c))
      needed = next
      if (!same) render()
    },
  }
}
