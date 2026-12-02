import { describe, expect, it } from 'vitest'
import { avatarImagePath, characterImages, poseImagePath } from './characters'

describe('character image paths', () => {
  it('serves poses and avatars from stable paths under characters/', () => {
    expect(poseImagePath('maestra-vera', 'reward')).toBe('characters/maestra-vera-reward.webp')
    expect(avatarImagePath('karl')).toBe('characters/karl-avatar.webp')
  })

  it('lists each pose and the avatar with alt text built from the name and pose', () => {
    expect(characterImages({ characterId: 'karl', name: 'Karl', poses: ['neutral', 'reward'] })).toEqual({
      avatar: { src: 'characters/karl-avatar.webp', alt: 'Karl' },
      poses: {
        neutral: { src: 'characters/karl-neutral.webp', alt: 'Karl, neutral pose' },
        reward: { src: 'characters/karl-reward.webp', alt: 'Karl, reward pose' },
      },
    })
  })

  it('adds a content hash to each src, so a regenerated image gets a new URL', () => {
    const versions: Record<string, string> = { 'characters/karl-avatar.webp': '0123abcd', 'characters/karl-neutral.webp': 'ffee0011' }
    expect(characterImages({ characterId: 'karl', name: 'Karl', poses: ['neutral', 'reward'] }, (p) => versions[p])).toEqual({
      avatar: { src: 'characters/karl-avatar.webp?v=0123abcd', alt: 'Karl' },
      poses: {
        neutral: { src: 'characters/karl-neutral.webp?v=ffee0011', alt: 'Karl, neutral pose' },
        reward: { src: 'characters/karl-reward.webp', alt: 'Karl, reward pose' },
      },
    })
  })
})
