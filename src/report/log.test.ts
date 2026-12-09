import { describe, expect, it, vi } from 'vitest'
import { captureLogs, createLogBuffer, type LogSource } from './log'

describe('createLogBuffer', () => {
  it('keeps the most recent entries, oldest first', () => {
    const buffer = createLogBuffer(3, () => 5)
    for (const n of [1, 2, 3, 4]) buffer.add('info', `m${n}`)
    expect(buffer.entries().map((e) => e.message)).toEqual(['m2', 'm3', 'm4'])
    expect(buffer.entries()[0]).toEqual({ at: 5, level: 'info', message: 'm2' })
  })

  it('shortens a very long message', () => {
    const buffer = createLogBuffer()
    buffer.add('log', 'x'.repeat(2000))
    expect(buffer.entries()[0].message.length).toBe(501)
  })
})

describe('captureLogs', () => {
  it('records console messages and uncaught errors, and still calls the console', () => {
    const original = { error: vi.fn(), warn: vi.fn(), info: vi.fn(), log: vi.fn() }
    const listeners: Record<string, (e: Event) => void> = {}
    const source: LogSource = { console: { ...original }, addEventListener: (type, l) => (listeners[type] = l) }
    const buffer = createLogBuffer()
    captureLogs(source, buffer)

    source.console.warn('careful', { n: 1 })
    source.console.error(new TypeError('bad'))
    listeners.error(Object.assign(new Event('error'), { message: 'boom' }))
    listeners.unhandledrejection(Object.assign(new Event('unhandledrejection'), { reason: new Error('nope') }))

    expect(original.warn).toHaveBeenCalledWith('careful', { n: 1 })
    expect(buffer.entries().map((e) => [e.level, e.message])).toEqual([
      ['warn', 'careful {"n":1}'],
      ['error', 'TypeError: bad'],
      ['error', 'Uncaught boom'],
      ['error', 'Unhandled rejection: Error: nope'],
    ])
  })
})
