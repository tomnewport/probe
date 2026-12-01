import { z } from 'zod'

/**
 * The bar/beat map written next to each engraved score excerpt (`map.json`).
 *
 * Every box is `[x, y, width, height]` in the units of the excerpt SVG's `viewBox`,
 * so the app can scale the SVG to any width and hit-test taps against the map
 * without laying the score out on the device.
 */
export const Box = z.tuple([z.number(), z.number(), z.number().nonnegative(), z.number().nonnegative()])

export const Beat = z.strictObject({
  /** Beat number within the bar, counted as the conductor would (an Auftakt of one beat in 4/4 is beat 4). */
  beat: z.int().positive(),
  box: Box,
})

export const Bar = z.strictObject({
  /** The MEI measure's `xml:id`, also its element id in the SVG. */
  id: z.string().min(1),
  /** The bar number as printed/encoded (`0` for an Auftakt bar). */
  n: z.string().min(1),
  /** The bar's area: the staff from barline to barline, extended to cover everything printed in the bar (lyrics, markings). */
  box: Box,
  /** The bar's beats, left to right, tiling the bar's box. */
  beats: z.array(Beat).min(1),
})

export const RehearsalMark = z.strictObject({
  id: z.string().min(1),
  /** The mark as printed, e.g. `A` or `12`. */
  label: z.string().min(1),
  /** `n` of the bar the mark is attached to. */
  bar: z.string().min(1),
  box: Box,
})

export const MarkingType = z.enum(['tempo', 'dir', 'dynam', 'fermata', 'hairpin', 'breath'])

export const Marking = z.strictObject({
  id: z.string().min(1),
  /** The MEI element the marking was encoded as. */
  type: MarkingType,
  /** The marking's text as printed; absent for symbols such as a fermata. */
  text: z.string().min(1).optional(),
  /** `n` of the bar the marking starts in. */
  bar: z.string().min(1),
  box: Box,
})

export const ScoreMap = z.strictObject({
  /** `[minX, minY, width, height]` of the SVG's viewBox. */
  viewBox: Box,
  bars: z.array(Bar).min(1),
  rehearsalMarks: z.array(RehearsalMark),
  markings: z.array(Marking),
})

export type Box = z.infer<typeof Box>
export type Beat = z.infer<typeof Beat>
export type Bar = z.infer<typeof Bar>
export type RehearsalMark = z.infer<typeof RehearsalMark>
export type MarkingType = z.infer<typeof MarkingType>
export type Marking = z.infer<typeof Marking>
export type ScoreMap = z.infer<typeof ScoreMap>
