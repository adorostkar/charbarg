import { API } from "@charbarg/protocol";
import type { FastifyInstance } from "fastify";
import {
  checkInvite,
  createInvite,
  revokeInvite,
  signUp,
} from "../accounts/invites.ts";
import { listSentInvites, sweepInvites } from "../accounts/sent-invites.ts";
import { toMe } from "../accounts/users.ts";
import type { Context } from "../context.ts";
import type { Lobby } from "../tables/lobby.ts";
import { logIn } from "./auth-routes.ts";
import { limit, route } from "./route.ts";

export function inviteRoutes(
  app: FastifyInstance,
  ctx: Context,
  lobby: Lobby,
): void {
  route(app, API.listInvites, "member", async ({ user }) => {
    await sweepInvites(ctx);
    return listSentInvites(ctx, user);
  });

  route(app, API.createInvite, "member", async ({ body, user }) => {
    limit(ctx.limits.inviteUser, user.id);
    await sweepInvites(ctx);
    return {
      invite: await createInvite(
        ctx,
        user,
        body.email,
        body.locale ?? user.locale,
      ),
    };
  });

  route(app, API.revokeInvite, "member", async ({ user, params }) => {
    await revokeInvite(ctx, user, params.inviteId!);
    return {};
  });

  route(app, API.checkInvite, "public", ({ body, request }) => {
    limit(ctx.limits.tokenIp, request.ip);
    return checkInvite(ctx, body.token);
  });

  route(app, API.signUp, "public", async ({ body, request, reply }) => {
    limit(ctx.limits.tokenIp, request.ip);
    const user = await signUp(ctx, body);
    // A guest who becomes a member is no longer a guest of a table. A
    // seat they held as a guest is given up.
    await lobby.giveUpSeat(user.id);
    // The guest may have chosen a new name as a member. A table that
    // still knows them, such as a score sheet, shows it.
    await lobby.renamed(user);
    await logIn(ctx, reply, user.id);
    return { user: toMe(user) };
  });
}
