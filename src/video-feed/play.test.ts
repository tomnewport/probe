// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { post } from './fixtures.test-support'
import { posterImage, watchButton } from './play'

describe('posterImage', () => {
  it('is a decorative lazy image at the post size, and removes itself if it fails to load', () => {
    const image = posterImage(document, { ...post, poster: 'p.jpg' }, '/base/')!
    expect(image.getAttribute('src')).toBe('/base/p.jpg')
    expect(image.alt).toBe('')
    expect(image.loading).toBe('lazy')
    expect([image.width, image.height]).toEqual([post.width, post.height])
    const holder = document.createElement('div')
    holder.append(image)
    image.dispatchEvent(new Event('error'))
    expect(holder.querySelector('img')).toBeNull()
  })

  it('is null for a post without a poster', () => {
    expect(posterImage(document, { ...post, poster: undefined }, '/')).toBeNull()
  })

  it('is what the watch button shows', () => {
    const button = watchButton(document, { ...post, poster: 'p.jpg' }, '/', () => {})
    expect(button.querySelector('img')?.getAttribute('src')).toBe('/p.jpg')
  })
})
