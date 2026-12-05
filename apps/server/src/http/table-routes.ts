import { API } from "@charbarg/protocol";
import type { FastifyInstance } from "fastify";
import { toMe } from "../accounts/users.ts";
import type { Context } from "../context.ts";
import {
  checkGuestInvite,
  inviteToTable,
  joinAsGuest,
} from "../tables/invites.ts";
import type { Lobby } from "../tables/lobby.ts";
import { logIn } from "./auth-routes.ts";
import { limit, route } from "./route.ts";

export function tableRoutes(
  app: FastifyInstance,
  ctx: Context,
  lobby: Lobby,
): void {
  route(app, API.listTables, "user", async ({ user }) => ({
    tables: lobby.list(user),
  }));

  route(app, API.createTable, "member", async ({ body, user }) => {
    const table = await lobby.create(user, body);
    return { table: table.info(user) };
  });

  route(app, API.getTable, "user", async ({ user, params }) => ({
    table: lobby.find(user, params.tableId!).info(user),
  }));

  route(app, API.sitDown, "user", async ({ body, user, params }) => {
    const table = lobby.find(user, params.tableId!);
    await table.sit(user, body.seat);
    return { table: table.info(user) };
  });

  route(app, API.leaveTable, "user", async ({ user, params }) => {
    await lobby.find(user, params.tableId!).leave(user.id);
    return {};
  });

  route(app, API.startGame, "user", async ({ user, params }) => {
    await lobby.find(user, params.tableId!).start(user);
    return {};
  });

  route(app, API.inviteToTable, "member", async ({ body, user, params }) => {
    const table = lobby.find(user, params.tableId!);
    limit(ctx.limits.inviteUser, user.id);
    await inviteToTable(ctx, table, user, body.email, body.locale);
    return {};
  });

  route(app, API.checkGuestInvite, "public", ({ body, request }) => {
    limit(ctx.limits.tokenIp, request.ip);
    return checkGuestInvite(ctx, lobby, body.token);
  });

  route(app, API.joinAsGuest, "public", async ({ body, request, reply }) => {
    limit(ctx.limits.tokenIp, request.ip);
    const guest = await joinAsGuest(ctx, lobby, body);
    await logIn(ctx, reply, guest.id);
    return { user: toMe(guest) };
  });
}
