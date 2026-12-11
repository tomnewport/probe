/**
 * The end-of-lesson celebration: a small burst of confetti from the top of `container`
 * (the checkpoint, or the reviews summary), which then falls and fades. It is decoration only
 * (`aria-hidden`), never blocks a tap, removes itself, and is not shown under
 * prefers-reduced-motion (CSS).
 */
export const CONFETTI_PIECES = 18
const LIFETIME_MS = 1800

export function celebrate(container: HTMLElement, random: () => number = Math.random): HTMLElement {
  const doc = container.ownerDocument
  const burst = doc.createElement('div')
  burst.className = 'celebration'
  burst.setAttribute('aria-hidden', 'true')
  for (let i = 0; i < CONFETTI_PIECES; i++) {
    const piece = doc.createElement('span')
    // Spread the pieces round a fan above the heading, with some jitter.
    const angle = Math.PI * (0.1 + 0.8 * ((i + random()) / CONFETTI_PIECES))
    const distance = 70 + random() * 90
    piece.style.setProperty('--confetti-x', `${Math.round(Math.cos(angle) * distance * 1.6)}px`)
    piece.style.setProperty('--confetti-y', `${Math.round(-Math.sin(angle) * distance)}px`)
    piece.style.setProperty('--confetti-r', `${Math.round((random() - 0.5) * 720)}deg`)
    burst.append(piece)
  }
  container.prepend(burst)
  setTimeout(() => burst.remove(), LIFETIME_MS)
  return burst
}
