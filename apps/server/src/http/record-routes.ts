import { API, LeaderboardFilter } from "@charbarg/protocol";
import type { FastifyInstance } from "fastify";
import type { Context } from "../context.ts";
import { ApiFailure } from "../errors.ts";
import {
  getAccount,
  getGameAccounts,
  listAccounts,
  markPaid,
} from "../records/accounts.ts";
import { listHistory } from "../records/history.ts";
import { getTableAccounts } from "../records/poker-table.ts";
import type { Records } from "../records/record.ts";
import { getLeaderboard, getStats } from "../records/stats.ts";
import { route } from "./route.ts";

/**
 * Who owes whom, the game history, the stats and the leaderboard. Every
 * call first counts the games that ended since the last look, so what it
 * gives is up to date.
 */
export function recordRoutes(
  app: FastifyInstance,
  ctx: Context,
  records: Records,
): void {
  route(app, API.getAccounts, "user", async ({ user }) => {
    await records.catchUp();
    return listAccounts(ctx.db, user);
  });

  route(app, API.getAccount, "user", async ({ user, params }) => {
    await records.catchUp();
    return getAccount(ctx.db, user, params.userId!);
  });

  route(app, API.markPaid, "user", async ({ body, user, params }) => {
    await records.catchUp();
    return markPaid(ctx, user, params.userId!, body.amount);
  });

  route(app, API.getGameAccounts, "user", async ({ user, params }) => {
    await records.catchUp();
    return getGameAccounts(ctx.db, user, params.gameId!);
  });

  route(app, API.getTableAccounts, "user", async ({ user, params }) => {
    await records.catchUp();
    return getTableAccounts(ctx.db, user, params.tableId!);
  });

  route(app, API.getHistory, "user", async ({ user }) => {
    await records.catchUp();
    return listHistory(ctx.db, user, null);
  });

  route(app, API.getHistoryBefore, "user", async ({ user, params }) => {
    await records.catchUp();
    return listHistory(ctx.db, user, params.before!);
  });

  route(app, API.getStats, "user", async ({ user }) => {
    await records.catchUp();
    return getStats(ctx.db, user);
  });

  route(app, API.getLeaderboard, "member", async ({ user, params }) => {
    const game = LeaderboardFilter.safeParse(params.game);
    if (!game.success) {
      throw new ApiFailure("bad_request", "This game has no leaderboard");
    }
    await records.catchUp();
    return getLeaderboard(ctx.db, user, game.data);
  });
}
