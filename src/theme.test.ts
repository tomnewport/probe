import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The palette lives only in src/style.css; these tests read it from there.
const css = readFileSync(new URL('./style.css', import.meta.url), 'utf8')
const viteConfig = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8')

const LIGHT_BLOCK = /^:root \{([^}]*)\}/m
const DARK_BLOCK = /@media \(prefers-color-scheme: dark\) \{\s*:root \{([^}]*)\}\s*\}/

function declarations(block: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [, name, value] of block.matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[name] = value.trim()
  return out
}

const light = declarations(css.match(LIGHT_BLOCK)![1])
const dark = { ...light, ...declarations(css.match(DARK_BLOCK)![1]) }

function resolve(tokens: Record<string, string>, name: string): string {
  const value = tokens[name]
  if (value === undefined) throw new Error(`${name} is not defined`)
  const ref = value.match(/^var\((--[\w-]+)\)$/)
  return ref ? resolve(tokens, ref[1]) : value
}

function luminance(hex: string): number {
  const m = hex.match(/^#([0-9a-f]{6})$/i)
  if (!m) throw new Error(`Not a 6-digit hex colour: ${hex}`)
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(m[1].slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const TEXT = 4.5
const UI = 3

/** Every foreground/background pair the stylesheet uses, with the ratio it needs. */
const PAIRS: [fg: string, bg: string, min: number, use: string][] = [
  ['--ink', '--paper', TEXT, 'body text'],
  ['--ink', '--card', TEXT, 'text in cards and options'],
  ['--ink', '--green-tint-2', TEXT, 'revealed answer option'],
  ['--muted', '--paper', TEXT, 'secondary text'],
  ['--muted', '--card', TEXT, 'secondary text in cards, inactive tabs'],
  ['--muted', '--soft', TEXT, 'map area labels'],
  ['--ink', '--soft', TEXT, "conversation: the other speaker's line"],
  ['--ink', '--blue-tint-2', TEXT, 'conversation: your reply'],
  ['--wine', '--paper', TEXT, 'headings, links'],
  ['--wine', '--card', TEXT, 'headings in cards, secondary buttons, active tab'],
  ['--wine', '--soft', TEXT, 'Learn tag, phrase pills, chosen self-grade (speaking and conversation)'],
  ['--on-wine', '--wine', TEXT, 'primary button'],
  ['--on-wine', '--wine2', TEXT, 'primary button, hovered'],
  ['--blue', '--blue-tint', TEXT, 'Speed tag, Weg zur Bühne timer'],
  ['--blue', '--paper', TEXT, 'drill timers'],
  ['--green', '--paper', TEXT, 'correct feedback, course percentage'],
  ['--green', '--card', TEXT, 'done status, checkpoint score'],
  ['--green', '--green-tint', TEXT, 'done tag'],
  ['--green', '--green-tint-2', TEXT, 'text on the correct-answer fill'],
  ['--red', '--paper', TEXT, 'wrong feedback'],
  ['--red', '--card', TEXT, 'wrong option, wrong Dispo-Uhr tile (drawn at full opacity, see the test below)'],
  ['--gold-text', '--paper', TEXT, '"almost" feedback'],
  ['--gold-text', '--card', UI, '"almost" input border'],
  ['--wine', '--card', UI, 'secondary button and input borders'],
  ['--wine', '--paper', UI, 'primary button edge'],
  ['--focus', '--paper', UI, 'focus ring'],
  ['--focus', '--card', UI, 'focus ring in cards and on the score'],
  ['--green', '--card', UI, 'correct border, highlighted bar, correct Dispo-Uhr slip'],
  ['--red', '--card', UI, 'wrong border and tapped bar'],
  ['--blue', '--card', UI, 'learner marker on the map'],
  ['--wine', '--soft', UI, 'door marks on the map'],
]

describe('theme', () => {
  it('defines the brochure palette and tints once on :root', () => {
    for (const name of [
      '--ink', '--muted', '--line', '--paper', '--soft', '--wine', '--wine2', '--gold', '--green', '--red', '--blue',
      '--green-tint', '--green-tint-2', '--blue-tint', '--blue-tint-2', '--timer-track', '--dot-off', '--card',
    ]) {
      expect(light[name], name).toMatch(/^#[0-9a-f]{6}$/)
    }
    expect(css.match(/^:root \{/gm)).toHaveLength(1)
    // Unchanged from the brochure except where AA needed it (--green, see the comment there).
    expect(light).toMatchObject({
      '--ink': '#1f1a1c', '--muted': '#6b6266', '--line': '#e4dcd6', '--paper': '#fbf8f4', '--soft': '#f3ebe3',
      '--wine': '#6e1f2e', '--wine2': '#8c2b3d', '--gold': '#c49a3c', '--red': '#b23b3b', '--blue': '#2c5d8f',
    })
  })

  it('writes no colour literals outside the palette', () => {
    const rest = css.replace(LIGHT_BLOCK, '').replace(DARK_BLOCK, '').replace(/\/\*[\s\S]*?\*\//g, '')
    expect(rest.match(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(|\bCanvas(?:Text)?\b|(?<![\w-])(?:white|black)(?![\w-])/gi)).toBeNull()
  })

  it('uses only tokens it defines', () => {
    const used = new Set([...css.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]))
    for (const name of used) expect(light, name).toHaveProperty(name)
  })

  it('redefines every colour for dark mode instead of inverting to greyscale', () => {
    const darkOwn = declarations(css.match(DARK_BLOCK)![1])
    for (const [name, value] of Object.entries(light)) {
      if (/^#/.test(value) && name !== '--focus') expect(darkOwn, name).toHaveProperty(name)
    }
    // The wine stays a wine (red clearly above green and blue), not a grey.
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(dark['--wine'].slice(i, i + 2), 16))
    expect(r - Math.max(g, b)).toBeGreaterThan(40)
  })

  for (const [mode, tokens] of [['light', light], ['dark', dark]] as const) {
    describe(`${mode} mode meets WCAG AA`, () => {
      for (const [fg, bg, min, use] of PAIRS) {
        it(`${fg} on ${bg} (${use}) is at least ${min}:1`, () => {
          expect(contrast(resolve(tokens, fg), resolve(tokens, bg))).toBeGreaterThanOrEqual(min)
        })
      }
    })
  }

  it('draws coloured answer options at full opacity, not dimmed like other disabled options', () => {
    // A unit test cannot see opacity, so the contrast pairs above only hold if these rules undo the 0.6 dimming.
    expect(css).toMatch(/button\[aria-disabled="true"\] \{ opacity: 0\.6;/)
    for (const selector of [
      '.multiple-choice-option[data-answer="true"]',
      '.multiple-choice-option[data-chosen="true"]:not([data-answer="true"])',
      ".dispo-tile[data-wrong='true']",
    ]) {
      const rule = css.split('\n').find((line) => line.startsWith(`${selector} {`))
      expect(rule, selector).toMatch(/opacity: 1;/)
    }
  })

  it('sets headings in the system serif and body text in a system sans, with no web fonts', () => {
    expect(light['--font-serif']).toMatch(/^Charter, 'Bitstream Charter', .*serif$/)
    expect(light['--font-sans']).toBe('system-ui, sans-serif')
    expect(css).toMatch(/h1, h2, h3 \{ font-family: var\(--font-serif\); color: var\(--wine\); \}/)
    expect(css).not.toMatch(/@font-face|@import|url\(/)
  })

  it('matches the PWA manifest to the palette (wine and paper)', () => {
    expect(viteConfig).toContain(`theme_color: '${light['--wine']}'`)
    expect(viteConfig).toContain(`background_color: '${light['--paper']}'`)
  })
})
