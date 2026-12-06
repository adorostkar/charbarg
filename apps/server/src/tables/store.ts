import type {
  Db,
  GameRow,
  GameSeatRow,
  PokerVisitRow,
  SeatControl,
  TableInviteRow,
  TableRow,
  TableSeatRow,
} from "../db/schema.ts";

/** Save a new table and the seat of its host, together. */
export async function insertTable(
  db: Db,
  table: TableRow,
  hostSeat: TableSeatRow,
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    await trx.insertInto("tables").values(table).execute();
    await trx.insertInto("table_seats").values(hostSeat).execute();
  });
}

export async function insertSeat(db: Db, seat: TableSeatRow): Promise<void> {
  await db.insertInto("table_seats").values(seat).execute();
}

/** Save the chips of a seat. */
export async function saveSeatChips(
  db: Db,
  tableId: string,
  seat: number,
  chips: { chips: number; buyIns: number; boughtIn: number },
): Promise<void> {
  await db
    .updateTable("table_seats")
    .set({
      chips: chips.chips,
      buy_ins: chips.buyIns,
      bought_in: chips.boughtIn,
    })
    .where("table_id", "=", tableId)
    .where("seat", "=", seat)
    .execute();
}

/** How many games were started at a table, with the ones that are over. */
export async function countGames(db: Db, tableId: string): Promise<number> {
  const { games } = await db
    .selectFrom("games")
    .select((eb) => eb.fn.countAll().as("games"))
    .where("table_id", "=", tableId)
    .executeTakeFirstOrThrow();
  return Number(games);
}

/** Save the stays of people at a poker table that are over. */
export async function insertVisits(
  db: Db,
  visits: PokerVisitRow[],
): Promise<void> {
  if (visits.length === 0) return;
  await db.insertInto("poker_visits").values(visits).execute();
}

/** Save who gave up a seat at a table, and why. */
export async function saveLeavers(
  db: Db,
  tableId: string,
  leavers: Record<string, unknown>,
): Promise<void> {
  await db
    .updateTable("tables")
    .set({
      leavers:
        Object.keys(leavers).length === 0 ? null : JSON.stringify(leavers),
    })
    .where("id", "=", tableId)
    .execute();
}

/** Save the score sheet of a table. */
export async function saveSheet(
  db: Db,
  tableId: string,
  sheet: unknown,
): Promise<void> {
  await db
    .updateTable("tables")
    .set({ sheet: sheet === null ? null : JSON.stringify(sheet) })
    .where("id", "=", tableId)
    .execute();
}

/**
 * A person has a new name: the game in play shows it too, also after a
 * restart of the server. A game that is over keeps the name it had.
 */
export async function renameGameSeat(
  db: Db,
  gameId: string,
  userId: string,
  name: string,
): Promise<void> {
  await db
    .updateTable("game_seats")
    .set({ name })
    .where("game_id", "=", gameId)
    .where("user_id", "=", userId)
    .execute();
}

export async function deleteSeat(
  db: Db,
  tableId: string,
  seat: number,
): Promise<void> {
  await db
    .deleteFrom("table_seats")
    .where("table_id", "=", tableId)
    .where("seat", "=", seat)
    .execute();
}

/**
 * Seats of a table change places: what was on seat `from` is on seat
 * `to.get(from)` after it. All together, or not at all.
 */
export async function moveSeats(
  db: Db,
  tableId: string,
  to: Map<number, number>,
): Promise<void> {
  if (to.size === 0) return;
  await db.transaction().execute(async (trx) => {
    const rows = await trx
      .selectFrom("table_seats")
      .selectAll()
      .where("table_id", "=", tableId)
      .where("seat", "in", [...to.keys()])
      .execute();
    if (rows.length === 0) return;
    // A person sits at one table at a time, and a seat holds one row.
    // So the old rows go first.
    await trx
      .deleteFrom("table_seats")
      .where("table_id", "=", tableId)
      .where(
        "seat",
        "in",
        rows.map((row) => row.seat),
      )
      .execute();
    await trx
      .insertInto("table_seats")
      .values(rows.map((row) => ({ ...row, seat: to.get(row.seat)! })))
      .execute();
  });
}

/**
 * How long a guest whose table closed can still ask its host for an
 * invite, from the page that says goodbye.
 */
export const GOODBYE_MS = 24 * 60 * 60 * 1000;

/**
 * The table closes and its guests are logged out. Before their logins
 * are deleted, note each of them for a day: the hash of the cookie, the
 * guest and the table. With that, the goodbye page of the guest can ask
 * the host for an invite once more, and nothing else: a noted cookie is
 * no login. Call it in the change that closes the table.
 */
