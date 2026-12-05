import type {
  Db,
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
 * Close a table for good. Its seats become free. Its guests are logged
 * out: a guest has nothing to do on the site without the table.
 */
export async function closeTable(
  db: Db,
  tableId: string,
  now: number,
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    await trx
      .updateTable("tables")
      .set({ status: "closed", closed_at: now })
      .where("id", "=", tableId)
      .execute();
    await trx
      .deleteFrom("table_seats")
      .where("table_id", "=", tableId)
      .execute();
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
  });
}

export async function insertTableInvite(
  db: Db,
  invite: TableInviteRow,
): Promise<void> {
  await db.insertInto("table_invites").values(invite).execute();
}

export async function deleteTableInvite(db: Db, id: string): Promise<void> {
  await db.deleteFrom("table_invites").where("id", "=", id).execute();
}

export interface StoredTable {
  table: TableRow;
  hostName: string;
  seats: (TableSeatRow & {
    user_name: string | null;
    /** `true` if the person in the seat is a guest. */
    user_is_guest: boolean;
  })[];
  /** The emails that were invited to this table. */
  invitedEmails: string[];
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
    .select(["table_id", "email"])
    .execute();
  return tables.map(({ host_name: hostName, ...table }) => ({
    table,
    hostName,
    seats: seats
      .filter((seat) => seat.table_id === table.id)
      .map(({ user_role: role, ...seat }) => ({
        ...seat,
        user_is_guest: role === "guest",
      })),
    invitedEmails: invites
      .filter((invite) => invite.table_id === table.id)
      .map((invite) => invite.email),
  }));
}
