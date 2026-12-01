// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import type { AudioPack } from '../content/packs'
import type { Fetch, PackCache } from './audio-packs'
import { renderPack } from './pack-ui'

const pack: AudioPack = {
  id: 'ankommen',
  title: 'Ankommen',
  bytes: 400,
  files: [
    { url: 'content/audio/a.mp3', bytes: 100, source: 'tts' },
    { url: 'content/audio/b.mp3', bytes: 100, source: 'tts' },
    { url: 'content/audio/c.mp3', bytes: 100, source: 'tts' },
    { url: 'content/audio/d.mp3', bytes: 100, source: 'tts' },
  ],
}

function fakeCache(initial: string[] = []): PackCache {
  const urls = new Set(initial)
  return {
    match: async (url) => (urls.has(url) ? new Response('x') : undefined),
    put: async (url) => void urls.add(url),
  }
}

const ok: Fetch = async () => new Response('audio')
const flush = () => new Promise((r) => setTimeout(r, 0))

let list: HTMLUListElement
let announcer: HTMLParagraphElement
beforeEach(() => {
  document.body.innerHTML = '<ul id="packs"></ul><p id="announcer" role="status"></p>'
  list = document.getElementById('packs') as HTMLUListElement
  announcer = document.getElementById('announcer') as HTMLParagraphElement
})

const render = (p: AudioPack, cache: PackCache, fetchFn: Fetch = ok) =>
  renderPack(p, { list, announcer, cache, fetchFn, base: '/' })

describe('renderPack', () => {
  it('gives the download button an accessible name that identifies the pack and size', async () => {
    const button = await render(pack, fakeCache())
    expect(button.textContent).toBe('Download 400 B, Ankommen audio')
    expect(button.querySelector('.visually-hidden')?.textContent).toBe(', Ankommen audio')
    expect(button.hasAttribute('aria-disabled')).toBe(false)
    expect(button.disabled).toBe(false)
    expect(list.querySelector('li span')?.textContent).toBe('Ankommen')
  })

  it('keeps focus on the button and announces progress and success', async () => {
    const button = await render(pack, fakeCache())
    const announcements: string[] = []
    new MutationObserver(() => announcements.push(announcer.textContent ?? '')).observe(announcer, {
      childList: true,
      characterData: true,
      subtree: true,
    })
    button.focus()
    button.click()
    await flush()
    await flush()

    expect(document.activeElement).toBe(button)
    expect(button.disabled).toBe(false)
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.textContent).toBe('Downloaded (400 B), Ankommen audio')
    expect(announcer.textContent).toBe('Ankommen audio downloaded')
    expect(announcements).toEqual([
      'Downloading Ankommen audio, 400 B',
      'Ankommen audio: 25% downloaded',
      'Ankommen audio: 50% downloaded',
      'Ankommen audio: 75% downloaded',
      'Ankommen audio downloaded',
    ])
  })

  it('ignores activation while aria-disabled', async () => {
    let calls = 0
    const slow: Fetch = () => {
      calls++
      return new Promise(() => {}) // never resolves: download stays in progress
    }
    const button = await render(pack, fakeCache(), slow)
    button.click()
    await flush()
    expect(button.getAttribute('aria-disabled')).toBe('true')
    button.click()
    await flush()
    expect(calls).toBe(1)
    expect(button.textContent).toBe('Downloading… 0 B of 400 B, Ankommen audio')
  })

  it('announces failure and re-enables the button for a retry', async () => {
    const failing: Fetch = async () => new Response('', { status: 500 })
    const button = await render(pack, fakeCache(), failing)
    button.focus()
    button.click()
    await flush()
    await flush()

    expect(document.activeElement).toBe(button)
    expect(button.hasAttribute('aria-disabled')).toBe(false)
    expect(button.textContent).toBe('Retry download 400 B, Ankommen audio')
    expect(announcer.textContent).toBe('Ankommen audio download failed. Check your connection and try again.')
  })

  it('shows an already downloaded pack as unavailable but focusable', async () => {
    const cache = fakeCache(pack.files.map((f) => `/${f.url}`))
    const button = await render(pack, cache)
    expect(button.textContent).toBe('Downloaded (400 B), Ankommen audio')
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.disabled).toBe(false)
  })

  it('marks a pack without audio as unavailable', async () => {
    const button = await render({ ...pack, bytes: 0, files: [] }, fakeCache())
    expect(button.textContent).toBe('No audio yet, Ankommen audio')
    expect(button.getAttribute('aria-disabled')).toBe('true')
  })
})
