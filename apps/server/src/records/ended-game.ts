import type { GameId } from "@charbarg/protocol";
import { z } from "zod";
import type { GameRow, GameSeatRow, SeatControl } from "../db/schema.ts";

/** Why a game is over. */
export type EndReason = "finished" | "player_left" | "table_closed";

/** One seat of a game that is over. */
export interface EndedSeat {
  /** The seat number in the game. Seats play in this order. */
  seat: number;
  /** The side the seat is on. Partners have the same side. */
  side: number;
  /** The person the seat belonged to at the end. `null` for a bot seat. */
  userId: string | null;
  /**
   * Who played the seat at the end: the person, a bot, or nobody (`auto`,
   * for a person who left a table with no bots).
   */
  playedBy: SeatControl;
  /** The person left during the game and did not come back. */
  left: boolean;
}

/** How a game came out. */
export type Finish =
  /** A match between sides: one side won. `score[side]` is the score. */
  | { kind: "sides"; winner: number; score: number[] }
  /**
   * Each seat for itself against the house, as in 21. `nets[seat]` is
   * what the seat won (above 0) or lost (below 0), in chips. `null` for
   * a seat with nobody.
   */
  | { kind: "seats"; nets: (number | null)[] }
  /** Nothing to count: the game was not played to its end. */
  | { kind: "none" };

/**
 * The facts of a game that is over, as the rules for money and stats
 * need them. It holds no cards and no state of the engine.
 */
export interface EndedGame {
  id: string;
  tableId: string;
  game: GameId;
  /** The stake of the table when the game started. */
  stake: number;
  reason: EndReason;
  endedAt: number;
  /** The seats that were taken, in the order of play. */
  seats: EndedSeat[];
  finish: Finish;
}

/**
 * A row of an ended game that cannot be read. This is a fault in the
 * data or in the code: the game is left alone and tried again later.
 */
export class UnreadableGame extends Error {
  override name = "UnreadableGame";
}

/**
 * The side of a seat. This must say the same as the engine:
 * - Hokm, Shelem and Spades: seats 0 and 2 against seats 1 and 3.
 * - Charbarg: the same with four players. With two or three players,
 *   every seat is its own side.
 * - 21 and poker: every seat is its own side.
 */
export function sideOf(game: GameId, seatCount: number, seat: number): number {
  switch (game) {
    case "hokm":
    case "shelem":
    case "spades":
      return seat % 2;
    case "charbarg":
      return seatCount === 4 ? seat % 2 : seat;
    case "twenty-one":
    case "poker":
      return seat;
  }
}

/** The result of Hokm, Shelem and Spades. */
const TeamResult = z.object({
  winner: z.union([z.literal(0), z.literal(1)]),
  score: z.tuple([z.number(), z.number()]),
});

const CharbargResult = z.object({
  winner: z.int().nonnegative(),
  winnerSeats: z.array(z.int().nonnegative()),
  score: z.array(z.number()),
});

/** The result of a round of 21: one entry per seat. */
const SeatsResult = z.object({
  seats: z.array(z.object({ net: z.number() }).nullable()),
});

function parse<T>(schema: z.ZodType<T>, row: GameRow): T {
  let json: unknown;
  try {
    json = JSON.parse(row.result ?? "null");
  } catch {
    json = undefined;
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new UnreadableGame(
      `The result of game ${row.id} (${row.game}) has an unknown shape`,
    );
  }
  return parsed.data;
}

/** How a game that was played to its end came out. */
function finishOf(row: GameRow, seatCount: number): Finish {
  switch (row.game) {
    case "hokm":
    case "shelem":
    case "spades": {
      const { winner, score } = parse(TeamResult, row);
      return { kind: "sides", winner, score };
    }
    case "charbarg": {
      const { winner, winnerSeats, score } = parse(CharbargResult, row);
      // The engine names the seats that won. They must be the seats of
      // the winning side as this file sees the sides.
      const mine = Array.from({ length: seatCount }, (_, seat) => seat).filter(
        (seat) => sideOf("charbarg", seatCount, seat) === winner,
      );
      if (
        mine.length === 0 ||
        mine.join() !== [...winnerSeats].sort((a, b) => a - b).join()
      ) {
        throw new UnreadableGame(
          `The sides of Charbarg game ${row.id} are not as expected`,
        );
      }
      return { kind: "sides", winner, score };
    }
    case "twenty-one": {
      const { seats } = parse(SeatsResult, row);
      return { kind: "seats", nets: seats.map((seat) => seat?.net ?? null) };
    }
    case "poker":
      // One hand of poker is not a game of its own in the records. What
      // counts is the whole stay at the table: see `poker_visits`.
      return { kind: "none" };
  }
}

/**
 * Read a game that is over from its rows. Throws `UnreadableGame` if the
 * rows do not make sense.
 */
export function readEndedGame(row: GameRow, seats: GameSeatRow[]): EndedGame {
  const reason = row.end_reason;
  if (
    row.status === "active" ||
    row.ended_at === null ||
    (reason !== "finished" &&
      reason !== "player_left" &&
      reason !== "table_closed") ||
    (row.status === "finished") !== (reason === "finished")
  ) {
    throw new UnreadableGame(`Game ${row.id} is not over in a known way`);
  }
  let seatCount: number;
  try {
    seatCount = (JSON.parse(row.seat_map) as number[]).length;
  } catch {
    throw new UnreadableGame(`The seats of game ${row.id} cannot be read`);
  }
  return {
    id: row.id,
    tableId: row.table_id,
    game: row.game,
    stake: row.stake,
    reason,
    endedAt: row.ended_at,
    seats: [...seats]
      .sort((a, b) => a.seat - b.seat)
      .map((seat) => ({
        seat: seat.seat,
        side: sideOf(row.game, seatCount, seat.seat),
        userId: seat.user_id,
        playedBy: seat.control,
        left: seat.left_at !== null,
      })),
    finish: reason === "finished" ? finishOf(row, seatCount) : { kind: "none" },
  };
}
