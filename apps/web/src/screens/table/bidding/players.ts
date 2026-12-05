import type { GameMessage } from "@charbarg/protocol";

/** Who plays a game: one entry per game seat, from the `game` message. */
export type GamePlayers = GameMessage["players"];

/**
 * The name of the person who started the game in a game seat. They keep
 * the seat on the score sheet, in the bidding and in a result, also
 * after they left and a bot plays on.
 * `null` for a bot that held the seat from the start, and when the
 * players are not known.
 */
export function startedBy(
  players: GamePlayers | null,
  seat: number,
): string | null {
  return players?.[seat]?.user?.name ?? null;
}
