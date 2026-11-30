import { describe, expect, it, vi } from 'vitest'
import { requestPersistence } from './storage'

describe('requestPersistence', () => {
  it('reports unsupported without the Storage API', async () => {
    expect(await requestPersistence(undefined)).toBe('unsupported')
    expect(await requestPersistence({})).toBe('unsupported')
  })

  it('does not ask again when already persisted', async () => {
    const persist = vi.fn(async () => false)
    expect(await requestPersistence({ persisted: async () => true, persist })).toBe('persisted')
    expect(persist).not.toHaveBeenCalled()
  })

  it('reports the browser’s answer', async () => {
    expect(await requestPersistence({ persisted: async () => false, persist: async () => true })).toBe('persisted')
    expect(await requestPersistence({ persisted: async () => false, persist: async () => false })).toBe('denied')
  })

  it('treats errors as denied', async () => {
    expect(await requestPersistence({ persist: async () => Promise.reject(new Error('nope')) })).toBe('denied')
  })
})
