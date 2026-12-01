import type { Character } from './cast'

/**
 * Web-sized character images, generated from the pose PNGs in `docs/characters/` by
 * `npm run characters` into `public/characters/` and committed. They are served at
 * `characters/<characterId>-<pose>.webp` and `characters/<characterId>-avatar.webp` (relative to
 * the app base). The service worker doesn't precache them: it caches each one in
 * `IMAGE_CACHE` the first time it is shown.
 */
export const CHARACTER_IMAGE_DIR = 'characters'

/** Cache Storage name for character images (cache first, filled on demand). */
export const IMAGE_CACHE = 'probe-images'

/** Display height of a pose image, in pixels. */
export const POSE_HEIGHT = 480
/** Width and height of the square head-and-shoulders avatar, in pixels. */
export const AVATAR_SIZE = 128
/** Size budgets, in bytes (1 KB = 1000 bytes). */
export const POSE_BUDGET = 60_000
export const AVATAR_BUDGET = 15_000

export interface CharacterImage {
  /**
   * URL relative to the app base, e.g. `characters/karl-neutral.webp?v=1a2b3c4d`. The `v` query is
   * a hash of the file's content, so a regenerated image gets a new URL and bypasses the
   * cache-first copy of the old one.
   */
  src: string
  /** Alt text built from the name and pose, e.g. "Karl, neutral pose". */
  alt: string
}

export interface CharacterImages {
  avatar: CharacterImage
  /** One image per pose, keyed by pose name (`neutral`, `action`, `reward`). */
  poses: Record<string, CharacterImage>
}

/** A cast member as listed in `content/cast.json`, with their images. */
export interface CastEntry extends Character {
  images: CharacterImages
}

export const poseImagePath = (characterId: string, pose: string) => `${CHARACTER_IMAGE_DIR}/${characterId}-${pose}.webp`
export const avatarImagePath = (characterId: string) => `${CHARACTER_IMAGE_DIR}/${characterId}-avatar.webp`

/**
 * The image paths and alt texts for one character. `version` returns a content hash for an image
 * path (or undefined if the file is missing), which is added to its `src` as `?v=<hash>`.
 */
export function characterImages(
  c: Pick<Character, 'characterId' | 'name' | 'poses'>,
  version: (path: string) => string | undefined = () => undefined,
): CharacterImages {
  const image = (path: string, alt: string): CharacterImage => {
    const v = version(path)
    return { src: v ? `${path}?v=${v}` : path, alt }
  }
  return {
    avatar: image(avatarImagePath(c.characterId), c.name),
    poses: Object.fromEntries(c.poses.map((pose) => [pose, image(poseImagePath(c.characterId, pose), `${c.name}, ${pose} pose`)])),
  }
}
