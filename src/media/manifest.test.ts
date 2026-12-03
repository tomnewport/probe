import { afterAll, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkManifest, planMedia, type MediaManifest, type RuntimeSelection } from './manifest'
import { planFromRepo } from './repo'
import { mediaValidation, readMediaManifest } from './vite-plugin'

const cast = [
  { characterId: 'karl', name: 'Karl' },
  { characterId: 'mira', name: 'Mira' },
  { characterId: 'toni', name: 'Toni' },
]
const selection = (): RuntimeSelection => ({
  fallbackScene: 'scene-1',
  reactions: [{ id: 'r-karl', characterId: 'karl', intent: 'teaching', loop: true, source: 'docs/r/r-karl.webm' }],
  scenes: [{ id: 'scene-1', mood: 'comedic', characters: ['toni', 'mira'], source: 'docs/s/scene-1.mp4' }],
})
const metadata: Record<string, Record<string, unknown>> = {
  'docs/r/r-karl.json': { id: 'r-karl', characterId: 'karl', intent: 'teaching', loop: true, action: 'He points.', observedAction: 'Karl points up and left.' },
  'docs/s/scene-1.json': {
    id: 'scene-1',
    title: 'Pins and needles',
    mood: 'comedic',
    characters: [{ characterId: 'toni' }, { characterId: 'mira' }],
    frameCount: 72,
    fps: 24,
    observedAction: 'Toni pins the hem; Mira wobbles.',
  },
}
const read = (meta = metadata) => (path: string) => meta[path]

describe('planMedia', () => {
  it('takes ids, characters, intent or mood, loop, frames and alt text from the metadata', () => {
    const { items, errors } = planMedia(selection(), read(), cast)
    expect(errors).toEqual([])
    expect(items).toEqual([
      {
        id: 'r-karl',
        family: 'reaction',
        characterId: 'karl',
        intent: 'teaching',
        loop: true,
        frameCount: 12,
        fps: 12,
        sprite: { columns: 4, rows: 3, frameSize: 192 },
        alt: 'Karl: Karl points up and left.',
        source: 'docs/r/r-karl.webm',
      },
      {
        id: 'scene-1',
        family: 'scene',
        characterIds: ['toni', 'mira'],
        mood: 'comedic',
        loop: false,
        frameCount: 72,
        fps: 24,
        width: 960,
        height: 540,
        alt: 'Pins and needles: Toni pins the hem; Mira wobbles.',
        source: 'docs/s/scene-1.mp4',
      },
    ])
  })

  it('rejects a selected id with no metadata, or metadata for another id', () => {
    const { errors } = planMedia(selection(), read({ 'docs/r/r-karl.json': { ...metadata['docs/r/r-karl.json'], id: 'r-other' } }), cast)
    expect(errors).toEqual([
      'r-karl: docs/r/r-karl.json describes "r-other"',
      'scene-1: no metadata (docs/s/scene-1.json)',
    ])
  })

  it('rejects a character id not in the cast', () => {
    const { errors } = planMedia(selection(), read(), cast.filter((c) => c.characterId !== 'mira' && c.characterId !== 'karl'))
    expect(errors).toEqual([
      'r-karl: characterId "karl" is not in the cast (docs/characters)',
      'scene-1: characterId "mira" is not in the cast (docs/characters)',
    ])
  })

  it('rejects a selection that disagrees with the metadata, a duplicate and a fallback that isn’t selected', () => {
    const s = selection()
    s.reactions[0].intent = 'approval'
    s.scenes.push({ ...s.scenes[0] })
    s.fallbackScene = 'scene-9'
    const { errors } = planMedia(s, read(), cast)
    expect(errors).toEqual([
      'r-karl: runtime-selection.json says karl/approval, metadata says karl/teaching',
      'scene-1: selected more than once',
      'fallbackScene "scene-9" is not a selected scene',
    ])
  })
})

describe('checkManifest', () => {
  const { items } = planMedia(selection(), read(), cast)
  const manifest = (): MediaManifest => ({
    fallbackScene: 'scene-1',
    entries: items.map(({ source: _, ...item }) => ({ ...item, src: `media/${item.id}.1234abcd.webp`, poster: `media/${item.id}-poster.1234abcd.webp` })) as MediaManifest['entries'],
  })

  it('passes when the manifest matches the selection and its files exist', () => {
    expect(checkManifest(manifest(), selection(), items, () => true)).toEqual([])
  })

  it('reports missing files, and entries missing, changed or no longer selected', () => {
    const m = manifest()
    m.entries[0].alt = 'old'
    m.entries.pop()
    m.entries.push({ ...m.entries[0], id: 'r-gone' })
    const errors = checkManifest(m, selection(), items, (p) => !p.includes('poster'))
    expect(errors).toEqual([
      'media manifest: r-karl is out of date; run `npm run media` and commit the output',
      'media manifest: r-karl: public/media/r-karl-poster.1234abcd.webp is missing; run `npm run media` and commit the output',
      'media manifest: scene-1 is missing; run `npm run media` and commit the output',
      'media manifest: r-gone is no longer selected; run `npm run media` and commit the output',
    ])
  })
})

describe('the build check', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url))
  const tmp = mkdtempSync(join(tmpdir(), 'probe-media-check-'))
  afterAll(() => rmSync(tmp, { recursive: true, force: true }))

  const run = (dir: string) => {
    const errors: string[] = []
    const plugin = mediaValidation(dir)
    ;(plugin.buildStart as (this: unknown) => void).call({ error: (m: string) => errors.push(m) })
    return errors
  }

  it('passes on the committed selection, metadata, cast, manifest and web copies', () => {
    const { selection: s, items } = planFromRepo(root)
    expect(checkManifest(readMediaManifest(root), s, items, (p) => existsSync(join(root, 'public', p)))).toEqual([])
    expect(run(root)).toEqual([])
  })

  it('fails on a selected id with no metadata or a character not in the cast', () => {
    mkdirSync(join(tmp, 'docs/animations'), { recursive: true })
    mkdirSync(join(tmp, 'docs/characters'), { recursive: true })
    mkdirSync(join(tmp, 'docs/r'), { recursive: true })
    writeFileSync(join(tmp, 'docs/animations/runtime-selection.json'), JSON.stringify(selection()))
    writeFileSync(join(tmp, 'docs/r/r-karl.json'), JSON.stringify(metadata['docs/r/r-karl.json']))
    const [error] = run(tmp)
    expect(error).toContain('r-karl: characterId "karl" is not in the cast')
    expect(error).toContain('scene-1: no metadata (docs/s/scene-1.json)')
  })
})