export async function noteGoodbyes(
  trx: Db,
  tableId: string,
  now: number,
): Promise<void> {
  // Old notes are of no use. Clear them out while we are here.
  await trx
    .deleteFrom("guest_goodbyes")
    .where("expires_at", "<=", now)
    .execute();
  const logins = await trx
    .selectFrom("sessions")
    .innerJoin("users", "users.id", "sessions.user_id")
    .select(["sessions.token_hash", "sessions.user_id"])
    .where("users.role", "=", "guest")
    .where("users.guest_table_id", "=", tableId)
    .where("sessions.expires_at", ">", now)
    .execute();
  if (logins.length === 0) return;
  await trx
    .insertInto("guest_goodbyes")
    .values(
      logins.map((login) => ({
        token_hash: login.token_hash,
        user_id: login.user_id,
        table_id: tableId,
        expires_at: now + GOODBYE_MS,
      })),
    )
    .onConflict((conflict) => conflict.column("token_hash").doNothing())
    .execute();
}

/**
 * Close a table for good. Its seats become free. Its guests are logged
 * out: a guest has nothing to do on the site without the table.
 */
export async function closeTable(
  db: Db,
  tableId: string,
  now: number,
  /** More to save in the same change. */
  also?: (trx: Db) => Promise<void>,
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    await also?.(trx);
    await closeTableIn(trx, tableId, now);
  });
}

/**
 * The work of `closeTable`, as a part of a bigger change: for a table
 * that closes together with the end of its game.
 */
export async function closeTableIn(
  trx: Db,
  tableId: string,
  now: number,
): Promise<void> {
  await trx
    .updateTable("tables")
    .set({ status: "closed", closed_at: now })
    .where("id", "=", tableId)
    .execute();
  await trx.deleteFrom("table_seats").where("table_id", "=", tableId).execute();
  // A guest who is logged out here can still ask the host for an invite.
  await noteGoodbyes(trx, tableId, now);
  await trx
    .deleteFrom("sessions")
    .where("user_id", "in", (eb) =>
      eb
        .selectFrom("users")
        .select("id")
        .where("role", "=", "guest")
        .where("guest_table_id", "=", tableId),
    )
    .execute();
}

export async function insertTableInvite(
  db: Db,
  invite: TableInviteRow,
): Promise<void> {
  await db.insertInto("table_invites").values(invite).execute();
}

export async function insertTableInvites(
  db: Db,
  invites: TableInviteRow[],
): Promise<void> {
  if (invites.length === 0) return;
  await db.insertInto("table_invites").values(invites).execute();
}

/**
 * A member who was invited to a table sat down at it. The invites of
 * the member to this table are answered: the table no longer shows as
 * "you are invited" to them. They still let the member see the table.
 */
export async function answerTableInvites(
  db: Db,
  tableId: string,
  email: string,
  now: number,
): Promise<void> {
  await db
    .updateTable("table_invites")
    .set({ used_at: now })
    .where("table_id", "=", tableId)
    .where("email", "=", email)
    .where("token_hash", "is", null)
    .where("used_at", "is", null)
    .execute();
}

export async function deleteTableInvite(db: Db, id: string): Promise<void> {
  await db.deleteFrom("table_invites").where("id", "=", id).execute();
}

/** An invite to a table, as the table keeps it in memory. */
export interface StoredTableInvite {
  /** The address that was invited. Lower case. */
  email: string;
  by: { id: string; name: string };
  at: number;
  /**
   * `true` for an invite that is not open any more: the member sat
   * down at the table since. Also for a guest link, which is never
   * shown as an invite on the site.
   */
  answered: boolean;
}

export interface StoredTable {
  table: TableRow;
  hostName: string;
  seats: (TableSeatRow & {
    user_name: string | null;
    /** `true` if the person in the seat is a guest. */
    user_is_guest: boolean;
  })[];
  /** The invites to this table, oldest first. */
  invites: StoredTableInvite[];
  /** The game that was in play when the tables were saved, if any. */
  game: { row: GameRow; seats: GameSeatRow[] } | null;
}

