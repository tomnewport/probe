// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ContentBundle } from '../content/schema'
import type { ReviewSchedule, Writable } from '../learner/repository'
import { FakeWindow } from '../shell/fake-window'
import { mountShell } from '../shell/shell'
import type { DeckRepository } from './deck'
import { mountPhrasebook, type PhrasebookContent } from './phrasebook'

// Test against the real markup in index.html and the real content bundle.
const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8')
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g, '')
const bundle = JSON.parse(readFileSync(resolve(__dirname, '../../content/bundle.json'), 'utf8')) as ContentBundle
// Every vocab item as shown (nouns with their article), in German alphabetical order ignoring articles.
const collator = new Intl.Collator('de', { sensitivity: 'base' })
const ALL = [...bundle.vocab]
  .sort((a, b) => collator.compare(a.de, b.de))
  .map((item) => (item.article ? `${item.article} ${item.de}` : item.de))

class MemoryDeck implements DeckRepository {
  reviews = new Map<string, ReviewSchedule>()
  async listReviews() {
    return [...this.reviews.values()]
  }
  async getReview(id: string) {
    return this.reviews.get(id)
  }
  async putReview(r: Writable<ReviewSchedule>) {
    const record = { ...r, updatedAt: 1 }
    this.reviews.set(r.id, record)
    return record
  }
}

const NOW = Date.UTC(2026, 11, 1, 9)
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}
const root = () => document.getElementById('phrasebook')!
const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ').trim()
const rows = () => [...root().querySelectorAll<HTMLLIElement>('.phrasebook-entries li')]
const visible = () => rows().filter((li) => !li.hidden).map((li) => text(li.querySelector('.phrasebook-de')!))
const input = () => root().querySelector<HTMLInputElement>('input[type="search"]')!
const count = () => text(root().querySelector('.phrasebook-count')!)
const search = (q: string) => {
  input().value = q
  input().dispatchEvent(new Event('input', { bubbles: true }))
}
const button = (name: string) =>
  [...root().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.getAttribute('aria-label') === name)!
const tab = (name: string) =>
  [...document.querySelectorAll<HTMLAnchorElement>('nav a')].find((a) => a.textContent?.trim() === name)!
const click = (el: HTMLElement) =>
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))

function mount(url = '/probe/#/phrasebook', { content = bundle as PhrasebookContent, repo = new MemoryDeck() } = {}) {
  const playAudio = vi.fn()
  const phrasebook = mountPhrasebook({
    root: root(),
    content: Promise.resolve(content),
    repo: Promise.resolve(repo),
    base: '/probe/',
    playAudio,
    now: () => NOW,
  })
  const win = new FakeWindow(url)
  mountShell(document, win, (screen) => void phrasebook.onScreen(screen))
  return { repo, playAudio, phrasebook }
}

