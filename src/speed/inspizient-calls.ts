/**
 * The calls of the Inspizient call drill (#37): who each of Ines's tannoy calls is for, and
 * the roles a learner can be given for a round. The calls are spoken lines in the content
 * bundle (`lines`), so the TTS workflow voices them as Ines; which groups a call is for lives
 * here, because the schema has no field for it.
 */
import type { SpokenLine } from '../content/schema'

/** Who a call can be for. */
export type CallGroup = 'neumann' | 'solisten' | 'damenchor' | 'herrenchor' | 'chor' | 'alle'

/** One tannoy call: a spoken line and the groups it calls. An empty list calls nobody the learner can be. */
export interface InspizientCall {
  lineId: string
  groups: readonly CallGroup[]
}

/** Who the learner is for a round, and so which calls are theirs. */
export interface CallerRole {
  id: string
  /** Who they are, in English, e.g. "You are Frau Neumann, a soloist." */
  you: string
  /** The German they listen for, in the order shown. */
  listenFor: readonly string[]
  groups: readonly CallGroup[]
}

export const CALLER_ROLES: readonly CallerRole[] = [
  {
    id: 'neumann',
    you: 'You are Frau Neumann, a soloist.',
    listenFor: ['Frau Neumann', 'alle Solistinnen und Solisten', 'alle Mitwirkenden'],
    groups: ['neumann', 'solisten', 'alle'],
  },
  {
    id: 'damenchor',
    you: 'You sing in the ladies’ chorus.',
    listenFor: ['die Damen des Chores', 'der gesamte Chor', 'alle Mitwirkenden'],
    groups: ['damenchor', 'chor', 'alle'],
  },
  {
    id: 'herrenchor',
    you: 'You sing in the men’s chorus.',
    listenFor: ['die Herren des Chores', 'der gesamte Chor', 'alle Mitwirkenden'],
    groups: ['herrenchor', 'chor', 'alle'],
  },
]

const ines = (slug: string, groups: CallGroup[]): InspizientCall => ({ lineId: `inspizient.call.${slug}`, groups })
// Weg zur Bühne's calls are Ines calling Frau Neumann, so they are reused here.
const neumann = (slug: string): InspizientCall => ({ lineId: `weg-zur-buehne.call.${slug}`, groups: ['neumann'] })

export const INSPIZIENT_CALLS: readonly InspizientCall[] = [
  neumann('maske'),
  neumann('probebuehne'),
  neumann('schneiderei'),
  neumann('ballettsaal'),
  neumann('requisite'),
  neumann('buehne'),
  ines('naumann-buehne', []),
  ines('herr-neumann-maske', []),
  ines('solisten-buehne', ['solisten']),
  ines('damenchor-buehne', ['damenchor']),
  ines('damenchor-maske', ['damenchor']),
  ines('herrenchor-buehne', ['herrenchor']),
  ines('herrenchor-maske', ['herrenchor']),
  ines('chor-buehne', ['chor']),
  ines('kinderchor-buehne', []),
  ines('statisterie-buehne', []),
  ines('ballett-buehne', []),
  ines('orchester-graben', []),
  ines('alle-buehne', ['alle']),
]

/** Calls in a round. */
export const CALLS_PER_ROUND = 12
/** How many of a round's calls are for the learner, at most (fewer if the role has fewer). */
export const CALLS_FOR_YOU = 5

/** One call asked in a round. */
export interface CallQuestion {
  lineId: string
  de: string
  en: string
  audioId?: string
  /** Whether the call is for the learner's role, so they should tap. */
  forYou: boolean
}

export const isForRole = (call: InspizientCall, role: CallerRole) => call.groups.some((g) => role.groups.includes(g))

/** The calls whose line is in the bundle, with the line, split into the role's and the others. */
function callsFor(lines: readonly SpokenLine[], role: CallerRole) {
  const byId = new Map(lines.map((l) => [l.id, l]))
  const present = INSPIZIENT_CALLS.flatMap((call) => {
    const line = byId.get(call.lineId)
    return line ? [{ call, line }] : []
  })
  return {
    mine: present.filter(({ call }) => isForRole(call, role)),
    others: present.filter(({ call }) => !isForRole(call, role)),
  }
}

/** The roles the bundle can play: at least one call for them and one that isn't. */
export function playableRoles(lines: readonly SpokenLine[] = []): CallerRole[] {
  return CALLER_ROLES.filter((role) => {
    const { mine, others } = callsFor(lines, role)
    return mine.length > 0 && others.length > 0
  })
}

/** Fisher–Yates shuffle with an injectable random source. */
function shuffle<T>(values: readonly T[], random: () => number): T[] {
  const out = [...values]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * A round's calls for `role`, in the order they are made: up to `CALLS_FOR_YOU` of the role's
 * calls and the rest from the others, up to `CALLS_PER_ROUND` in all, each at most once.
 */
export function buildCallRound(
  lines: readonly SpokenLine[],
  role: CallerRole,
  random: () => number = Math.random,
): CallQuestion[] {
  const { mine, others } = callsFor(lines, role)
  const pickedMine = shuffle(mine, random).slice(0, CALLS_FOR_YOU)
  const pickedOthers = shuffle(others, random).slice(0, CALLS_PER_ROUND - pickedMine.length)
  return shuffle([...pickedMine, ...pickedOthers], random).map(({ call, line }) => ({
    lineId: line.id,
    de: line.de,
    en: line.en,
    audioId: line.audioId,
    forYou: isForRole(call, role),
  }))
}
