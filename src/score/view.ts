/** Showing an engraved excerpt: its SVG inlined, and elements laid over it by the map's boxes. */
import type { Box } from './map'

/**
 * The excerpt's SVG, ready to inline: labelled `Score: <title>` and drawn in `currentColor`, so
 * it follows dark mode (`.place-drill-score` in style.css). Throws if `svg` holds no SVG.
 */
export function scoreImage(doc: Document, svg: string, title: string): SVGSVGElement {
  const holder = doc.createElement('template')
  holder.innerHTML = svg
  const image = holder.content.querySelector('svg')
  if (!image) throw new Error(`Score “${title}” has no SVG`)
  image.setAttribute('role', 'img')
  image.setAttribute('aria-label', `Score: ${title}`)
  image.removeAttribute('overflow')
  return image
}

const percent = (n: number, of: number) => `${(n / of) * 100}%`

/** Lays an absolutely positioned element over a map box, at any size the score is shown. */
export function placeOver(element: HTMLElement, [x, y, w, h]: Box, [vx, vy, vw, vh]: Box): void {
  Object.assign(element.style, {
    left: percent(x - vx, vw),
    top: percent(y - vy, vh),
    width: percent(w, vw),
    height: percent(h, vh),
  })
}

/** Where a click landed, in viewBox units, or undefined when the image has no size (not laid out). */
export function scorePoint(image: Element, viewBox: Box, event: { clientX: number; clientY: number }): [number, number] | undefined {
  const rect = image.getBoundingClientRect()
  if (!rect.width || !rect.height) return undefined
  const [vx, vy, vw, vh] = viewBox
  return [vx + ((event.clientX - rect.left) / rect.width) * vw, vy + ((event.clientY - rect.top) / rect.height) * vh]
}
