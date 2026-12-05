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
 * The piece between a table and the game of rounds: it gives each round
 * the chips and the deck that the round before left, and takes them back
 * at the end. A person keeps their chips. A new person at a seat gets
 * new chips, not those of the person who sat there before.
 */
const rounds: Pick<HostedGame<RoundTypes, RoundCarry>, "start" | "finish"> = {
  start({ seats, carry, seed }) {
    const stacks = Array.from({ length: ROUND_SEATS }, (_, index) => {
      const seat = seats[index];
      if (!seat) return null;
      const before = carry?.stacks[index];
      return before && before.userId === seat.userId
        ? before.stack
        : ROUND_STARTING_CHIPS;
    });
    return {
      step: startRound({ stacks, deck: carry?.deck ?? null, seed }),
      // One game seat per table seat, with holes for empty seats.
      seatMap: Array.from({ length: ROUND_SEATS }, (_, index) => index),
    };
  },
  finish({ state, result, seats, carry }) {
    return {
      stacks: result.stacks.map((stack, index) =>
        stack === null ? null : { userId: seats[index]?.userId ?? null, stack },
      ),
      deck: state.deck,
      rounds: (carry?.rounds ?? 0) + 1,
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