describe('Phrasebook screen', () => {
  beforeEach(() => {
    document.body.innerHTML = body
  })

  it('lists every vocab item from content with a labelled search field', async () => {
    mount()
    await settle()
    expect(ALL).toEqual(expect.arrayContaining(['der Pförtner', 'die Probebühne']))
    expect(visible()).toEqual(ALL)
    expect(count()).toBe(`${ALL.length} entries`)
    const field = input()
    expect(root().querySelector(`label[for="${field.id}"]`)?.textContent).toBe('Search German or English')
    expect(field.closest('[role="search"]')).not.toBeNull()
    expect(root().querySelector('.phrasebook-de')?.getAttribute('lang')).toBe('de')
    expect(text(rows()[ALL.indexOf('der Pförtner')])).toContain('stage door keeper; porter')
  })

  it('keeps phrase alternatives out of the displayed entries and their primary audio', async () => {
    const phrase: ContentBundle['vocab'][number] = {
      id: 'phrase.wait',
      de: 'Warten Sie bitte',
      en: ['Please wait', 'Wait here'],
      partOfSpeech: 'phrase',
      audioId: 'audio.wait',
      alternatives: { en: ['Hold on please'], de: ['Bitte warten Sie'] },
    }
    const { playAudio } = mount(undefined, {
      content: { vocab: [phrase], audio: [{ id: 'audio.wait', file: 'audio/wait.mp3', source: 'recorded' }] },
    })
    await settle()
    expect(rows()).toHaveLength(1)
    expect(visible()).toEqual(['Warten Sie bitte'])
    expect(text(rows()[0].querySelector('.phrasebook-en')!)).toBe('Please wait; Wait here')
    expect(root().textContent).not.toContain('Hold on please')
    expect(root().textContent).not.toContain('Bitte warten Sie')
    click(button('Play: Warten Sie bitte'))
    expect(playAudio).toHaveBeenCalledWith({ audioId: 'audio.wait', text: 'Warten Sie bitte' })
  })

  it('searches German and English, umlaut-insensitively', async () => {
    mount()
    await settle()
    search('pfortner')
    expect(visible()).toEqual(['der Pförtner'])
    expect(count()).toBe('1 entry')
    search('Probebuehne')
    expect(visible()).toEqual(['die Probebühne', 'Wo finde ich die Probebühne?'])
    search('Probebühne')
    expect(visible()).toEqual(['die Probebühne', 'Wo finde ich die Probebühne?'])
    search('rehearsal stage')
    expect(visible()).toEqual(['die Probebühne', 'Wo finde ich die Probebühne?'])
    search('PORTER')
    expect(visible()).toEqual(['der Pförtner'])
    search('Xylophon')
    expect(visible()).toEqual([])
    expect(count()).toBe('No entries match “Xylophon”.')
    search('')
    expect(visible()).toEqual(ALL)
  })

  it('splits compounds into parts, each showing its English when tapped (#138)', async () => {
    mount()
    await settle()
    const entry = rows()[ALL.indexOf('die Probebühne')]
    const parts = [...entry.querySelectorAll<HTMLButtonElement>('.phrasebook-de button.word-part')]
    expect(parts.map((b) => b.textContent)).toEqual(['Probe', 'bühne'])
    click(parts[1])
    expect(entry.querySelector('[role="tooltip"]')?.textContent).toBe('stage')
    click(parts[1])
    expect(entry.querySelector('[role="tooltip"]')).toBeNull()
    // A word that isn't a compound has no parts.
    expect(rows()[ALL.indexOf('der Pförtner')].querySelector('button.word-part')).toBeNull()
  })

  it('offers audio only for entries that have a clip, and plays it', async () => {
    const { playAudio } = mount()
    await settle()
    const play = button('Play: der Pförtner')
    expect(play.textContent).toBe('Play')
    expect(button('Play: die Probebühne')).toBeUndefined()
    click(play)
    expect(playAudio).toHaveBeenCalledWith({ audioId: 'audio.vocab.pfoertner', text: 'der Pförtner' })
  })

  it('does not offer audio when the clip the item names is missing from the bundle', async () => {
    const { playAudio } = mount(undefined, { content: { ...bundle, audio: [] } })
    await settle()
    expect(root().querySelector('button[aria-label^="Play"]')).toBeNull()
    expect(playAudio).not.toHaveBeenCalled()
  })

  it('"Add to review" puts the entry’s cards in the review deck, due now', async () => {
    const { repo } = mount()
    await settle()
    const add = button('Add to review: der Pförtner')
    expect(add.textContent).toBe('Add to review')
    click(add)
    await settle()
    expect([...repo.reviews.keys()]).toEqual(['vocab.pfoertner:de-en', 'vocab.pfoertner:en-de'])
    expect(repo.reviews.get('vocab.pfoertner:de-en')).toMatchObject({ due: NOW, reps: 0 })
    expect(add.textContent).toBe('In review')
    expect(add.getAttribute('aria-label')).toBe('In review: der Pförtner')
    expect(add.getAttribute('aria-disabled')).toBe('true')
    expect(root().querySelector('.visually-hidden[role="status"]')?.textContent).toBe('der Pförtner added to review.')

    // A second press does nothing.
    repo.reviews.clear()
    click(add)
    await settle()
    expect(repo.reviews.size).toBe(0)
  })

  it('shows entries already in the deck as in review, refreshed on each visit', async () => {
    const repo = new MemoryDeck()
    for (const id of ['vocab.probebuehne:de-en', 'vocab.probebuehne:en-de'])
      await repo.putReview({ id, due: NOW, reps: 1, lapses: 0, params: {} })
    mount(undefined, { repo })
    await settle()
    expect(button('In review: die Probebühne').getAttribute('aria-disabled')).toBe('true')
    expect(button('Add to review: der Pförtner')).toBeDefined()

    // Reviewed elsewhere (e.g. a lesson) while away from the phrasebook.
    click(tab('Today'))
    for (const id of ['vocab.pfoertner:de-en', 'vocab.pfoertner:en-de'])
      await repo.putReview({ id, due: NOW, reps: 1, lapses: 0, params: {} })
    search('pfört')
    click(tab('Phrasebook'))
    await settle()
    expect(button('In review: der Pförtner')).toBeDefined()
    // The list isn't rebuilt, so the search is kept.
    expect(input().value).toBe('pfört')
    expect(visible()).toEqual(['der Pförtner'])
  })

  it('only loads when the Phrasebook is shown', async () => {
    mount('/probe/#/syllabus')
    await settle()
    expect(text(root())).toBe('Loading…')
    click(tab('Phrasebook'))
    await settle()
    expect(rows()).toHaveLength(ALL.length)
  })

  it('still lists, searches and plays entries when the learner store can’t be opened', async () => {
    const playAudio = vi.fn()
    const phrasebook = mountPhrasebook({
      root: root(),
      content: Promise.resolve(bundle),
      repo: Promise.reject(new Error('IndexedDB blocked')),
      base: '/probe/',
      playAudio,
      now: () => NOW,
    })
    await phrasebook.onScreen('phrasebook')
    expect(visible()).toEqual(ALL)
    search('porter')
    expect(visible()).toEqual(['der Pförtner'])
    click(button('Play: der Pförtner'))
    expect(playAudio).toHaveBeenCalledWith({ audioId: 'audio.vocab.pfoertner', text: 'der Pförtner' })

    const add = button('Add to review: der Pförtner')
    click(add)
    await settle()
    expect(add.textContent).toBe('Add to review')
    expect(add.hasAttribute('aria-disabled')).toBe(false)
    expect(root().querySelector('.visually-hidden[role="status"]')?.textContent).toBe(
      'Couldn’t add der Pförtner to review. Try again.',
    )
  })

  it('announces a failed add and lets the learner try again', async () => {
    const repo = new MemoryDeck()
    const put = vi.spyOn(repo, 'putReview').mockRejectedValueOnce(new Error('quota'))
    mount(undefined, { repo })
    await settle()
    const add = button('Add to review: der Pförtner')
    click(add)
    await settle()
    expect(add.textContent).toBe('Add to review')
    expect(add.getAttribute('aria-label')).toBe('Add to review: der Pförtner')
    expect(add.hasAttribute('aria-disabled')).toBe(false)
    expect(root().querySelector('.visually-hidden[role="status"]')?.textContent).toBe(
      'Couldn’t add der Pförtner to review. Try again.',
    )

    put.mockRestore()
    click(add)
    await settle()
    expect(add.textContent).toBe('In review')
    expect(repo.reviews.has('vocab.pfoertner:de-en')).toBe(true)
    expect(root().querySelector('.visually-hidden[role="status"]')?.textContent).toBe('der Pförtner added to review.')
  })

  it('says so when the content can’t be loaded', async () => {
    const phrasebook = mountPhrasebook({
      root: root(),
      content: Promise.reject(new Error('offline')),
      repo: Promise.resolve(new MemoryDeck()),
      base: '/',
    })
    await phrasebook.onScreen('phrasebook')
    expect(text(root())).toBe('The phrasebook is unavailable right now.')
  })
})
