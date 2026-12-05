import type { Context } from "../context.ts";
import type {
  AccountLineRow,
  Db,
  GameRecordRow,
  GameResultRow,
} from "../db/schema.ts";
import { checkThenWrite } from "../db/transaction.ts";
import { newId } from "../util/secrets.ts";
import { type EndedGame, readEndedGame, UnreadableGame } from "./ended-game.ts";
import {
  recordPokerTable,
  UnreadableTable,
  unsettledPokerTables,
} from "./poker-table.ts";
import { linesOf, resultsOf } from "./rules.ts";

/** Everything that is written for one ended game. */
export interface GameCount {
  record: GameRecordRow;
  results: GameResultRow[];
  lines: AccountLineRow[];
}

/** Work out what an ended game adds to the records. It writes nothing. */
export function countGame(game: EndedGame, now: number): GameCount {
  const { finish } = game;
  return {
    record: {
      game_id: game.id,
      winner: finish.kind === "sides" ? finish.winner : null,
      score: finish.kind === "sides" ? JSON.stringify(finish.score) : null,
      recorded_at: now,
    },
    results: resultsOf(game).map((result) => ({
      game_id: game.id,
      user_id: result.userId,
      game: game.game,
      seat: result.seat,
      side: result.side,
      outcome: result.outcome,
      net: result.net,
      ended_at: game.endedAt,
    })),
    lines: linesOf(game).map((line) => ({
      id: newId(),
      kind: "game" as const,
      from_id: line.from,
      to_id: line.to,
      amount: line.amount,
      game_id: game.id,
      table_id: game.tableId,
      marked_by: null,
      at: game.endedAt,
    })),
  };
}

/**
 * Count one ended game: write its record, what it was for each person,
 * and who owes whom from it. All together, or nothing.
 *
 * A game is counted once. The record row is the mark: the check for it
 * and the writes are one check-then-write step, so two calls for the
 * same game at the same moment give one set of lines. Returns `false` if
 * the game was counted before, or is still in play.
 *
 * Throws `UnreadableGame` if the rows of the game make no sense. Then
 * nothing is written.
 */
export function recordGame(
  db: Db,
  gameId: string,
  now: number,
): Promise<boolean> {
  return checkThenWrite(db, async (trx) => {
    const counted = await trx
      .selectFrom("game_records")
      .select("game_id")
      .where("game_id", "=", gameId)
      .executeTakeFirst();
    if (counted) return false;
    const row = await trx
      .selectFrom("games")
      .selectAll()
      .where("id", "=", gameId)
      .executeTakeFirst();
    if (!row || row.status === "active") return false;
    const seats = await trx
      .selectFrom("game_seats")
      .selectAll()
      .where("game_id", "=", gameId)
      .execute();
    const { record, results, lines } = countGame(
      readEndedGame(row, seats),
      now,
    );
    await trx.insertInto("game_records").values(record).execute();
    if (results.length > 0) {
      await trx.insertInto("game_results").values(results).execute();
    }
    if (lines.length > 0) {
      await trx.insertInto("account_lines").values(lines).execute();
    }
    return true;
  });
}

/**
 * Keeps the records up to date with the games that are over and the
 * poker tables that are closed.
 *
 * The table host writes the end of a game to `games`, and the close of
 * a table to `tables`. Those rows are the truth. Before anything is
 * read from the records, `catchUp` counts every ended game that was not
 * counted yet, and settles every closed poker table that was not
 * settled yet. So nothing is lost if the server stops right after a
 * game ends or a table closes: it is counted at the next read, also
 * after a restart. And nothing is counted twice: see `recordGame` and
 * `recordPokerTable`.
 */
export class Records {
  readonly #ctx: Context;
  /**
   * Games and tables that cannot be read. They are tried again after a
   * restart.
   */
  readonly #unreadable = new Set<string>();
  #queue: Promise<void> = Promise.resolve();

  constructor(ctx: Context) {
    this.#ctx = ctx;
  }

  /**
   * Count every game that is over and not counted yet, and settle every
   * closed poker table that is not settled yet. Calls run one after the
   * other, and each one looks anew, so a game that ended just before
   * the call is in.
   */
  catchUp(): Promise<void> {
    const run = this.#queue.then(() => this.#sweep());
    this.#queue = run.catch(() => {});
    return run;
  }

  async #sweep(): Promise<void> {
    const { db, log } = this.#ctx;
    const waiting = await db
      .selectFrom("games")
      .leftJoin("game_records", "game_records.game_id", "games.id")
      .select("games.id")
      .where("games.status", "!=", "active")
      .where("game_records.game_id", "is", null)
      .orderBy("games.ended_at")
      .orderBy("games.id")
      .execute();
    for (const { id } of waiting) {
      if (this.#unreadable.has(id)) continue;
      try {
        await recordGame(db, id, this.#ctx.now());
      } catch (error) {
        // One game that cannot be counted must not stop the others, and
        // must not break the page that asked. It stays uncounted, so it
        // is not lost: it is tried again.
        if (error instanceof UnreadableGame) this.#unreadable.add(id);
        log.error(`Could not count game ${id}: ${String(error)}`);
      }
    }
    for (const id of await unsettledPokerTables(db)) {
      if (this.#unreadable.has(id)) continue;
      try {
        await recordPokerTable(db, id, this.#ctx.now());
      } catch (error) {
        // As for a game: the table stays unsettled and is tried again.
        if (error instanceof UnreadableTable) this.#unreadable.add(id);
        log.error(`Could not settle poker table ${id}: ${String(error)}`);
      }
    }
  }
}
