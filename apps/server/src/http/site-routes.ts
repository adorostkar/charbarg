import { API } from "@charbarg/protocol";
import type { FastifyInstance } from "fastify";
import {
  currencyDecimals,
  getSettings,
  updateSettings,
} from "../accounts/settings.ts";
import { renewInvites, setInviteLimit } from "../accounts/invite-allowance.ts";
import { listMembers, memberOf } from "../accounts/users.ts";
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

  route(app, API.renewMemberInvites, "admin", async ({ user, params }) => {
    await renewInvites(ctx, user, params.userId!);
    return { member: await memberOf(ctx, params.userId!) };
  });

  route(app, API.updateMember, "admin", async ({ body, user, params }) => {
    await setInviteLimit(ctx, user, params.userId!, body.inviteLimit);
    return { member: await memberOf(ctx, params.userId!) };
  });
}
