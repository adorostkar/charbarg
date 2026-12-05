import type {
  AccountLine,
  AccountResponse,
  AccountsResponse,
  Debt,
  GameAccountsResponse,
  Person,
} from "@charbarg/protocol";
import { sql } from "kysely";
import type { Context } from "../context.ts";
import type { AccountLineRow, Db, UserRow } from "../db/schema.ts";
import { checkThenWrite } from "../db/transaction.ts";
import { ApiFailure } from "../errors.ts";
import { newId } from "../util/secrets.ts";
import { stakeOf } from "./rules.ts";

/**
 * What a line does to the account between two people, as `me` sees it.
 * Above zero: the other person owes me more, or I owe them less.
 *
 * - A game line: `from` owes `to`.
 * - A payment: `from` paid `to`, so `from` owes `to` less.
 *
 * What the other person owes me is the sum of this over all lines
 * between us. Every total is made from this one function.
 */
export function signedFor(
  me: string,
  line: Pick<AccountLineRow, "kind" | "to_id" | "amount">,
): number {
  const toMe = line.to_id === me;
  if (line.kind === "game") return toMe ? line.amount : -line.amount;
  return toMe ? -line.amount : line.amount;
}

/** What the other person owes `me`: the sum over the lines between us. */
export function owedTo(
  me: string,
  lines: Pick<AccountLineRow, "kind" | "to_id" | "amount">[],
): number {
  return lines.reduce((sum, line) => sum + signedFor(me, line), 0);
}

/**
 * RULE. Only the person who is owed can mark a debt as paid. A part of
 * the debt is fine: the rest stays open. More than is owed is refused.
 * So the one who owes can never mark anything: nothing is owed to them.
 *
 * `owed` is what the other person owes the one who marks.
 */
export function mayMarkPaid(owed: number, amount: number): boolean {
  return Number.isSafeInteger(amount) && amount >= 1 && amount <= owed;
}

/** The people with these ids, as the records show them. */
async function people(db: Db, ids: string[]): Promise<Map<string, Person>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await db
    .selectFrom("users")
    .select(["id", "name", "role"])
    .where("id", "in", unique)
    .execute();
  return new Map(
    rows.map((row) => [
      row.id,
      { id: row.id, name: row.name, guest: row.role === "guest" },
    ]),
  );
}

/**
 * The totals and the accounts of one person. A member also gets who owes
 * whom among everyone else. A guest gets only their own accounts.
 */
export async function listAccounts(
  db: Db,
  me: UserRow,
): Promise<AccountsResponse> {
  // The sums of all lines from one person to another, per kind.
  let query = db
    .selectFrom("account_lines")
    .select(["kind", "from_id", "to_id"])
    .select((eb) => [
      sql<number>`cast(sum(${eb.ref("amount")}) as bigint)`.as("amount"),
      eb.fn.countAll<number>().as("lines"),
      eb.fn.max("at").as("last_at"),
    ])
    .groupBy(["kind", "from_id", "to_id"]);
  if (me.role === "guest") {
    query = query.where((eb) =>
      eb.or([eb("from_id", "=", me.id), eb("to_id", "=", me.id)]),
    );
  }
  const sums = await query.execute();

  const mine = new Map<
    string,
    { balance: number; games: number; lastAt: number }
  >();
  /** For two other people `a` < `b`: what `b` owes `a`. */
  const others = new Map<string, { a: string; b: string; owed: number }>();
  for (const sum of sums) {
    if (sum.from_id === me.id || sum.to_id === me.id) {
      const other = sum.from_id === me.id ? sum.to_id : sum.from_id;
      const account = mine.get(other) ?? { balance: 0, games: 0, lastAt: 0 };
      account.balance += signedFor(me.id, sum);
      if (sum.kind === "game") account.games += Number(sum.lines);
      account.lastAt = Math.max(account.lastAt, Number(sum.last_at));
      mine.set(other, account);
    } else {
      const [a, b] = [sum.from_id, sum.to_id].sort() as [string, string];
      const pair = others.get(`${a} ${b}`) ?? { a, b, owed: 0 };
      pair.owed += signedFor(a, sum);
      others.set(`${a} ${b}`, pair);
    }
  }

  const person = await people(db, [
    ...mine.keys(),
    ...[...others.values()].flatMap((pair) => [pair.a, pair.b]),
  ]);
  const accounts = [...mine]
    .map(([id, account]) => ({ user: person.get(id)!, ...account }))
    .sort(
      (x, y) => y.lastAt - x.lastAt || x.user.name.localeCompare(y.user.name),
    );
  const debts: Debt[] = [...others.values()]
    .filter((pair) => pair.owed !== 0)
    .map((pair) =>
      pair.owed > 0
        ? {
            from: person.get(pair.b)!,
            to: person.get(pair.a)!,
            amount: pair.owed,
          }
        : {
            from: person.get(pair.a)!,
            to: person.get(pair.b)!,
            amount: -pair.owed,
          },
    )
    .sort(
      (x, y) =>
        y.amount - x.amount ||
        x.from.name.localeCompare(y.from.name) ||
        x.to.name.localeCompare(y.to.name),
    );

  const owedToMe = accounts.reduce((s, a) => s + Math.max(a.balance, 0), 0);
  const iOwe = accounts.reduce((s, a) => s + Math.max(-a.balance, 0), 0);
  return { owedToMe, iOwe, net: owedToMe - iOwe, accounts, others: debts };
}

