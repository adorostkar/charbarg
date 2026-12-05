import type { TableAccountsResponse } from "@charbarg/protocol";
import type { AccountLineRow, Db, UserRow } from "../db/schema.ts";
import { checkThenWrite } from "../db/transaction.ts";
import { ApiFailure } from "../errors.ts";
import { newId } from "../util/secrets.ts";
import { people } from "./people.ts";
import { pokerCounts, pokerLines, pokerMoney } from "./rules.ts";

/**
 * A closed poker table whose rows make no sense. This is a fault in the
 * data or in the code: the table is left alone and tried again later.
 */
export class UnreadableTable extends Error {
  override name = "UnreadableTable";
}

/**
 * Settle one closed poker table: write who owes whom from it. All
 * together, or nothing.
 *
 * The table host closes a table and writes the last stays of its people
 * to `poker_visits` in one change. So once a table is closed, all its
 * stays are there, and no stay is added later.
 *
 * A table is settled once. Its row in `table_records` is the mark: the
 * check for it and the writes are one check-then-write step, so two
 * calls for the same table at the same moment give one set of lines.
 * Returns `false` if the table was settled before, is not closed, or is
 * no poker table.
 *
 * The lines have the time the table closed, not the time it was
 * settled.
 */
export function recordPokerTable(
  db: Db,
  tableId: string,
  now: number,
): Promise<boolean> {
  return checkThenWrite(db, async (trx) => {
    const settled = await trx
      .selectFrom("table_records")
      .select("table_id")
      .where("table_id", "=", tableId)
      .executeTakeFirst();
    if (settled) return false;
    const table = await trx
      .selectFrom("tables")
      .select(["game", "status", "chip_value", "closed_at"])
      .where("id", "=", tableId)
      .executeTakeFirst();
    if (!table || table.game !== "poker" || table.status !== "closed") {
      return false;
    }
    if (table.closed_at === null) {
      throw new UnreadableTable(`Table ${tableId} is closed with no time`);
    }
    const stays = pokerCounts(table.chip_value)
      ? await trx
          .selectFrom("poker_visits")
          .select(["user_id", "bought_in", "left_with"])
          .where("table_id", "=", tableId)
          .execute()
      : [];
    for (const stay of stays) {
      if (
        !Number.isSafeInteger(stay.bought_in) ||
        !Number.isSafeInteger(stay.left_with) ||
        stay.bought_in < 0 ||
        stay.left_with < 0
      ) {
        throw new UnreadableTable(
          `A stay at table ${tableId} has an amount that cannot be`,
        );
      }
    }
    const lines: AccountLineRow[] = pokerLines(
      stays.map((stay) => ({
        userId: stay.user_id,
        boughtIn: stay.bought_in,
        leftWith: stay.left_with,
      })),
    ).map((line) => ({
      id: newId(),
      kind: "table",
      from_id: line.from,
      to_id: line.to,
      amount: line.amount,
      game_id: null,
      table_id: tableId,
      marked_by: null,
      at: table.closed_at!,
    }));
    await trx
      .insertInto("table_records")
      .values({ table_id: tableId, recorded_at: now })
      .execute();
    if (lines.length > 0) {
      await trx.insertInto("account_lines").values(lines).execute();
    }
    return true;
  });
}

/** The closed poker tables that are not settled yet, oldest first. */
export async function unsettledPokerTables(db: Db): Promise<string[]> {
  const rows = await db
    .selectFrom("tables")
    .leftJoin("table_records", "table_records.table_id", "tables.id")
    .select("tables.id")
    .where("tables.game", "=", "poker")
    .where("tables.status", "=", "closed")
    .where("table_records.table_id", "is", null)
    .orderBy("tables.closed_at")
    .orderBy("tables.id")
    .execute();
  return rows.map((row) => row.id);
}

/**
 * What one closed poker table added to who owes whom, and what each
 * person won or lost there. A guest may ask only about a table they
 * played at.
 */
export async function getTableAccounts(
  db: Db,
  user: UserRow,
  tableId: string,
): Promise<TableAccountsResponse> {
  const none = new ApiFailure("not_found", "No such closed poker table");
  const table = await db
    .selectFrom("tables")
    .select(["id", "game", "name", "status", "chip_value", "closed_at"])
    .where("id", "=", tableId)
    .executeTakeFirst();
  if (
    !table ||
    table.game !== "poker" ||
    table.status !== "closed" ||
    table.closed_at === null
  ) {
    throw none;
  }
  const stays = await db
    .selectFrom("poker_visits")
    .select(["user_id", "buy_ins", "bought_in", "left_with"])
    .where("table_id", "=", tableId)
    .execute();
  if (
    user.role === "guest" &&
    !stays.some((stay) => stay.user_id === user.id)
  ) {
    throw none;
  }
  const rows = await db
    .selectFrom("account_lines")
    .select(["from_id", "to_id", "amount"])
    .where("kind", "=", "table")
    .where("table_id", "=", tableId)
    .execute();

  const money = pokerMoney(
    stays.map((stay) => ({
      userId: stay.user_id,
      boughtIn: stay.bought_in,
      leftWith: stay.left_with,
    })),
  );
  const person = await people(db, [...money.keys()]);
  const sumOf = (
    userId: string,
    column: "buy_ins" | "bought_in" | "left_with",
  ) =>
    stays
      .filter((stay) => stay.user_id === userId)
      .reduce((sum, stay) => sum + stay[column], 0);
  const players = [...money]
    .map(([userId, net]) => ({
      user: person.get(userId)!,
      buyIns: sumOf(userId, "buy_ins"),
      boughtIn: sumOf(userId, "bought_in"),
      leftWith: sumOf(userId, "left_with"),
      net,
      settled: rows.reduce(
        (sum, row) =>
          sum +
          (row.to_id === userId ? row.amount : 0) -
          (row.from_id === userId ? row.amount : 0),
        0,
      ),
    }))
    // The one who won the most first.
    .sort(
      (a, b) =>
        b.net - a.net ||
        a.user.name.localeCompare(b.user.name) ||
        a.user.id.localeCompare(b.user.id),
    );
  const lines = rows
    .map((row) => ({
      from: person.get(row.from_id)!,
      to: person.get(row.to_id)!,
      amount: row.amount,
    }))
    // The largest payment first.
    .sort(
      (a, b) =>
        b.amount - a.amount ||
        a.from.name.localeCompare(b.from.name) ||
        a.to.name.localeCompare(b.to.name) ||
        a.from.id.localeCompare(b.from.id) ||
        a.to.id.localeCompare(b.to.id),
    );
  return {
    tableId: table.id,
    game: table.game,
    tableName: table.name,
    closedAt: table.closed_at,
    chipValue: table.chip_value,
    players,
    lines,
  };
}
