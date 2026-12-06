import { API } from "@charbarg/protocol";
import type { FastifyInstance } from "fastify";
import { sweepInvites } from "../accounts/sent-invites.ts";
import { toMe } from "../accounts/users.ts";
import type { Context } from "../context.ts";
import { askHostForInvite, guestWhoAsks } from "../tables/asks.ts";
import {
  checkGuestInvite,
  inviteToTable,
  joinAsGuest,
} from "../tables/invites.ts";
import { ApiFailure } from "../errors.ts";
import { inviteMembers, listTablePeople } from "../tables/member-invites.ts";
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

  route(app, API.buyIn, "user", async ({ user, params }) => {
    const table = lobby.find(user, params.tableId!);
    await table.buyIn(user);
    return { table: table.info(user) };
  });
  route(app, API.addBot, "member", async ({ body, user, params }) => {
    const table = lobby.find(user, params.tableId!);
    await table.addBot(user, body.seat);
    return { table: table.info(user) };
  });
  route(app, API.removeBot, "member", async ({ user, params }) => {
    const table = lobby.find(user, params.tableId!);
    const seat = Number(params.seat);
    if (!Number.isInteger(seat) || seat < 0) {
      throw new ApiFailure("bad_request", "This table has no such seat");
    }
    await table.removeBot(user, seat);
    return { table: table.info(user) };
  });
  route(app, API.swapSeats, "member", async ({ body, user, params }) => {
    const table = lobby.find(user, params.tableId!);
    await table.swapSeats(user, body.a, body.b);
    return { table: table.info(user) };
  });
  route(app, API.shuffleSeats, "member", async ({ user, params }) => {
    const table = lobby.find(user, params.tableId!);
    await table.shuffleSeats(user);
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
    await sweepInvites(ctx);
    await inviteToTable(ctx, table, user, body.email, body.locale);
    return {};
  });

  route(app, API.listTablePeople, "member", async ({ user, params }) => {
    const table = lobby.find(user, params.tableId!);
    return { people: await listTablePeople(ctx, lobby, table, user) };
  });

  route(app, API.inviteMembers, "member", async ({ body, user, params }) => {
    const table = lobby.find(user, params.tableId!);
    await sweepInvites(ctx);
    return inviteMembers(ctx, lobby, table, user, body.userIds);
  });

  route(app, API.checkGuestInvite, "public", ({ body, request }) => {
    limit(ctx.limits.tokenIp, request.ip);
    return checkGuestInvite(ctx, lobby, body.token);
  });

  route(app, API.askHostForInvite, "public", async ({ request }) => {
    limit(ctx.limits.askIp, request.ip);
    return askHostForInvite(ctx, await guestWhoAsks(ctx, request));
  });

  route(app, API.joinAsGuest, "public", async ({ body, request, reply }) => {
    limit(ctx.limits.tokenIp, request.ip);
    const guest = await joinAsGuest(ctx, lobby, body);
    // A guest who comes in again may have a new name, and may still
    // have a seat at this table from the earlier visit.
    await lobby.renamed(guest);
    await logIn(ctx, reply, guest.id);
    return { user: toMe(guest) };
  });
}
