import {
  type BaseView,
  type Bot,
  createRng,
  type Game,
  type GameTypes,
  IllegalActionError,
  type Seat,
  seedRng,
} from "@charbarg/engine";

/**
 * A very small game with hidden data, for tests of the table host.
 *
 * Every seat holds some secret tokens. A token is a text that no other
 * token is part of, such as "tok-1-48213", so a test can search every
 * message for it. On its turn a seat plays one of its tokens. A played
 * token is public from then on. The game is over when all are played.
 */
export interface PlayAction {
  type: "play";
  token: string;
}

export interface TokenState {
  seatCount: number;
  /** The secret tokens of each seat. */
  hands: string[][];
  played: { seat: Seat; token: string }[];
  /** The seat that must play. */
  turn: Seat;
}

export interface TokenView extends BaseView<PlayAction> {
  /** The viewer's own tokens. Empty for a spectator. */
  hand: string[];
  /** How many tokens each seat holds. */
  counts: number[];
  played: { seat: Seat; token: string }[];
  turn: Seat | null;
}

export interface TokenResult {
  /** The seat that played the last token. */
  lastSeat: Seat;
  plays: number;
}

export interface TokenTypes extends GameTypes {
  options: { tokens?: number };
  state: TokenState;
  action: PlayAction;
  legal: PlayAction;
  event: { type: "played"; seat: Seat; token: string };
  view: TokenView;
  result: TokenResult;
}

/** Make a token game for `minSeats` to `maxSeats` players. */
export function tokenGame(
  minSeats: number,
  maxSeats: number,
): Game<TokenTypes> {
  const over = (state: TokenState) => state.hands.every((h) => h.length === 0);

  const game: Game<TokenTypes> = {
    id: "tokens",
    minSeats,
    maxSeats,

    create({ seatCount, options, seed }) {
      if (seatCount < minSeats || seatCount > maxSeats) {
        throw new Error(`needs ${minSeats} to ${maxSeats} seats`);
      }
      const keys = Object.keys(options ?? {});
      const tokens = options?.tokens ?? 2;
      if (
        keys.some((key) => key !== "tokens") ||
        !Number.isInteger(tokens) ||
        tokens < 1 ||
        tokens > 5
      ) {
        throw new Error("the only setting is tokens, from 1 to 5");
      }
      const rng = createRng(seedRng(seed));
      const hands = Array.from({ length: seatCount }, (_, seat) =>
        Array.from(
          { length: tokens },
          () => `tok-${seat}-${10000 + rng.int(90000)}`,
        ),
      );
      return {
        state: { seatCount, hands, played: [], turn: 0 },
        events: [],
      };
    },

    seatsToAct: (state) => (over(state) ? [] : [state.turn]),

    legalActions(state, seat) {
      if (over(state) || seat !== state.turn) return [];
      return state.hands[seat]!.map((token) => ({ type: "play", token }));
    },

    apply(state, seat, action) {
      const legal = game.legalActions(state, seat);
      const chosen =
        typeof action === "object" && action !== null && action.type === "play"
          ? legal.find((entry) => entry.token === action.token)
          : undefined;
      if (!chosen) throw new IllegalActionError("not allowed now");
      const hands = state.hands.map((hand, index) =>
        index === seat ? hand.filter((token) => token !== chosen.token) : hand,
      );
      const next: TokenState = {
        ...state,
        hands,
        played: [...state.played, { seat, token: chosen.token }],
        turn: (seat + 1) % state.seatCount,
      };
      return {
        state: next,
        events: [{ type: "played", seat, token: chosen.token }],
      };
    },

    defaultAction(state, seat) {
      const [first] = game.legalActions(state, seat);
      if (!first) throw new IllegalActionError("nothing to do");
      return first;
    },

    view(state, viewer) {
      const done = over(state);
      return {
        viewer,
        hand: viewer === "spectator" ? [] : [...state.hands[viewer]!],
        counts: state.hands.map((hand) => hand.length),
        played: state.played,
        turn: done ? null : state.turn,
        legalActions:
          viewer === "spectator" ? [] : game.legalActions(state, viewer),
      };
    },

    result(state) {
      if (!over(state)) return null;
      return {
        lastSeat: state.played.at(-1)!.seat,
        plays: state.played.length,
      };
    },
  };
  return game;
}

/** A bot that plays its last token. The default action plays the first. */
export const tokenBot: Bot<TokenTypes> = (view) => view.legalActions.at(-1)!;

// ---------------------------------------------------------------------
// A game of hands, shaped like 21: one game is one round, a table goes on
// from round to round, and the server carries chips and a hidden deck
// from one round to the next.

export type RoundAction = { type: "bet"; amount: number } | { type: "show" };

export interface RoundState {
  /** Chips per table seat. `null` for an empty seat. */
  stacks: (number | null)[];
  /** Stands for a shoe of cards: hidden for ever, carried between rounds. */
  deck: string;
  /** One hidden token per player. It is public once the player shows it. */
  secrets: (string | null)[];
  bets: (number | null)[];
  shown: boolean[];
}

