import type { Rng } from "./rng.ts";

/**
 * A seat at the table. Seats are numbered 0, 1, 2, ... in play order:
 * after seat `i` comes seat `i + 1`, and after the last seat comes seat 0.
 * The engine does not know left from right. The UI decides how to draw seats.
 */
export type Seat = number;

/** Who is looking at the game: one seat, or someone who only watches. */
export type Viewer = Seat | "spectator";

/**
 * What every view holds. A seat's view must hold all that the seat needs to
 * choose an action. Bots and browsers get the view only, never the state.
 */
export interface BaseView<Legal> {
  viewer: Viewer;
  /** What this viewer may do right now. Empty for a spectator. */
  legalActions: Legal[];
}

/**
 * The types of one game, in one bundle. All of them must be plain data
 * (JSON-safe), so the server can store them and send them.
 */
export interface GameTypes {
  /** Table settings chosen before the game starts. */
  options: unknown;
  /** The full truth, with all hidden cards. It never leaves the server. */
  state: unknown;
  /** One decision by one seat. */
  action: unknown;
  /**
   * One entry in the list of legal actions. For most games this is the same
   * as `action`. A game with a range (like a poker raise) may describe the
   * range here in place of listing every amount.
   */
  legal: unknown;
  /**
   * Something that happened, for animation and logs. Events hold only public
   * facts, so they are safe to send to everyone. Private cards reach a
   * player only through the view.
   */
  event: unknown;
  /** What one viewer may see. It holds no hidden cards of other players. */
  view: BaseView<unknown>;
  /** The outcome of a finished game. */
  result: unknown;
}

export interface GameSetup<T extends GameTypes> {
  seatCount: number;
  options: T["options"];
  /** The same seed and the same actions always give the same game. */
  seed: string;
}

/** A new state, plus what happened on the way to it. */
export interface Step<T extends GameTypes> {
  state: T["state"];
  events: T["event"][];
}

/**
 * The contract every game implements. All functions are pure: they do not
 * change their inputs, and they know nothing about time, network or storage.
 */
export interface Game<T extends GameTypes> {
  readonly id: string;
  readonly minSeats: number;
  readonly maxSeats: number;

  /** Start a game. Throws an `Error` if the setup is not valid. */
  create(setup: GameSetup<T>): Step<T>;

  /** The seats that must act now. Empty when the game is over. */
  seatsToAct(state: T["state"]): Seat[];

  /** What a seat may do now. Empty if the seat has nothing to do. */
  legalActions(state: T["state"], seat: Seat): T["legal"][];

  /**
   * Apply one action. Throws `IllegalActionError` if this seat may not do
   * this now. The action may come from a browser, so it is fully checked.
   */
  apply(state: T["state"], seat: Seat, action: T["action"]): Step<T>;

  /**
   * A safe action for a seat that ran out of time. Throws
   * `IllegalActionError` if the seat has nothing to do.
   */
  defaultAction(state: T["state"], seat: Seat): T["action"];

  /** What a viewer may see. */
  view(state: T["state"], viewer: Viewer): T["view"];

  /** The outcome, or `null` while the game is still going. */
  result(state: T["state"]): T["result"] | null;
}

/**
 * A bot picks an action for the seat that owns the view. It sees only the
 * view, so it cannot cheat. It must return an action that is legal.
 */
export type Bot<T extends GameTypes> = (
  view: T["view"],
  rng: Rng,
) => T["action"];

/** Thrown when a seat tries something the rules do not allow. */
export class IllegalActionError extends Error {
  override name = "IllegalActionError";
}
