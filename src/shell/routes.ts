/**
 * Screens of the app shell. The three tabs appear in the bottom navigation (the Syllabus
 * screen is labelled Course); Settings and Videos are reached from the header's menu, Progress
 * and Speed (the drills and minigames) from Course, and Reviews, Speed and Videos open as steps
 * of Today's session.
 *
 * Routes live in the URL hash (`#/syllabus`), so every deep link loads the same
 * precached index.html: this works offline and on GitHub Pages, which has no
 * server-side fallback for unknown paths. Today is the start screen and has no hash.
 */
export const TABS = ['today', 'syllabus', 'phrasebook'] as const
export type TabId = (typeof TABS)[number]
export type ScreenId = TabId | 'progress' | 'settings' | 'speed' | 'reviews' | 'videos'

export const START: ScreenId = 'today'
const SCREENS: readonly ScreenId[] = [...TABS, 'progress', 'settings', 'speed', 'reviews', 'videos']

export const isTab = (screen: ScreenId): screen is TabId => (TABS as readonly string[]).includes(screen)

/**
 * The screen a location hash points to, or null if it names no screen.
 * Only the first path segment is read, so later issues can add nested routes
 * such as `#/syllabus/<lesson id>`.
 */
export function parseHash(hash: string): ScreenId | null {
  const path = hash.replace(/^#\/?/, '')
  if (path === '') return START
  let first: string
  try {
    first = decodeURIComponent(path.split(/[/?]/)[0])
  } catch {
    // A malformed escape (a mistyped or truncated link) names no screen.
    return null
  }
  return (SCREENS as readonly string[]).includes(first) ? (first as ScreenId) : null
}

/**
 * The segments after the screen in a hash, decoded: `#/syllabus/ankommen` gives
 * `['ankommen']`, `#/syllabus` gives `[]`. Malformed escapes give `[]`.
 */
export function nestedPath(hash: string): string[] {
  const segments = hash.replace(/^#\/?/, '').split('?')[0].split('/').slice(1).filter((s) => s !== '')
  try {
    return segments.map((s) => decodeURIComponent(s))
  } catch {
    return []
  }
}

/** The hash for a screen: empty for the start screen. */
export const hashFor = (screen: ScreenId): string => (screen === START ? '' : `#/${screen}`)

/**
 * Routes that have moved, by their old hash: the video feed was a Speed minigame until it became
 * Today's Video card and the Liked videos screen (#161).
 */
const MOVED: Readonly<Record<string, string>> = { '#/speed/video-feed': '#/videos' }

/** The hash a moved route now lives at, or null if `hash` hasn't moved. Any query is dropped. */
export function movedHash(hash: string): string | null {
  return MOVED[hash.split('?')[0].replace(/\/+$/, '')] ?? null
}
