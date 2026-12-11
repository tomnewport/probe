/**
 * Probe's own on-screen keyboard for typed answers on phones. It replaces the phone's keyboard
 * (the field gets `inputmode="none"`), so it never pushes the question around, and it can flip
 * between an English QWERTY layout and a German QWERTZ layout with ä, ö, ü and ß in their usual
 * places. It opens in the answer's language. On devices with a mouse or trackpad as the main
 * pointer it isn't shown, and the physical keyboard is used.
 *
 * Keys keep focus (and the caret) in the field: they insert at the caret with `setRangeText` and
 * fire the same `input` event typing does, so grading works as with any keyboard. Enter fires a
 * keydown for Enter on the field. ⇧ capitalises the next letter.
 */

export type KeyboardLayout = 'en' | 'de'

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

export function createOnScreenKeyboard(input: HTMLInputElement, initial: KeyboardLayout): OnScreenKeyboard {
  const doc = input.ownerDocument
  let layout = initial
  let shift = false
  let needed: ReadonlySet<string> = new Set()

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
    b.addEventListener('pointerdown', (e) => e.preventDefault())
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
    const start = input.selectionStart ?? input.value.length
    const end = input.selectionEnd ?? input.value.length
    if (start === end && start === 0) return
    // Remove a whole character, even one made of two code units.
    const from = start === end ? start - (/[\uDC00-\uDFFF]/.test(input.value[start - 1] ?? '') ? 2 : 1) : start
    input.setRangeText('', from, end, 'end')
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }))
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
    const flip = button('osk-key osk-wide osk-layout', layout === 'de' ? 'DE' : 'EN', layout === 'de' ? 'German layout, switch to English' : 'English layout, switch to German')
    flip.addEventListener('click', () => {
      layout = layout === 'de' ? 'en' : 'de'
      render()
    })
    const comma = button('osk-key', ',')
    comma.addEventListener('click', () => insert(','))
    const space = button('osk-key osk-space', 'space', 'Space')
    space.addEventListener('click', () => insert(' '))
    const stop = button('osk-key', '.')
    stop.addEventListener('click', () => insert('.'))
    const enter = button('osk-key osk-wide osk-enter', '↵', 'Enter')
    enter.addEventListener('click', () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    })
    bottom.append(flip, comma, space, stop, enter)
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
