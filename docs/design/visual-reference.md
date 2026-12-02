# Visual reference

The app's look should follow the mock-ups in the product-plan brochure (30 Nov 2026). This file pulls the brochure's palette, type and component styles into one place, with the phone mock-ups in [`mockups/`](mockups/), so builders don't need the brochure itself.

Treat the mock-ups as the visual target, not a layout spec. Keep the app's existing structure, routes and accessibility behaviour, and match the colours, type, shapes and emphasis where it fits.

## Palette

From the brochure's `:root`:

| Token | Hex | Use in the mock-ups |
|---|---|---|
| `--ink` | `#1f1a1c` | Body text |
| `--muted` | `#6b6266` | Secondary text, captions |
| `--line` | `#e4dcd6` | Card borders, dividers |
| `--paper` | `#fbf8f4` | Page background (warm off-white) |
| `--soft` | `#f3ebe3` | Learn tag, "their" chat bubble, subtle fills |
| `--wine` | `#6e1f2e` | Primary accent: primary buttons, progress bars, headings, active tab, input border |
| `--wine2` | `#8c2b3d` | Lighter wine (hover/pressed) |
| `--gold` | `#c49a3c` | Secondary accent: kickers, timers, model-answer rule, "in progress" dots |
| `--green` | `#2f7d5b` | Correct, selected answer, done, scores |
| `--red` | `#b23b3b` | Wrong (e.g. struck-through letters in a diff) |
| `--blue` | `#2c5d8f` | Speed mode tag; "my" chat bubble tint |

Tints used alongside them: green fill `#e3f1ea` / `#eef7f2`, blue fill `#e5eef7` / `#e9f0f7`, timer track `#f1e4d6`, not-started dot `#cfc6c0`. Cards and phone screens are white `#fff` on the paper background.

**Mode colours.** Learn is wine on `--soft` and Speed is blue on `#e5eef7`, for example the tags on the Today cards.

**Dark mode** isn't in the brochure. Derive it from the same hues: a deep wine or near-black warm background, warm off-white text, and wine/gold/green/red/blue lightened enough to meet WCAG AA. Don't invert it to greyscale.

**Contrast to check.** Some brochure pairs are print-only and may fail AA on screen. `--gold` on white is about 2.6:1, so use it for rules, bars and fills, not for text on light backgrounds (darken it if it must carry text). `--green` on its `#e3f1ea` tag fill is about 4.3:1, just under AA for small text, so darken one of them slightly. `--muted` on `--paper` (5.6:1), wine on `--soft` (9.4:1) and blue on `#e5eef7` (5.8:1) pass. Check every pair you use.

## Type

- Headings (`h1`–`h3`, screen titles such as "Guten Morgen", big scores): a serif. The brochure uses Bitstream Charter. For the app, use a system serif stack such as `Charter, 'Bitstream Charter', 'Iowan Old Style', 'Sitka Text', Cambria, Georgia, serif`, so nothing needs downloading offline.
- Body and UI: a sans. The brochure uses Inter. A system stack (`system-ui, sans-serif`) is acceptable. Only bundle Inter if it's precached for offline.
- Headings in wine, body text in `--ink`. Kickers are small uppercase gold with wide letter-spacing.

## Components

Proportions are from the phone mock-ups, scaled to screen sizes. Keep the app's 48px minimum touch targets.

- **Cards:** white, 1px `--line` border, rounded corners about 10–12px, comfortable padding. Today, Syllabus and Checkpoint sections are cards.
- **Primary button:** solid wine, white bold text, rounded (about 10px), full width in cards.
- **Secondary button:** white with a wine border and wine text.
- **Tags/pills:** small, bold, fully rounded. Learn is wine on `--soft`, Speed is blue on `#e5eef7`, and done/success is green on `#e3f1ea`.
- **Progress bars:** thin, rounded, light grey track (`#eee`) with a wine fill. Gold is used for a secondary bar.
- **Timer bar** (Speed): `#f1e4d6` track with a gold fill.
- **Typed-answer input:** wine border about 2px, rounded, bold text, wine caret.
- **Answer options:** light border (`#e2dad4`), rounded. The selected or correct option gets a green border on a `#eef7f2` fill.
- **Conversation bubbles:** theirs on `--soft`, left; yours on `#e9f0f7`, right. Model answers have a gold left rule.
- **Self-grade buttons:** a row of equal-width rounded chips.
- **Module status dots** (Syllabus): green is done, gold is in progress, `#cfc6c0` is not started.
- **Tab bar:** white with a top hairline. Inactive tabs are grey, and the active tab is wine and bold with a dot.
- **Checkpoint:** big green serif score, a wine bar chart for the speed trend, and confetti in the palette colours.

## Mock-ups

Each file in [`mockups/`](mockups/) shows one phone screen from the brochure with its caption.

| # | Screen | App status (1 Dec 2026) |
|---|---|---|
| 01 | Today | Built |
| 02 | Syllabus | Built |
| 03 | Typed flashcards | Built, not yet reachable (#119) |
| 04 | Grammar pattern lesson | Built, not yet reachable (#119) |
| 05 | Timed listening | Built, not yet reachable (#120) |
| 06 | Conversation tree | Built, not yet reachable (#119) |
| 07 | Speaking | Partly built (#39, #40) |
| 08 | Score references | Planned |
| 09 | Find the place | Built, not yet reachable (#120) |
| 10 | Mark it in | Later (#45) |
| 11 | Tap a marking | Planned (#44) |
| 12 | Which edition? | Later (#46) |
| 13 | Comprehension stories | Planned (#32) |
| 14 | Checkpoint | Built, not yet shown (#119) |
| 15 | Weg zur Bühne | Built |
| 16 | Dispo-Uhr | In progress (#50) |
| 17 | Takt-Schlange | Later (#53) |
| 18 | Requisiten-Jagd | Later (#54) |
