/**
 * Probe's optional on-screen keyboard for typed answers on phones. When selected, it replaces
 * the device keyboard (the field gets `inputmode="none"`). Its layout follows
 * the answer's language: English QWERTY, or German QWERTZ with ä, ö, ü and ß in their usual
 * places. The 123 key switches to digits and punctuation. There is no Enter key, since
 * a stray Enter would commit a half-typed answer. On devices with a mouse or trackpad as
 * the main pointer the physical keyboard is used.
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
const SYMBOLS = ['1234567890', '!?"\'“”„:;', '()/–-+&']
type KeyboardField = HTMLInputElement | HTMLTextAreaElement

/** The German letters, which can be marked as still needed for the model answer. */
export const GERMAN_LETTERS = ['ä', 'ö', 'ü', 'ß'] as const

export interface OnScreenKeyboard {
  root: HTMLElement
  layout(): KeyboardLayout
  setLayout(layout: KeyboardLayout): void
  /** Marks letters the model answer still needs (the "Highlight needed German letters" setting). */
  markNeeded(needed: ReadonlySet<string>): void
}

function syncInputMode(input: KeyboardField): void {
  const doc = input.ownerDocument
  const useProbeKeyboard = doc.documentElement.dataset.practiceKeyboard === 'probe'
    && doc.defaultView?.matchMedia?.('(pointer: coarse)').matches
  if (useProbeKeyboard) input.inputMode = 'none'
  else input.removeAttribute('inputmode')
}

/** Update existing fields when the keyboard preference or main pointer changes. */
export function syncPracticeKeyboard(doc: Document): void {
  doc.querySelectorAll<KeyboardField>('[data-probe-keyboard-input]').forEach(syncInputMode)
}

/** A push-to-talk key: held down, it records; let go, it stops (and the caller sends it). */
export interface TalkKey {
  press(): void
  release(): void
  /** The microphone's level, 0 to 1, so the waveform follows the voice; without it, it just moves. */
  level?(): number
}

/** Bars in the talk key's waveform, and how tall each may get (a gentle hump). */
const WAVE_SHAPE = [0.45, 0.7, 0.9, 1, 0.8, 1, 0.9, 0.7, 0.45]

const MIC_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></svg>'

export function createOnScreenKeyboard(
  input: KeyboardField,
  initial: KeyboardLayout,
  opts: { talk?: TalkKey } = {},
): OnScreenKeyboard {
  const doc = input.ownerDocument
  input.dataset.probeKeyboardInput = ''
  syncInputMode(input)
  let layout = initial
  let shift = false
  let symbols = false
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
    // A full-width bar under the keys: mic, "Hold to talk", and a waveform while held.
    const key = button('osk-talk', '', 'Hold to talk')
    key.innerHTML = MIC_ICON
    const text = doc.createElement('span')
    text.className = 'osk-talk-text'
    text.textContent = 'Hold to talk'
    const wave = doc.createElement('span')
    wave.className = 'osk-wave'
    const bars = WAVE_SHAPE.map(() => wave.appendChild(doc.createElement('span')))
    if (keys.level) wave.classList.add('osk-wave-live')
    key.append(text, wave)
    key.setAttribute('aria-pressed', 'false')
    let held = false
    let frame: number | undefined
    const win = doc.defaultView
    // With a level, each bar follows the voice; otherwise CSS animates them.
    // A gentle idle ripple underneath, so the bars still move in silence (or where the level
    // reads 0, e.g. a suspended audio context), and the voice lifts them.
    const draw = (t: number) => {
      const level = keys.level?.() ?? 0
      bars.forEach((bar, i) => {
        const idle = 0.25 + 0.15 * Math.sin(t / 180 + i * 0.9)
        const voice = level * WAVE_SHAPE[i] * (0.75 + Math.random() * 0.5)
        bar.style.transform = `scaleY(${Math.min(1, Math.max(idle, voice)).toFixed(3)})`
      })
      frame = win?.requestAnimationFrame(draw)
    }
    const down = () => {
      if (held || input.readOnly) return
      held = true
      key.setAttribute('aria-pressed', 'true')
      text.textContent = 'Let go to send'
      keys.press()
      if (keys.level && win?.requestAnimationFrame) frame = win.requestAnimationFrame(draw)
    }
    const up = () => {
      if (!held) return
      held = false
      key.setAttribute('aria-pressed', 'false')
      text.textContent = 'Hold to talk'
      if (frame !== undefined) win?.cancelAnimationFrame(frame)
      frame = undefined
      for (const bar of bars) bar.style.transform = ''
      keys.release()
    }
    key.addEventListener('pointerdown', (e) => {
      // Keep the hold even if the finger drifts off the bar.
      try {
        key.setPointerCapture?.(e.pointerId)
      } catch {
        // No capture (e.g. a synthetic event): the hold still works.
      }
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
    const rows = (symbols ? SYMBOLS : LETTERS[layout]).map((letters, i) => {
      const row = doc.createElement('div')
      row.className = 'osk-row'
      if (i === 2 && !symbols) {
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
    const layer = button('osk-key osk-wide osk-layer', symbols ? 'ABC' : '123', symbols ? 'Letters' : 'Numbers and punctuation')
    layer.addEventListener('click', () => {
      const hadFocus = doc.activeElement === layer
      shift = false
      symbols = !symbols
      render()
      if (hadFocus) root.querySelector<HTMLButtonElement>('.osk-layer')?.focus()
    })
    const comma = button('osk-key', ',')
    comma.addEventListener('click', () => insert(','))
    const space = button('osk-key osk-space', 'space', 'Space')
    space.addEventListener('click', () => insert(' '))
    const stop = button('osk-key', '.')
    stop.addEventListener('click', () => insert('.'))
    bottom.append(layer, comma, space, stop)
    root.append(...rows, bottom)
    if (opts.talk) {
      const talkRow = doc.createElement('div')
      talkRow.className = 'osk-row osk-talk-row'
      talkRow.append(talkKey(opts.talk))
      root.append(talkRow)
    }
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
