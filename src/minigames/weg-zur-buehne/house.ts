/**
 * The theatre house for Weg zur Bühne: a floor plan of corridors and named rooms, and the
 * routes the learner is sent along. Coordinates are in map units (the SVG's viewBox).
 *
 * The plan has the audience (Zuschauerraum) at the bottom, so a singer on stage faces
 * down the map: their left, "von der Bühne aus gesehen", is the map's right.
 *
 * German text here needs a native-speaker check, as all content does (#6).
 */

/** A German phrase with its English translation. */
export interface Phrase {
  de: string
  en: string
}

/** A place in a corridor where the learner can stand: a corner, a junction or a doorway. */
export interface MapPoint {
  id: string
  x: number
  y: number
}

/** A room with a door. The door opens from the corridor point `door`. */
export interface Room extends Phrase {
  id: string
  x: number
  y: number
  w: number
  h: number
  door: string
}

/** A labelled area without a door (the stage and the auditorium). */
export interface Area extends Phrase {
  x: number
  y: number
  w: number
  h: number
}

export interface HouseMap {
  width: number
  height: number
  /** Where every route starts: just inside the stage door, facing into the building. */
  start: string
  points: readonly MapPoint[]
  /** Corridors join two points in a straight line. */
  corridors: readonly (readonly [string, string])[]
  rooms: readonly Room[]
  areas: readonly Area[]
}

/** One errand: the Inspizient calls you somewhere, and the Pförtner tells you the way. */
export interface Route {
  /** Unique among the routes. */
  id: string
  /** Routes are played in level order, lowest first. */
  level: number
  /** The room whose door ends the route. */
  target: string
  /** The Inspizient's call over the backstage speakers. */
  call: Phrase
  /** The Pförtner's directions, in order. */
  directions: readonly Phrase[]
}

/** What each level after the first practises, shown when it starts. */
export const LEVEL_TITLES: Readonly<Record<number, Phrase>> = {
  2: { de: 'von der Bühne aus gesehen', en: 'as seen from the stage' },
}

export const HOUSE: HouseMap = {
  width: 18.2,
  height: 13.6,
  start: 'eingang',
  points: [
    { id: 'eingang', x: 4, y: 2.5 },
    { id: 'gang-1', x: 7, y: 2.5 },
    { id: 'gang-2', x: 10.5, y: 2.5 },
    { id: 'gang-3', x: 14, y: 2.5 },
    { id: 'links-1', x: 4, y: 6 },
    { id: 'links-2', x: 4, y: 10 },
    { id: 'rechts-1', x: 14, y: 6 },
    { id: 'rechts-2', x: 14, y: 10 },
  ],
  corridors: [
    ['eingang', 'gang-1'],
    ['gang-1', 'gang-2'],
    ['gang-2', 'gang-3'],
    ['eingang', 'links-1'],
    ['links-1', 'links-2'],
    ['gang-3', 'rechts-1'],
    ['rechts-1', 'rechts-2'],
  ],
  rooms: [
    { id: 'kantine', de: 'Kantine', en: 'canteen', x: 5.6, y: 0.2, w: 2.8, h: 1.5, door: 'gang-1' },
    { id: 'maske', de: 'Maske', en: 'make-up', x: 9.1, y: 0.2, w: 2.8, h: 1.5, door: 'gang-2' },
    { id: 'probebuehne', de: 'Probebühne', en: 'rehearsal stage', x: 12.4, y: 0.2, w: 3.6, h: 1.5, door: 'gang-3' },
    { id: 'garderoben', de: 'Garderoben', en: 'dressing rooms', x: 0.2, y: 5.2, w: 3, h: 1.6, door: 'links-1' },
    { id: 'requisite', de: 'Requisite', en: 'props department', x: 0.2, y: 9.2, w: 3, h: 1.6, door: 'links-2' },
    { id: 'schneiderei', de: 'Schneiderei', en: 'costume workshop', x: 14.8, y: 5.2, w: 3.2, h: 1.6, door: 'rechts-1' },
    { id: 'ballettsaal', de: 'Ballettsaal', en: 'ballet studio', x: 14.8, y: 9.2, w: 3.2, h: 1.6, door: 'rechts-2' },
    // The stage's two side entrances. Both are just "Auftritt" on the plan: which one is
    // meant depends on whose left and right the directions use.
    { id: 'auftritt-a', de: 'Auftritt', en: 'stage entrance', x: 5.7, y: 9.3, w: 2.2, h: 1.4, door: 'links-2' },
    { id: 'auftritt-b', de: 'Auftritt', en: 'stage entrance', x: 10.1, y: 9.3, w: 2.2, h: 1.4, door: 'rechts-2' },
  ],
  areas: [
    { de: 'Bühne', en: 'stage', x: 5.5, y: 4, w: 7, h: 7 },
    { de: 'Zuschauerraum', en: 'auditorium', x: 5.5, y: 11.4, w: 7, h: 2 },
  ],
}

