import type { GameId } from "@charbarg/protocol";

/** The order in which the site lists its games. */
export const GAME_ORDER: readonly GameId[] = [
  "hokm",
  "shelem",
  "spades",
  "poker",
  "charbarg",
  "twenty-one",
];

/** The games this server hosts, in the order of the site. */
export function orderGames(hosted: readonly GameId[]): GameId[] {
  return GAME_ORDER.filter((game) => hosted.includes(game));
}
