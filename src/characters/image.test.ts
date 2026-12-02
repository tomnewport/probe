// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { characterImageUrl, characterImg } from './image'

const image = { src: 'characters/karl-reward.webp', alt: 'Karl, reward pose' }

describe('characterImg', () => {
  it('resolves the image against the app base and carries its alt text', () => {
    expect(characterImageUrl('/probe', image.src)).toBe('/probe/characters/karl-reward.webp')
    const img = characterImg(image, '/probe/')
    expect(img.getAttribute('src')).toBe('/probe/characters/karl-reward.webp')
    expect(img.alt).toBe('Karl, reward pose')
    expect(img.getAttribute('loading')).toBe('lazy')
    expect(img.getAttribute('decoding')).toBe('async')
  })

  it("is returned at once, and a missing or uncached image removes itself while the text stays", () => {
    const root = document.createElement('div')
    const text = document.createElement('p')
    text.textContent = 'Guten Morgen!'
    const img = characterImg(image, '/')
    root.append(img, text)
    img.dispatchEvent(new Event('error'))
    expect(root.querySelector('img')).toBeNull()
    expect(root.textContent).toBe('Guten Morgen!')
  })
})
