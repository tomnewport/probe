import { derDieDas } from './der-die-das/game'
import { dispoUhr } from './dispo-uhr/game'
import { markierungsMemory } from './markierungs-memory/game'
import type { Minigame } from './minigame'
import { requisitenJagd } from './requisiten-jagd/game'
import { scoreFall } from './score-fall/game'
import { souffleur } from './souffleur/game'
import { taktSchlange } from './takt-schlange/game'
import { wegZurBuehne } from './weg-zur-buehne/game'

export { pickRandomGame, seededRandom } from './random'

/**
 * Every minigame, in the order the Speed screen lists them. Games register by being
 * added here. (The video feed is not a game: it is Today's Video card and `#/videos`, #161.)
 */
export const MINIGAMES: readonly Minigame[] = [
  wegZurBuehne, dispoUhr, derDieDas, souffleur, taktSchlange, scoreFall, markierungsMemory, requisitenJagd,
]
