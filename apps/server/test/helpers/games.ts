import { GameRegistry, plainStart } from "../../src/tables/registry.ts";
import { tokenBot, tokenGame } from "./fake-game.ts";

/**
 * The games of a test server. The fake token game stands in for real
 * games, under their ids, because a table can only be opened for one of
 * the six games of the site.
 *
 * - `spades`: 3 seats, a match, with a bot that plays its last token.
 * - `shelem`: 2 or 3 seats, a match, with no bot of its own: a bot seat
 *   plays the default action, which is the first token.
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
      game: twoOrThree,
      mode: "match",
      start: plainStart(twoOrThree),
    });
}