export interface RoundView extends BaseView<RoundAction> {
  phase: "bet" | "show" | "over";
  stacks: (number | null)[];
  bets: (number | null)[];
  /** The tokens that were shown, per seat. */
  shown: (string | null)[];
  /** The viewer's own token. `null` for a spectator. */
  mine: string | null;
}

export interface RoundResult {
  /** The chips of each seat after the round. */
  stacks: (number | null)[];
}

export interface RoundTypes extends GameTypes {
  options: Record<string, never>;
  state: RoundState;
  action: RoundAction;
  legal: RoundAction;
  event:
    | { type: "bet"; seat: Seat; amount: number }
    | { type: "shown"; seat: Seat; token: string };
  view: RoundView;
  result: RoundResult;
}

export const ROUND_STARTING_CHIPS = 10;
export const ROUND_SEATS = 5;

/** What the table keeps between two rounds. It never leaves the server. */
export interface RoundCarry {
  stacks: ({ userId: string | null; stack: number } | null)[];
  deck: string;
  /** How many rounds were played at the table. */
  rounds: number;
}

/** Start a round. `deck` is the deck after the round before, or `null`. */
export function startRound(setup: {
  stacks: (number | null)[];
  deck: string | null;
  seed: string;
}): { state: RoundState; events: RoundTypes["event"][] } {
  if (setup.stacks.every((stack) => stack === null)) {
    throw new Error("a round needs a player");
  }
  if (setup.stacks.length > ROUND_SEATS) throw new Error("too many seats");
  const rng = createRng(seedRng(setup.seed));
  return {
    state: {
      stacks: [...setup.stacks],
      // A deck goes on from the one before: its name grows.
      deck: `${setup.deck ?? `deck-${10000 + rng.int(90000)}`}x`,
      secrets: setup.stacks.map((stack, seat) =>
        stack === null ? null : `sec-${seat}-${10000 + rng.int(90000)}`,
      ),
      bets: setup.stacks.map(() => null),
      shown: setup.stacks.map(() => false),
    },
    events: [],
  };
}

const players = (state: RoundState) =>
  state.stacks.flatMap((stack, seat) => (stack === null ? [] : [seat]));
const phaseOf = (state: RoundState): RoundView["phase"] =>
  players(state).some((seat) => state.bets[seat] === null)
    ? "bet"
    : players(state).some((seat) => !state.shown[seat])
      ? "show"
      : "over";

export const roundGame: Game<RoundTypes> = {
  id: "rounds",
  minSeats: 1,
  maxSeats: ROUND_SEATS,

  create({ seatCount, options, seed }) {
    if (Object.keys(options ?? {}).length > 0) {
      throw new Error("this game has no settings");
    }
    return startRound({
      stacks: Array.from({ length: seatCount }, () => ROUND_STARTING_CHIPS),
      deck: null,
      seed,
    });
  },

  seatsToAct(state) {
    const phase = phaseOf(state);
    // All players bet at the same time. Then they show one by one.
    if (phase === "bet") {
      return players(state).filter((seat) => state.bets[seat] === null);
    }
    if (phase === "show") {
      return [players(state).find((seat) => !state.shown[seat])!];
    }
    return [];
  },

  legalActions(state, seat) {
    if (!roundGame.seatsToAct(state).includes(seat)) return [];
    return phaseOf(state) === "bet"
      ? [1, 2, 3].map((amount) => ({ type: "bet", amount }))
      : [{ type: "show" }];
  },

  apply(state, seat, action) {
    const legal = roundGame.legalActions(state, seat);
    const chosen =
      typeof action === "object" && action !== null
        ? legal.find(
            (entry) =>
              entry.type === action.type &&
              (entry.type !== "bet" ||
                entry.amount === (action as { amount?: number }).amount),
          )
        : undefined;
    if (!chosen) throw new IllegalActionError("not allowed now");
    if (chosen.type === "bet") {
      const bets = state.bets.map((bet, index) =>
        index === seat ? chosen.amount : bet,
      );
      return {
        state: { ...state, bets },
        events: [{ type: "bet", seat, amount: chosen.amount }],
      };
    }
    const shown = state.shown.map((done, index) =>
      index === seat ? true : done,
    );
    return {
      state: { ...state, shown },
      events: [{ type: "shown", seat, token: state.secrets[seat]! }],
    };
  },

  defaultAction(state, seat) {
    const [first] = roundGame.legalActions(state, seat);
    if (!first) throw new IllegalActionError("nothing to do");
    return first;
  },

  view(state, viewer) {
    return {
      viewer,
      phase: phaseOf(state),
      stacks: state.stacks,
      bets: state.bets,
      shown: state.secrets.map((token, seat) =>
        state.shown[seat] ? token : null,
      ),
      mine: viewer === "spectator" ? null : (state.secrets[viewer] ?? null),
      legalActions:
        viewer === "spectator" ? [] : roundGame.legalActions(state, viewer),
    };
  },

  result(state) {
    if (phaseOf(state) !== "over") return null;
    // Everyone pays their bet. That is all: enough to see chips move.
    return {
      stacks: state.stacks.map((stack, seat) =>
        stack === null ? null : stack - (state.bets[seat] ?? 0),
      ),
    };
  },
};
