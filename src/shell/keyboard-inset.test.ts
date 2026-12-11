// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { trackKeyboardInset } from './keyboard-inset'

describe('trackKeyboardInset', () => {
  it('sets the height the keyboard covers, and follows the visual viewport', () => {
    const listeners: Record<string, () => void> = {}
    const viewport = { height: 800, offsetTop: 0, addEventListener: (type: string, l: () => void) => (listeners[type] = l) }
    const style = new Map<string, string>()
    const win = {
      innerHeight: 800,
      visualViewport: viewport,
      document: { documentElement: { style: { setProperty: (k: string, v: string) => style.set(k, v) } } },
    } as unknown as Window
    trackKeyboardInset(win)
    expect(style.get('--keyboard-inset')).toBe('0px')
    viewport.height = 500
    listeners.resize()
    expect(style.get('--keyboard-inset')).toBe('300px')
  })
})
