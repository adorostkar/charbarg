import type { Seat } from "../core/game.ts";

/**
 * Two fixed teams at a table of four. Partners sit across from each other:
 * seats 0 and 2 are team 0, seats 1 and 3 are team 1.
 */
export type Team = 0 | 1;

export function teamOf(seat: Seat): Team {
  return seat % 2 === 0 ? 0 : 1;
}

export function otherTeam(team: Team): Team {
  return team === 0 ? 1 : 0;
}

export function partnerOf(seat: Seat): Seat {
  return (seat + 2) % 4;
}
