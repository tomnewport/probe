/** The props' pictures: line drawings on a 48×48 grid, drawn in `currentColor`. */
const PATHS = {
  // Requisite
  degen: '<path d="M40 6 17 29M12 24c6 0 12 6 12 12M16 32l-8 8"/><circle cx="7" cy="41" r="2"/>',
  brief: '<rect x="6" y="12" width="36" height="25" rx="2"/><path d="m7 14 17 13 17-13"/>',
  faecher: '<path d="M24 41 5 21a27 27 0 0 1 38 0L24 41M24 41 13 16M24 41V13M24 41l11-25M10 27a20 20 0 0 1 28 0"/>',
  tablett: '<ellipse cx="24" cy="31" rx="19" ry="7"/><path d="M5 31v2c0 4 9 7 19 7s19-3 19-7v-2M16 11h10v13c0 2-10 2-10 0zM26 14h3a3 3 0 0 1 0 6h-3"/>',
  kerze: '<path d="M19 20h10v18H19zM24 20v-4M24 16c-6-4 0-7 0-12 0 5 6 8 0 12M12 38h24c0 3-3 5-6 5H18c-3 0-6-2-6-5"/>',
  schluessel: '<circle cx="14" cy="16" r="8"/><circle cx="14" cy="16" r="2.5"/><path d="m20 22 20 20M33 35l5-5M28 30l4-4"/>',
  flasche: '<path d="M20 5h8v11c0 4 6 5 6 11v14a2 2 0 0 1-2 2H16a2 2 0 0 1-2-2V27c0-6 6-7 6-11zM20 10h8M14 28h20v9H14"/>',
  buch: '<path d="M24 13C19 9 12 9 5 10v27c7-1 14-1 19 3 5-4 12-4 19-3V10c-7-1-14-1-19 3v27M10 17c3 0 6 0 9 2M10 24c3 0 6 0 9 2M38 17c-3 0-6 0-9 2M38 24c-3 0-6 0-9 2"/>',
  // Kostüm
  korsett: '<path d="M12 9c4 5 8 5 12 1 4 4 8 4 12-1 1 8-4 11-4 17 0 5 4 7 5 12l-13 5-13-5c1-5 5-7 5-12 0-6-5-9-4-17M21 17l6 4M27 17l-6 4M21 25l6 4M27 25l-6 4M21 33l6 4M27 33l-6 4"/>',
  reissverschluss: '<path d="M10 5c0 10 6 14 13 19M38 5c0 10-6 14-13 19M12 10h5M14 15h5M18 20h4M36 10h-5M34 15h-5M30 20h-4M24 28v15M21 34h6M21 38h6M21 42h6"/><rect x="21" y="22" width="6" height="7" rx="1"/>',
  hut: '<path d="M14 32V13c0-4 20-4 20 0v19M14 26c5 3 15 3 20 0"/><path d="M14 31c-6 0-10 1-10 3 0 4 9 6 20 6s20-2 20-6c0-2-4-3-10-3-4 3-16 3-20 0"/>',
  kleid: '<path d="M17 5v6c0 3-3 4-3 6l5 7L9 42c9 3 21 3 30 0L29 24l5-7c0-2-3-3-3-6V5M17 11c4 4 10 4 14 0M19 24h10"/>',
  mantel: '<path d="m18 5-8 5-5 21 6 2 3-11v21h20V22l3 11 6-2-5-21-8-5-6 8zM24 13v30M28 21v.1M28 28v.1M17 31h4M31 34h-3"/>',
  handschuh: '<path d="M16 42V31l-8-9c-2-3 2-6 4-3l5 5V10c0-4 5-4 5 0v10V7c0-4 5-4 5 0v13V9c0-4 5-4 5 0v12-7c0-4 5-4 5 0v16l-3 6v6zM16 37h18"/>',
  hose: '<path d="M13 5h22l4 38h-10l-5-24-5 24H9zM12 11h24M24 11v8"/>',
  krone: '<path d="M8 36 5 14l10 9 9-14 9 14 10-9-3 22zM8 41h32"/><circle cx="24" cy="29" r="2"/><circle cx="24" cy="7" r="2"/><circle cx="5" cy="12" r="2"/><circle cx="43" cy="12" r="2"/>',
  // Maske
  peruecke: '<path d="M24 6C12 6 9 14 10 20c-5 3-5 8-1 10-3 4-1 9 4 9 5 1 7-3 5-7 3-3 1-6-1-7 0-5 2-8 7-8s7 3 7 8c-2 1-4 4-1 7-2 4 0 8 5 7 5 0 7-5 4-9 4-2 4-7-1-10 1-6-2-14-14-14M17 12c4 2 10 2 14 0"/>',
  bart: '<path d="M24 15c-4-5-9-3-11 0-2 2-5 2-8 0 1 9 5 9 6 12 2 10 8 16 13 17 5-1 11-7 13-17 1-3 5-3 6-12-3 2-6 2-8 0-2-3-7-5-11 0M18 24c4-3 8-3 12 0-2 4-10 4-12 0M18 33v3M24 34v4M30 33v3"/>',
  mastix: '<path d="M17 20h14v-5H17zM17 20c-5 2-6 5-6 9v12a2 2 0 0 0 2 2h22a2 2 0 0 0 2-2V29c0-4-1-7-6-9M20 15V5h8v10M11 29h26M24 32c-5 6 5 6 0 0"/>',
  puder: '<ellipse cx="22" cy="33" rx="16" ry="6"/><path d="M6 33v4c0 3 7 6 16 6s16-3 16-6v-4M15 31c0-9 14-9 14 0M22 24v-6M34 10v.1M39 15v.1M33 18v.1M41 23v.1M37 5v.1"/>',
  wimpern: '<path d="M5 20c9 12 29 12 38 0M9 24l-4 6M16 28l-3 7M24 29v8M32 28l3 7M39 24l4 6"/>',
  lippenstift: '<path d="M18 24V12l12-7v19M15 24h18v8H15zM13 32h22v11H13z"/>',
  spiegel: '<ellipse cx="24" cy="18" rx="13" ry="14"/><ellipse cx="24" cy="18" rx="9" ry="10"/><path d="M22 32v10a2 2 0 0 0 4 0V32M20 17l5-5M22 22l6-6"/>',
  haarnetz: '<path d="M7 31C7 0 41 0 41 31c-9 6-25 6-34 0M12 14l22 21M20 8l19 17M8 23l13 12M36 14 14 35M28 8 9 25M40 23 27 35"/>',
  // Ring
  schwert: '<path d="M22 32V9l2-5 2 5v23M15 32h18M24 32v8M24 9v17"/><circle cx="24" cy="42" r="2"/>',
  speer: '<path d="M6 42 32 16M30 10l12-4-4 12-6 2-4-4zM25 19l4 4M22 22l4 4"/>',
  helm: '<path d="M12 40V24c0-16 24-16 24 0v16h-8V28h3v-3H17v3h3v12zM24 12v13M13 17C6 16 4 10 5 4c4 2 9 4 11 8M35 17c7-1 9-7 8-13-4 2-9 4-11 8"/>',
  amboss: '<path d="M15 13h27v5c-7 0-11 4-11 10l5 6v5H14v-5l5-6v-3C11 25 6 20 5 15h10z"/>',
  horn: '<path d="M6 9c2 20 14 31 31 29M14 6c1 9 8 16 19 15M6 9c2-3 5-4 8-3M37 38c5-2 0-19-4-17-4 3 0 18 4 17M12 23l8-6M18 31l6-11"/>',
  ring: '<circle cx="24" cy="29" r="14"/><circle cx="24" cy="29" r="10"/><path d="M24 15l-6-6 3-4h6l3 4zM18 9h12"/>',
  trank: '<path d="M10 7h28c0 14-5 20-14 20S10 21 10 7M24 27v11M14 42c0-5 20-5 20 0zM11 14c5-3 8 3 13 0s8 3 13 0"/>',
} as const

export type PropKey = keyof typeof PATHS

export const ICONS = Object.fromEntries(
  Object.entries(PATHS).map(([key, path]) => [
    key,
    `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">${path}</svg>`,
  ]),
) as Record<PropKey, string>
