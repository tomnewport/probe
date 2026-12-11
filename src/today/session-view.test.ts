// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { sessionNext } from './session-view'

const step = { kind: 'speed' as const, title: 'Find the place', detail: 'Speed · 8 instructions', href: '#/speed/find-the-place' }

describe('sessionNext', () => {
  it('offers one Continue to the next step, names it, and a quiet second action', () => {
    const again = vi.fn()
    const nav = sessionNext(document, { steps: [step] }, { again: { label: 'Play again', onClick: again } })
    const go = nav.querySelector('a')!
    expect([go.textContent, go.getAttribute('href'), go.getAttribute('aria-label')]).toEqual([
      'Continue',
      '#/speed/find-the-place',
      'Continue: Find the place, speed · 8 instructions',
    ])
    expect(nav.querySelector('.session-end-next')!.textContent).toBe('Next: Find the place')
    expect(nav.querySelectorAll('a')).toHaveLength(1)
    nav.querySelector<HTMLButtonElement>('.session-end-again')!.click()
    expect(again).toHaveBeenCalledOnce()
  })

  it('falls back to Today, or the given place, when nothing is next', () => {
    expect(sessionNext(document, { steps: [] }).querySelector('a')!.getAttribute('href')).toBe('#/')
    const nav = sessionNext(document, null, { fallback: { href: '#/speed', label: 'Back to Speed' } })
    expect([nav.querySelector('a')!.textContent, nav.querySelector('a')!.getAttribute('href')]).toEqual(['Back to Speed', '#/speed'])
    expect(nav.querySelector('.session-end-next')).toBeNull()
    expect(nav.querySelector('button')).toBeNull()
  })
})
