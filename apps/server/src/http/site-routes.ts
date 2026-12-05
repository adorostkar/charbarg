import { API } from "@charbarg/protocol";
import type { FastifyInstance } from "fastify";
import {
  currencyDecimals,
  getSettings,
  updateSettings,
} from "../accounts/settings.ts";
import { listMembers } from "../accounts/users.ts";
import type { Context } from "../context.ts";
import type { GameRegistry } from "../tables/registry.ts";
import { route } from "./route.ts";

export function siteRoutes(
  app: FastifyInstance,
  ctx: Context,
  games: GameRegistry,
): void {
  route(app, API.getSite, "user", async () => {
    const { currency } = await getSettings(ctx.db);
    return {
      currency: { code: currency, decimals: currencyDecimals(currency) },
      games: games.ids(),
      voice: ctx.config.voice !== null,
      seatGraceSeconds: ctx.config.seatGraceSeconds,
      idleTurnSeconds: ctx.config.idleTurnSeconds,
    };
  });

  route(app, API.getAdminSettings, "admin", () => getSettings(ctx.db));

  route(app, API.updateAdminSettings, "admin", ({ body }) =>
    updateSettings(ctx.db, body),
  );

  route(app, API.listMembers, "admin", async () => ({
    members: await listMembers(ctx),
  }));
}
