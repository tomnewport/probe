// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { celebrate, CONFETTI_PIECES } from './celebration'

describe('celebrate', () => {
  it('adds a hidden burst of confetti that removes itself', () => {
    vi.useFakeTimers()
    const container = document.createElement('div')
    document.body.append(container)
    const burst = celebrate(container, () => 0.5)
    expect(burst.getAttribute('aria-hidden')).toBe('true')
    expect(burst.children).toHaveLength(CONFETTI_PIECES)
    expect((burst.children[0] as HTMLElement).style.getPropertyValue('--confetti-x')).toMatch(/px$/)
    vi.runAllTimers()
    expect(container.contains(burst)).toBe(false)
    vi.useRealTimers()
  })
})