/** Every table that is not closed, with its seats. Used at start. */
export async function loadOpenTables(db: Db): Promise<StoredTable[]> {
  const tables = await db
    .selectFrom("tables")
    .innerJoin("users", "users.id", "tables.host_id")
    .selectAll("tables")
    .select("users.name as host_name")
    .where("tables.status", "!=", "closed")
    .orderBy("tables.created_at")
    .execute();
  const seats = await db
    .selectFrom("table_seats")
    .leftJoin("users", (join) =>
      join.on((eb) =>
        eb.or([
          eb("users.id", "=", eb.ref("table_seats.user_id")),
          eb("users.id", "=", eb.ref("table_seats.stands_in_for")),
        ]),
      ),
    )
    .selectAll("table_seats")
    .select(["users.name as user_name", "users.role as user_role"])
    .execute();
  const invites = await db
    .selectFrom("table_invites")
    .innerJoin("users", "users.id", "table_invites.invited_by")
    .select([
      "table_invites.table_id",
      "table_invites.email",
      "table_invites.token_hash",
      "table_invites.invited_by",
      "table_invites.created_at",
      "table_invites.used_at",
      "users.name as inviter_name",
    ])
    .orderBy("table_invites.created_at")
    .orderBy("table_invites.id")
    .execute();
  const games = await db
    .selectFrom("games")
    .selectAll()
    .where("status", "=", "active")
    .execute();
  const gameSeats = await db
    .selectFrom("game_seats")
    .innerJoin("games", "games.id", "game_seats.game_id")
    .selectAll("game_seats")
    .where("games.status", "=", "active")
    .orderBy("game_seats.seat")
    .execute();
  const gameOf = (tableId: string) => {
    const row = games.find((game) => game.table_id === tableId);
    return row
      ? { row, seats: gameSeats.filter((seat) => seat.game_id === row.id) }
      : null;
  };
  return tables.map(({ host_name: hostName, ...table }) => ({
    table,
    hostName,
    game: gameOf(table.id),
    seats: seats
      .filter((seat) => seat.table_id === table.id)
      .map(({ user_role: role, ...seat }) => ({
        ...seat,
        user_is_guest: role === "guest",
      })),
    invites: invites
      .filter((invite) => invite.table_id === table.id)
      .map((invite) => ({
        email: invite.email,
        by: { id: invite.invited_by, name: invite.inviter_name },
        at: invite.created_at,
        answered: invite.token_hash !== null || invite.used_at !== null,
      })),
  }));
}

/**
 * Save the start of a game: the game, who sits where in it, the bots that
 * filled empty seats, and the table going into play. All together.
 */
export async function insertGame(
  db: Db,
  game: GameRow,
  gameSeats: GameSeatRow[],
  botSeats: TableSeatRow[],
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    if (botSeats.length > 0) {
      await trx.insertInto("table_seats").values(botSeats).execute();
    }
    await trx.insertInto("games").values(game).execute();
    await trx.insertInto("game_seats").values(gameSeats).execute();
    await trx
      .updateTable("tables")
      .set({ status: "playing" })
      .where("id", "=", game.table_id)
      .execute();
  });
}

/** Save the game after one step. */
export async function saveGameStep(
  db: Db,
  gameId: string,
  state: unknown,
  seq: number,
): Promise<void> {
  await db
    .updateTable("games")
    .set({ state: JSON.stringify(state), seq })
    .where("id", "=", gameId)
    .execute();
}

export async function setGameSeatControl(
  db: Db,
  gameId: string,
  seat: number,
  control: SeatControl,
  leftAt: number | null,
): Promise<void> {
  await db
    .updateTable("game_seats")
    .set({ control, left_at: leftAt })
    .where("game_id", "=", gameId)
    .where("seat", "=", seat)
    .execute();
}

/**
 * Save the end of a game. The row stays as the record. The hidden state
 * is dropped. The table gets what the game left for the next one, and
 * its new status. Bots leave their seats. All of it is one change of
 * the database: a crash cannot leave a part of it.
 */
export async function endGame(
  db: Db,
  end: {
    gameId: string;
    tableId: string;
    status: "finished" | "abandoned";
    reason: "finished" | "player_left" | "table_closed";
    result: unknown;
    now: number;
    /** What the next game at this table must know. JSON, or `null`. */
    carry: string | null;
    tableStatus: "waiting" | "playing";
    removeBots: boolean;
    /**
     * The person whose leaving ended the game. Their seat at the table
     * is freed, and the record of the game says that they left.
     */
    left?: { gameSeat: number; tableSeat: number };
    /** More to save in the same change, such as the chips of the seats. */
    also?: (trx: Db) => Promise<void>;
  },
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    if (end.left) {
      await deleteSeat(trx, end.tableId, end.left.tableSeat);
      await setGameSeatControl(
        trx,
        end.gameId,
        end.left.gameSeat,
        "auto",
        end.now,
      );
    }
    await trx
      .updateTable("games")
      .set({
        status: end.status,
        end_reason: end.reason,
        result: end.result === null ? null : JSON.stringify(end.result),
        state: null,
        ended_at: end.now,
      })
      .where("id", "=", end.gameId)
      .execute();
    await trx
      .updateTable("tables")
      .set({ status: end.tableStatus, carry: end.carry })
      .where("id", "=", end.tableId)
      .execute();
    if (end.removeBots) {
      await trx
        .deleteFrom("table_seats")
        .where("table_id", "=", end.tableId)
        .where("kind", "=", "bot")
        .execute();
    }
    await end.also?.(trx);
  });
}

/** Put a table back to waiting. Used for a table with no game to go on with. */
export async function setTableWaiting(db: Db, tableId: string): Promise<void> {
  await db
    .updateTable("tables")
    .set({ status: "waiting" })
    .where("id", "=", tableId)
    .execute();
}
