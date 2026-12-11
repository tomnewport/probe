// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createOnScreenKeyboard } from './onscreen-keyboard'
import { renderTypedAnswer } from './typed-answer'

const setup = (layout: 'en' | 'de' = 'de') => {
  const input = document.createElement('input')
  document.body.append(input)
  const keyboard = createOnScreenKeyboard(input, layout)
  document.body.append(keyboard.root)
  input.focus()
  const key = (name: string) =>
    [...keyboard.root.querySelectorAll('button')].find(
      (b) => (b.getAttribute('aria-label') ?? b.firstChild?.textContent) === name,
    )!
  const inputs: string[] = []
  input.addEventListener('input', (e) => inputs.push((e as InputEvent).inputType))
  return { input, keyboard, key, inputs }
}

afterEach(() => document.body.replaceChildren())

describe('on-screen keyboard', () => {
  it('is a labelled group in the chosen layout', () => {
    const { keyboard } = setup('de')
    expect(keyboard.root.getAttribute('role')).toBe('group')
    expect(keyboard.root.getAttribute('aria-label')).toBe('Keyboard')
    const firstRow = keyboard.root.querySelector('.osk-row')!.textContent
    expect(firstRow).toBe('qwertzuiopü')
    expect(keyboard.root.textContent).toContain('ö')
    expect(keyboard.root.textContent).toContain('ß')
  })

  it('types at the caret and fires input events', () => {
    const { input, key, inputs } = setup()
    input.value = 'Pfrtner'
    input.setSelectionRange(2, 2)
    key('ö').click()
    expect(input.value).toBe('Pförtner')
    key('Space').click()
    key('Delete').click()
    expect(input.value).toBe('Pförtner')
    expect(inputs).toEqual(['insertText', 'insertText', 'deleteContentBackward'])
  })

  it('types into its field and focuses it, even when focus was elsewhere', () => {
    const { input, key } = setup('en')
    const other = document.createElement('button')
    document.body.append(other)
    other.focus()
    key('h').click()
    expect(input.value).toBe('h')
    expect(document.activeElement).toBe(input)
    other.focus()
    key('Delete').click()
    expect(input.value).toBe('')
    expect(document.activeElement).toBe(input)
  })

  it('capitalises one letter after Shift', () => {
    const { input, key } = setup('en')
    key('Shift').click()
    expect(key('Shift').getAttribute('aria-pressed')).toBe('true')
    key('W').click()
    key('o').click()
    expect(input.value).toBe('Wo')
    expect(key('Shift').getAttribute('aria-pressed')).toBe('false')
  })

  it('has no Enter key, and types nothing into a read-only field', () => {
    const { input, keyboard, key } = setup()
    const names = [...keyboard.root.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent)
    expect(names).not.toContain('Enter')
    input.readOnly = true
    key('a').click()
    expect(input.value).toBe('')
  })

  it('switches to numbers and punctuation and back to German letters', () => {
    const { input, key } = setup()
    key('Numbers and punctuation').click()
    for (const char of "214-'?") key(char).click()
    expect(input.value).toBe("214-'?")
    key('Letters').click()
    key('ö').click()
    expect(input.value).toBe("214-'?ö")
  })

  it('keeps focus in the field when a key is pressed', () => {
    const { key } = setup()
    const down = new Event('pointerdown', { cancelable: true })
    key('a').dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
    // …and lights the key up while it is held.
    expect(key('a').classList.contains('osk-pressed')).toBe(true)
    key('a').dispatchEvent(new Event('pointercancel'))
  })

  it('marks German letters the model answer still needs', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const field = renderTypedAnswer(container, { accepted: ['mäßig'], label: 'moderate', lang: 'de', onResult: () => {} })
    const needed = () => [...field.keyboard.root.querySelectorAll('[data-needed]')].map((k) => k.firstChild?.textContent)
    expect(needed().sort()).toEqual(['ß', 'ä'].sort())
    expect(field.keyboard.root.querySelector('[data-needed]')!.textContent).toMatch(/ \(needed in the model answer\)$/)
    field.input.value = 'mä'
    field.input.dispatchEvent(new InputEvent('input', { bubbles: true }))
    expect(needed()).toEqual(['ß'])
  })

  it('opens in English for English answers and marks nothing', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const field = renderTypedAnswer(container, { accepted: ['moderate'], label: 'mäßig', lang: 'en', onResult: () => {} })
    expect(field.keyboard.layout()).toBe('en')
    expect(field.keyboard.root.querySelector('[data-needed]')).toBeNull()
  })

  it('puts push to talk in a full-width bar under the keys, with a waveform that follows the level', () => {
    const input = document.createElement('input')
    document.body.append(input)
    const talk = { press: vi.fn(), release: vi.fn(), level: vi.fn(() => 0.5) }
    const frames: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => frames.push(cb))
    const keyboard = createOnScreenKeyboard(input, 'de', { talk })
    const rows = keyboard.root.querySelectorAll('.osk-row')
    const last = rows[rows.length - 1]
    expect(last.classList.contains('osk-talk-row')).toBe(true)
    const key = last.querySelector<HTMLElement>('.osk-talk')!
    expect(key.getAttribute('aria-label')).toBe('Hold to talk')
    expect(key.querySelectorAll('.osk-wave span').length).toBeGreaterThan(4)
    key.dispatchEvent(new Event('pointerdown', { cancelable: true }))
    expect(talk.press).toHaveBeenCalledOnce()
    expect(key.querySelector('.osk-talk-text')!.textContent).toBe('Let go to send')
    frames.shift()!(0)
    expect(talk.level).toHaveBeenCalled()
    expect(key.querySelector<HTMLElement>('.osk-wave span')!.style.transform).toMatch(/^scaleY\(/)
    key.dispatchEvent(new Event('pointerup'))
    expect(talk.release).toHaveBeenCalledOnce()
    expect(key.querySelector('.osk-talk-text')!.textContent).toBe('Hold to talk')
    vi.restoreAllMocks()
  })
})
