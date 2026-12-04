import { describe, expect, it } from "vitest";
import {
  IllegalActionError,
  type BaseView,
  type Bot,
  type Game,
  type GameSetup,
  type GameTypes,
  type Rng,
  type Seat,
} from "../../src/index.ts";

// A tiny game to show that the contract can be implemented and driven by
// code that knows nothing about the game. Seats take 1 to 3 stones in turn.
// The seat that takes the last stone wins.
interface Take {
  take: number;
}

interface NimTypes extends GameTypes {
  options: { stones: number };
  state: { stones: number; turn: Seat; seatCount: number };
  action: Take;
  legal: Take;
  event: { type: "took"; seat: Seat; take: number };
  view: BaseView<Take> & { stones: number };
  result: { winner: Seat };
}

const nim: Game<NimTypes> = {
  id: "nim",
  minSeats: 2,
  maxSeats: 4,
  create({ seatCount, options }) {
    if (seatCount < 2 || seatCount > 4) throw new Error("bad seat count");
    return {
      state: { stones: options.stones, turn: 0, seatCount },
      events: [],
    };
  },
  seatsToAct: (state) => (state.stones > 0 ? [state.turn] : []),
  legalActions(state, seat) {
    if (state.stones === 0 || seat !== state.turn) return [];
    return [1, 2, 3].filter((n) => n <= state.stones).map((take) => ({ take }));
  },
  apply(state, seat, action) {
    const legal = nim.legalActions(state, seat);
    if (!legal.some((a) => a.take === action.take)) {
      throw new IllegalActionError("not allowed");
    }
    const stones = state.stones - action.take;
    const turn = stones === 0 ? seat : (seat + 1) % state.seatCount;
    return {
      state: { ...state, stones, turn },
      events: [{ type: "took", seat, take: action.take }],
    };
  },
  defaultAction(state, seat) {
    const [first] = nim.legalActions(state, seat);
    if (!first) throw new IllegalActionError("nothing to do");
    return first;
  },
  view: (state, viewer) => ({
    viewer,
    stones: state.stones,
    legalActions: viewer === "spectator" ? [] : nim.legalActions(state, viewer),
  }),
  result: (state) => (state.stones === 0 ? { winner: state.turn } : null),
};

const noRandom: Rng = { int: () => 0, state: () => [0, 0, 0, 0] };

function playOut<T extends GameTypes>(
  game: Game<T>,
  setup: GameSetup<T>,
  bot: Bot<T>,
) {
  let { state, events } = game.create(setup);
  while (game.result(state) === null) {
    for (const seat of game.seatsToAct(state)) {
      const step = game.apply(
        state,
        seat,
        bot(game.view(state, seat), noRandom),
      );
      state = step.state;
      events = [...events, ...step.events];
    }
  }
  return { state, events, result: game.result(state) };
}

describe("game contract", () => {
  it("lets generic code play a game to the end with a bot", () => {
    const takeMost: Bot<NimTypes> = (view) => view.legalActions.at(-1)!;
    const { result, events } = playOut(
      nim,
      { seatCount: 3, options: { stones: 10 }, seed: "any" },
      takeMost,
    );
    // 10 stones: seats 0, 1, 2 take 3 each, then seat 0 takes the last one.
    expect(result).toEqual({ winner: 0 });
    expect(events).toHaveLength(4);
  });

  it("signals an illegal action with IllegalActionError", () => {
    const { state } = nim.create({
      seatCount: 2,
      options: { stones: 5 },
      seed: "any",
    });
    expect(() => nim.apply(state, 1, { take: 1 })).toThrow(IllegalActionError);
    expect(() => nim.apply(state, 0, { take: 4 })).toThrow(IllegalActionError);
    expect(nim.view(state, "spectator").legalActions).toEqual([]);
  });
});
