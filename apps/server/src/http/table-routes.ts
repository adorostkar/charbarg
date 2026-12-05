import { API } from "@charbarg/protocol";
import type { FastifyInstance } from "fastify";
import type { Lobby } from "../tables/lobby.ts";
import { route } from "./route.ts";

export function tableRoutes(app: FastifyInstance, lobby: Lobby): void {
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
}
