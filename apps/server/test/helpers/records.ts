import type { GameId, Role } from "@charbarg/protocol";
import type {
  Db,
  GameRow,
  SeatControl,
  TableRow,
  UserRow,
} from "../../src/db/schema.ts";
import type { EndReason } from "../../src/records/ended-game.ts";
import { newId } from "../../src/util/secrets.ts";

/*
 * Rows as the table host writes them, for tests of the records that do
 * not need a game to be played. They go straight into the database.
 */

/** A person. A guest gets the address their invite was sent to. */
export async function addUser(
  db: Db,
  name: string,
  role: Role = "member",
): Promise<UserRow> {
  const email = `${name.toLowerCase()}@example.com`;
  const user: UserRow = {
    id: newId(),
    email: role === "guest" ? null : email,
    name,
    password_hash: null,
    role,
    locale: "en",
    preferences: null,
    guest_table_id: null,
    guest_email: role === "guest" ? email : null,
    invited_by: null,
    invite_limit: null,
    invite_round: 0,
    invites_renewed_at: null,
    invited_in_round: 0,
    created_at: 1,
  };
  await db.insertInto("users").values(user).execute();
  return user;
}

/**
 * A table that is closed already, so the lobby of a test server does not
 * pick it up. The default is a Hokm table with a stake of 2000.
 */
export async function addTable(
  db: Db,
  host: UserRow,
  changes: Partial<TableRow> = {},
): Promise<TableRow> {
  const table: TableRow = {
    id: newId(),
    game: "hokm",
    variant: null,
    name: "Hokm night",
    host_id: host.id,
    visibility: "open",
    bots_allowed: 1,
    voice: 0,
    turn_seconds: null,
    stake: 2000,
    options: "{}",
    carry: null,
    sheet: null,
    chip_value: null,
    leavers: null,
    seat_count: 4,
    status: "closed",
    created_at: 1,
    closed_at: 2,
    ...changes,
  };
  await db.insertInto("tables").values(table).execute();
  return table;
}

/** One seat of a game: a person, or `null` for a bot from the start. */
export type SeatInput =
  | UserRow
  | null
  | { user: UserRow; control: SeatControl; leftAt: number | null };

/** A bot took over for this person, who left. */
export const botFor = (user: UserRow): SeatInput => ({
  user,
  control: "bot",
  leftAt: 900,
});

/** This person left a table with no bots. */
export const gone = (user: UserRow): SeatInput => ({
  user,
  control: "auto",
  leftAt: 900,
});

let clock = 1000;

/**
 * A game that is over, with its seats. The seats are in the order of
 * play. Without a `reason`, the game was played to its end. Each new
 * game ends a little later than the one before.
 */
export async function addEndedGame(
  db: Db,
  table: TableRow,
  seats: SeatInput[],
  end: {
    result?: unknown;
    reason?: EndReason;
    endedAt?: number;
    game?: GameId;
    /** The table seat of each game seat. The default is 0, 1, 2, ... */
    seatMap?: number[];
  } = {},
): Promise<string> {
  const reason = end.reason ?? "finished";
  const endedAt = end.endedAt ?? (clock += 1000);
  const seatMap = end.seatMap ?? seats.map((_, index) => index);
  const game: GameRow = {
    id: newId(),
    table_id: table.id,
    game: end.game ?? table.game,
    variant: table.variant,
    options: table.options,
    seed: "a-secret-seed",
    stake: table.stake,
    seat_map: JSON.stringify(seatMap),
    seats: "[]",
    status: reason === "finished" ? "finished" : "abandoned",
    end_reason: reason,
    state: null,
    seq: 10,
    result: end.result === undefined ? null : JSON.stringify(end.result),
    started_at: endedAt - 500,
    ended_at: endedAt,
  };
  await db.insertInto("games").values(game).execute();
  await db
    .insertInto("game_seats")
    .values(
      seats.map((input, seat) => {
        const user =
          input === null ? null : "user" in input ? input.user : input;
        const custom = input !== null && "user" in input ? input : null;
        return {
          game_id: game.id,
          seat,
          table_seat: seatMap[seat] ?? seat,
          user_id: user?.id ?? null,
          name: user?.name ?? "Bot",
          control: custom?.control ?? (user ? "person" : "bot"),
          left_at: custom?.leftAt ?? null,
        };
      }),
    )
    .execute();
  return game.id;
}

/** The result of a match of two teams: Hokm, Shelem, Spades. */
export const teamWon = (winner: 0 | 1, loserScore = 3) => ({
  winner,
  score: winner === 0 ? [7, loserScore] : [loserScore, 7],
});

/**
 * One stay of a person at a poker table, as the table host writes it
 * when the person leaves. The default is one buy-in of 10000. With
 * `boughtIn`, that is what all buy-ins of the stay were together.
 */
export async function addPokerVisit(
  db: Db,
  table: TableRow,
  user: UserRow,
  stay: {
    leftWith: number;
    buyIns?: number;
    boughtIn?: number;
    leftAt?: number;
  },
): Promise<string> {
  const id = newId();
  const buyIns = stay.buyIns ?? 1;
  await db
    .insertInto("poker_visits")
    .values({
      id,
      table_id: table.id,
      user_id: user.id,
      buy_ins: buyIns,
      bought_in: stay.boughtIn ?? buyIns * 10000,
      left_with: stay.leftWith,
      left_at: stay.leftAt ?? (clock += 1000),
    })
    .execute();
  return id;
}
