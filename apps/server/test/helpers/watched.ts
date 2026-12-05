import {
  defaultGames,
  GameRegistry,
  type GameWaits,
} from "../../src/tables/registry.ts";

/**
 * The games the real server hosts, with a note of every state. The test
 * reads the notes after the match, to know for each step what was
 * hidden from whom: the cards of the other seats, also of the bots, and
 * the cards that lie face down.
 */
export function watched(waits: Partial<GameWaits> = {}) {
  const states: unknown[] = [];
  /** The same states, one list per game that was started. */
  const hands: unknown[][] = [];
  const note = (state: unknown, first: boolean) => {
    const copy = structuredClone(state);
    states.push(copy);
    if (first) hands.push([copy]);
    else hands.at(-1)!.push(copy);
  };
  const real = defaultGames(waits);
  const games = new GameRegistry();
  for (const id of real.ids()) {
    const entry = real.get(id)!;
    games.register({
      ...entry,
      game: {
        ...entry.game,
        apply(state, seat, action) {
          const step = entry.game.apply(state, seat, action);
          note(step.state, false);
          return step;
        },
      },
      start(input) {
        const started = entry.start(input);
        note(started.step.state, true);
        return started;
      },
    });
  }
  return { games, states, hands };
}
