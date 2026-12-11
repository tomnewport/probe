/**
 * Keeps `--keyboard-inset` on the root element at the height the on-screen keyboard covers at
 * the bottom of the layout viewport, so a bar fixed to the bottom (the ä ö ü ß keys) sits just
 * above the keyboard. Browsers that resize the layout for the keyboard (Android Chrome with
 * `interactive-widget=resizes-content`) give 0; others (iOS Safari) give the keyboard's height.
 */
export function trackKeyboardInset(win: Window = window): void {
  const viewport = win.visualViewport
  if (!viewport) return
  const root = win.document.documentElement
  const update = () => {
    const inset = Math.max(0, win.innerHeight - viewport.height - viewport.offsetTop)
    root.style.setProperty('--keyboard-inset', `${Math.round(inset)}px`)
  }
  viewport.addEventListener('resize', update)
  viewport.addEventListener('scroll', update)
  update()
}
