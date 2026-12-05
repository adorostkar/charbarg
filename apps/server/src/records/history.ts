import type {
  HistoryGame,
  HistoryPlayer,
  HistoryResponse,
} from "@charbarg/protocol";
import { type SqlBool, sql } from "kysely";
import type { Db, UserRow } from "../db/schema.ts";
import { ApiFailure } from "../errors.ts";
import { sideOf } from "./ended-game.ts";
import { people } from "./people.ts";
import { stakeOf } from "./rules.ts";

/** How many games one reply holds. */
export const HISTORY_PAGE = 20;

/**
 * A place in the list. The list is sorted by the time of the end, newest
 * first. Two games with the same time: a match comes before a poker
 * stay, and then the id decides.
 */
interface Place {
  kind: "match" | "poker";
  endedAt: number;
  id: string;
}

const toCursor = (place: Place) =>
  `${place.kind === "match" ? "m" : "p"}.${place.endedAt}.${place.id}`;

function fromCursor(cursor: string): Place {
  const parts = /^([mp])\.(\d{1,16})\.(.+)$/.exec(cursor);
  if (!parts) throw new ApiFailure("bad_request", "Not a place in the list");
  return {
    kind: parts[1] === "m" ? "match" : "poker",
    endedAt: Number(parts[2]),
    id: parts[3]!,
  };
}

/**
 * The rule for "after this place in the list", for the rows of one kind.
 * `time` and `id` name the columns of that kind.
 */
function after(
  kind: Place["kind"],
  time: string,
  id: string,
  place: Place | null,
) {
  const t = sql.ref(time);
  if (!place) return sql<SqlBool>`1 = 1`;
  if (kind === place.kind) {
    return sql<SqlBool>`(${t} < ${place.endedAt} or (${t} = ${place.endedAt} and ${sql.ref(id)} < ${place.id}))`;
  }
  // At the same time, all matches come before all poker stays.
  return kind === "poker"
    ? sql<SqlBool>`${t} <= ${place.endedAt}`
    : sql<SqlBool>`${t} < ${place.endedAt}`;
}

/** My matches that count as played, newest first, from a place on. */
async function matches(
  db: Db,
  me: UserRow,
  place: Place | null,
): Promise<HistoryGame[]> {
  const rows = await db
    .selectFrom("game_results")
    .innerJoin("games", "games.id", "game_results.game_id")
    .innerJoin("tables", "tables.id", "games.table_id")
    .innerJoin("game_records", "game_records.game_id", "games.id")
    .select([
      "game_results.game_id",
      "game_results.game",
      "game_results.side",
      "game_results.outcome",
      "game_results.net",
      "game_results.ended_at",
      "games.stake",
      "games.end_reason",
      "games.seat_map",
      "game_records.score",
      "tables.name as table_name",
    ])
    .where("game_results.user_id", "=", me.id)
    // A round of 21 is counted in the stats. It is no line in this list.
    .where("game_results.game", "!=", "twenty-one")
    .where(
      after("match", "game_results.ended_at", "game_results.game_id", place),
    )
    .orderBy("game_results.ended_at", "desc")
    .orderBy("game_results.game_id", "desc")
    .limit(HISTORY_PAGE + 1)
    .execute();
  if (rows.length === 0) return [];

  const seats = await db
    .selectFrom("game_seats")
    .select(["game_id", "seat", "user_id", "control"])
    .where(
      "game_id",
      "in",
      rows.map((row) => row.game_id),
    )
    .orderBy("seat")
    .execute();
  const person = await people(
    db,
    seats.flatMap((seat) => (seat.user_id ? [seat.user_id] : [])),
  );
  return rows.map((row) => {
    const seatCount = (JSON.parse(row.seat_map) as number[]).length;
    const players: HistoryPlayer[] = seats
      .filter((seat) => seat.game_id === row.game_id)
      .map((seat) => ({
        user: seat.user_id ? person.get(seat.user_id)! : null,
        side: sideOf(row.game, seatCount, seat.seat),
        playedBy: seat.control === "auto" ? "nobody" : seat.control,
      }));
    return {
      kind: "match",
      id: row.game_id,
      game: row.game,
      tableName: row.table_name,
      endedAt: row.ended_at,
      outcome: row.outcome,
      net: row.net,
      stake: stakeOf(row),
      reason: row.end_reason === "player_left" ? "player_left" : "finished",
      side: row.side,
      score: row.score === null ? null : (JSON.parse(row.score) as number[]),
      players,
    };
  });
}

/** My stays at poker tables, newest first, from a place on. */
async function pokerStays(
  db: Db,
  me: UserRow,
  place: Place | null,
): Promise<HistoryGame[]> {
  const rows = await db
    .selectFrom("poker_visits")
    .innerJoin("tables", "tables.id", "poker_visits.table_id")
    .selectAll("poker_visits")
    .select("tables.name as table_name")
    .where("poker_visits.user_id", "=", me.id)
    .where(after("poker", "poker_visits.left_at", "poker_visits.id", place))
    .orderBy("poker_visits.left_at", "desc")
    .orderBy("poker_visits.id", "desc")
    .limit(HISTORY_PAGE + 1)
    .execute();
  return rows.map((row) => {
    const net = row.left_with - row.bought_in;
    return {
      kind: "poker",
      id: row.id,
      game: "poker",
      tableName: row.table_name,
      endedAt: row.left_at,
      outcome: net > 0 ? "won" : net < 0 ? "lost" : "even",
      net,
      buyIns: row.buy_ins,
      boughtIn: row.bought_in,
      leftWith: row.left_with,
    };
  });
}

/**
 * The games of one person that are over, newest first: one part of the
 * list. `before` is the `next` of the part before, or `null` for the
 * newest part.
 */
export async function listHistory(
  db: Db,
  me: UserRow,
  before: string | null,
): Promise<HistoryResponse> {
  const place = before === null ? null : fromCursor(before);
  // Each kind comes sorted from the database. Put the two together in
  // the order of the list. A plain sort keeps the order of the ids.
  const all = [
    ...(await matches(db, me, place)),
    ...(await pokerStays(db, me, place)),
  ].sort((a, b) => b.endedAt - a.endedAt);
  const games = all.slice(0, HISTORY_PAGE);
  const last = games.at(-1);
  return {
    games,
    next:
      all.length > HISTORY_PAGE && last
        ? toCursor({ kind: last.kind, endedAt: last.endedAt, id: last.id })
        : null,
  };
}
