import { API } from "@charbarg/protocol";
import type { FastifyInstance } from "fastify";
import {
  checkInvite,
  createInvite,
  listInvites,
  revokeInvite,
  signUp,
} from "../accounts/invites.ts";
import { toMe } from "../accounts/users.ts";
import type { Context } from "../context.ts";
import { logIn } from "./auth-routes.ts";
import { limit, route } from "./route.ts";

export function inviteRoutes(app: FastifyInstance, ctx: Context): void {
  route(app, API.listInvites, "member", ({ user }) => listInvites(ctx, user));

  route(app, API.createInvite, "member", async ({ body, user }) => {
    limit(ctx.limits.inviteUser, user.id);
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
    await logIn(ctx, reply, user.id);
    return { user: toMe(user) };
  });
}
