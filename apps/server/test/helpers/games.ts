import {
  GameRegistry,
  type HostedGame,
  plainStart,
} from "../../src/tables/registry.ts";
import {
  ROUND_SEATS,
  ROUND_STARTING_CHIPS,
  type RoundCarry,
  roundGame,
  type RoundTypes,
  startRound,
  tokenBot,
  tokenGame,
} from "./fake-game.ts";

/**
 * The piece between a table and the game of rounds. The game is played
 * with chips that stay at the table: each round gets the chips of the
 * seats and the deck that the round before left, and gives the new chips
 * back at the end.
 */
const rounds: Pick<
  HostedGame<RoundTypes, RoundCarry>,
  "start" | "finish" | "chips"
> = {
  chips: { buyIn: () => ROUND_STARTING_CHIPS },
  start({ seats, carry, seed }) {
    const stacks = Array.from(
      { length: ROUND_SEATS },
      (_, index) => seats[index]?.chips ?? null,
    );
    return {
      step: startRound({ stacks, deck: carry?.deck ?? null, seed }),
      // One game seat per table seat, with holes for empty seats.
      seatMap: Array.from({ length: ROUND_SEATS }, (_, index) => index),
    };
  },
  finish({ state, result, carry }) {
    return {
      carry: { deck: state.deck, rounds: (carry?.rounds ?? 0) + 1 },
      chips: result.stacks,
      summary: { bets: state.bets },
    };
  },
};

/**
 * The games of a test server. The fake token game stands in for real
 * games, under their ids, because a table can only be opened for one of
 * the six games of the site.
 *
 * - `spades`: 3 seats, a match, with a bot that plays its last token.
 * - `shelem`: 3 seats, a match, with a broken bot: it always chooses an
 *   action that the rules do not allow.
 * - `charbarg`: 2 or 3 seats, a match, with no bot of its own: a bot
 *   seat plays the default action, which is the first token. Charbarg
 *   is the match game where the host chooses the number of seats.
 * - `twenty-one`: a game of rounds for 1 to 5 people, with no bots. The
 *   table carries chips and a hidden deck from round to round.
 * - `poker`: the same game of rounds, for 2 to 5 players. Bots may be
 *   allowed.
 */
export function testGames(): GameRegistry {
  const three = tokenGame(3, 3);
  const twoOrThree = tokenGame(2, 3);
  return new GameRegistry()
    .register({
      id: "spades",
      game: three,
      bot: tokenBot,
      mode: "match",
      start: plainStart(three),
    })
    .register({
      id: "shelem",
      game: three,
      bot: () => ({ type: "play" as const, token: "not-a-token" }),
      mode: "match",
      start: plainStart(three),
    })
    .register({
      id: "charbarg",
      game: twoOrThree,
      mode: "match",
      start: plainStart(twoOrThree),
    })
    .register({ id: "twenty-one", game: roundGame, mode: "hands", ...rounds })
    .register({
      id: "poker",
      game: { ...roundGame, minSeats: 2 },
      mode: "hands",
      ...rounds,
    });
}
