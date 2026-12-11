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

  it('capitalises one letter after Shift', () => {
    const { input, key } = setup('en')
    key('Shift').click()
    expect(key('Shift').getAttribute('aria-pressed')).toBe('true')
    key('W').click()
    key('o').click()
    expect(input.value).toBe('Wo')
    expect(key('Shift').getAttribute('aria-pressed')).toBe('false')
  })

  it('flips between English and German layouts', () => {
    const { keyboard, key } = setup('en')
    expect(keyboard.root.textContent).not.toContain('ä')
    key('English layout, switch to German').click()
    expect(keyboard.layout()).toBe('de')
    expect(keyboard.root.textContent).toContain('ä')
    key('German layout, switch to English').click()
    expect(keyboard.layout()).toBe('en')
  })

  it('sends Enter to the field and types nothing into a read-only field', () => {
    const { input, key } = setup()
    const enter = vi.fn()
    input.addEventListener('keydown', (e) => enter(e.key))
    key('Enter').click()
    expect(enter).toHaveBeenCalledWith('Enter')
    input.readOnly = true
    key('a').click()
    expect(input.value).toBe('')
  })

  it('keeps focus in the field when a key is pressed', () => {
    const { key } = setup()
    const down = new Event('pointerdown', { cancelable: true })
    key('a').dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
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
})