const toStage: Phrase = { de: 'Frau Neumann, bitte zur Bühne!', en: 'Ms Neumann to the stage, please!' }
const leftToTheEnd: Phrase = {
  de: 'Gehen Sie hier links den Gang entlang bis zum Ende.',
  en: 'Go left along the corridor here, all the way to the end.',
}
const thenRight: Phrase = { de: 'Dann biegen Sie rechts ab.', en: 'Then turn right.' }
const straightOn: Phrase = { de: 'Gehen Sie hier geradeaus.', en: 'Go straight on here.' }

/**
 * Every route starts at the stage door, where you come in facing down the map: the
 * corridor to the map's right is on your left, the one down the map is straight on.
 */
export const ROUTES: readonly Route[] = [
  {
    id: 'maske',
    level: 1,
    target: 'maske',
    call: { de: 'Frau Neumann, bitte in die Maske!', en: 'Ms Neumann to make-up, please!' },
    directions: [
      { de: 'Gehen Sie hier links den Gang entlang.', en: 'Go left along the corridor here.' },
      { de: 'Die Maske ist die zweite Tür links.', en: 'Make-up is the second door on the left.' },
    ],
  },
  {
    id: 'probebuehne',
    level: 1,
    target: 'probebuehne',
    call: { de: 'Frau Neumann, bitte zur Probebühne!', en: 'Ms Neumann to the rehearsal stage, please!' },
    directions: [
      leftToTheEnd,
      { de: 'Die Probebühne ist dort auf der linken Seite.', en: 'The rehearsal stage is there on the left.' },
    ],
  },
  {
    id: 'schneiderei',
    level: 1,
    target: 'schneiderei',
    call: {
      de: 'Frau Neumann, bitte zur Anprobe in die Schneiderei!',
      en: 'Ms Neumann to the costume workshop for a fitting, please!',
    },
    directions: [
      leftToTheEnd,
      thenRight,
      { de: 'Die Schneiderei ist die erste Tür links.', en: 'The costume workshop is the first door on the left.' },
    ],
  },
  {
    id: 'ballettsaal',
    level: 1,
    target: 'ballettsaal',
    call: { de: 'Frau Neumann, bitte in den Ballettsaal!', en: 'Ms Neumann to the ballet studio, please!' },
    directions: [
      leftToTheEnd,
      thenRight,
      { de: 'Der Ballettsaal ist die zweite Tür links.', en: 'The ballet studio is the second door on the left.' },
    ],
  },
  {
    id: 'requisite',
    level: 1,
    target: 'requisite',
    call: { de: 'Frau Neumann, bitte in die Requisite!', en: 'Ms Neumann to the props department, please!' },
    directions: [
      straightOn,
      { de: 'Die Requisite ist die zweite Tür rechts.', en: 'The props department is the second door on the right.' },
    ],
  },
  {
    id: 'buehne',
    level: 1,
    target: 'auftritt-a',
    call: toStage,
    directions: [
      straightOn,
      { de: 'Der Auftritt ist die erste Tür links.', en: 'The stage entrance is the first door on the left.' },
    ],
  },
  {
    id: 'auftritt-von-links',
    level: 2,
    target: 'auftritt-b',
    call: toStage,
    directions: [
      {
        de: 'Sie treten von links auf, von der Bühne aus gesehen.',
        en: 'You make your entrance from the left, as seen from the stage.',
      },
      { de: 'Also links, wenn Sie zum Publikum schauen.', en: 'So on your left when you face the audience.' },
    ],
  },
  {
    id: 'auftritt-von-rechts',
    level: 2,
    target: 'auftritt-a',
    call: toStage,
    directions: [
      {
        de: 'Sie treten von rechts auf, von der Bühne aus gesehen.',
        en: 'You make your entrance from the right, as seen from the stage.',
      },
      { de: 'Also rechts, wenn Sie zum Publikum schauen.', en: 'So on your right when you face the audience.' },
    ],
  },
]