/** All lines between two people, newest first, with the table of each. */
function linesBetween(db: Db, me: string, other: string) {
  return db
    .selectFrom("account_lines")
    .leftJoin("tables", "tables.id", "account_lines.table_id")
    .selectAll("account_lines")
    .select(["tables.name as table_name", "tables.game as table_game"])
    .where((eb) =>
      eb.or([
        eb.and([eb("from_id", "=", me), eb("to_id", "=", other)]),
        eb.and([eb("from_id", "=", other), eb("to_id", "=", me)]),
      ]),
    )
    .orderBy("account_lines.at", "desc")
    .orderBy("account_lines.id", "desc")
    .execute();
}

const NO_ACCOUNT = "You have no account with this person";

/** The account of one person with another: every game and payment. */
export async function getAccount(
  db: Db,
  me: UserRow,
  otherId: string,
): Promise<AccountResponse> {
  const rows = await linesBetween(db, me.id, otherId);
  // No lines, or no such person: the same answer, so nobody can find
  // out who exists.
  if (rows.length === 0) throw new ApiFailure("not_found", NO_ACCOUNT);
  const person = await people(db, [
    otherId,
    ...rows.flatMap((row) => (row.marked_by ? [row.marked_by] : [])),
  ]);
  const lines: AccountLine[] = rows.map((row) =>
    row.kind === "game"
      ? {
          kind: "game",
          id: row.id,
          at: row.at,
          amount: signedFor(me.id, row),
          gameId: row.game_id!,
          game: row.table_game!,
          tableName: row.table_name!,
        }
      : {
          kind: "payment",
          id: row.id,
          at: row.at,
          amount: signedFor(me.id, row),
          markedBy: person.get(row.marked_by!)!,
        },
  );
  return {
    user: person.get(otherId)!,
    balance: owedTo(me.id, rows),
    lines,
  };
}

/**
 * Mark that `otherId` paid `amount` to `me`. No real money moves: this
 * only adds a line to the account. See `mayMarkPaid` for who may.
 *
 * The check and the write are one check-then-write step. Two marks at
 * the same moment cannot pay off more than the debt together.
 */
export async function markPaid(
  ctx: Context,
  me: UserRow,
  otherId: string,
  amount: number,
): Promise<AccountResponse> {
  await checkThenWrite(ctx.db, async (trx) => {
    const lines = await linesBetween(trx, me.id, otherId);
    if (lines.length === 0) throw new ApiFailure("not_found", NO_ACCOUNT);
    if (!mayMarkPaid(owedTo(me.id, lines), amount)) {
      throw new ApiFailure(
        "more_than_owed",
        "This is more than this person owes you",
      );
    }
    await trx
      .insertInto("account_lines")
      .values({
        id: newId(),
        kind: "payment",
        from_id: otherId,
        to_id: me.id,
        amount,
        game_id: null,
        table_id: null,
        marked_by: me.id,
        at: ctx.now(),
      })
      .execute();
  });
  return getAccount(ctx.db, me, otherId);
}

/**
 * What one ended game added to who owes whom. A guest may ask only about
 * a game they played in.
 */
export async function getGameAccounts(
  db: Db,
  user: UserRow,
  gameId: string,
): Promise<GameAccountsResponse> {
  const game = await db
    .selectFrom("games")
    .innerJoin("tables", "tables.id", "games.table_id")
    .select([
      "games.id",
      "games.game",
      "games.stake",
      "games.status",
      "games.end_reason",
      "tables.name as table_name",
    ])
    .where("games.id", "=", gameId)
    .executeTakeFirst();
  const reason = game?.end_reason;
  if (
    !game ||
    game.status === "active" ||
    (reason !== "finished" &&
      reason !== "player_left" &&
      reason !== "table_closed")
  ) {
    throw new ApiFailure("not_found", "No such ended game");
  }
  const seats = await db
    .selectFrom("game_seats")
    .select(["seat", "user_id", "left_at"])
    .where("game_id", "=", gameId)
    .orderBy("seat")
    .execute();
  if (
    user.role === "guest" &&
    !seats.some((seat) => seat.user_id === user.id)
  ) {
    throw new ApiFailure("not_found", "No such ended game");
  }
  const rows = await db
    .selectFrom("account_lines")
    .select(["from_id", "to_id", "amount"])
    .where("game_id", "=", gameId)
    .execute();
  // The lines in the order of the seats of the people who owe.
  const seatOf = (userId: string) =>
    seats.find((seat) => seat.user_id === userId)?.seat ?? 0;
  rows.sort(
    (x, y) =>
      seatOf(x.from_id) - seatOf(y.from_id) ||
      seatOf(x.to_id) - seatOf(y.to_id),
  );
  const leftBy =
    reason === "player_left"
      ? (seats.find((seat) => seat.left_at !== null)?.user_id ?? null)
      : null;
  const person = await people(db, [
    ...rows.flatMap((row) => [row.from_id, row.to_id]),
    ...(leftBy ? [leftBy] : []),
  ]);
  return {
    gameId: game.id,
    game: game.game,
    tableName: game.table_name,
    stake: stakeOf(game),
    reason,
    leftBy: leftBy ? person.get(leftBy)! : null,
    lines: rows.map((row) => ({
      from: person.get(row.from_id)!,
      to: person.get(row.to_id)!,
      amount: row.amount,
    })),
  };
}
