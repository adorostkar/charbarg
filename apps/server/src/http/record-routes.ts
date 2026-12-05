import { API } from "@charbarg/protocol";
import type { FastifyInstance } from "fastify";
import type { Context } from "../context.ts";
import {
  getAccount,
  getGameAccounts,
  listAccounts,
  markPaid,
} from "../records/accounts.ts";
import { listHistory } from "../records/history.ts";
import type { Records } from "../records/record.ts";
import { route } from "./route.ts";

/**
 * Who owes whom, and the game history. Every call first counts the games that ended since the
 * last look, so what it gives is up to date.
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

  route(app, API.getHistory, "user", async ({ user }) => {
    await records.catchUp();
    return listHistory(ctx.db, user, null);
  });

  route(app, API.getHistoryBefore, "user", async ({ user, params }) => {
    await records.catchUp();
    return listHistory(ctx.db, user, params.before!);
  });
}
