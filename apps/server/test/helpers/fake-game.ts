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
