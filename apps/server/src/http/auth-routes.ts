import { API } from "@charbarg/protocol";
import type { FastifyInstance, FastifyReply } from "fastify";
import { changePassword } from "../accounts/password-change.ts";
import {
  checkPasswordReset,
  requestPasswordReset,
  resetPassword,
} from "../accounts/password-reset.ts";
import {
  countOtherSessions,
  createSession,
  endOtherSessions,
  endSession,
  SESSION_COOKIE,
} from "../accounts/sessions.ts";
import { checkLogin, toMe, updateUser } from "../accounts/users.ts";
import type { Context } from "../context.ts";
import type { Lobby } from "../tables/lobby.ts";
import { loginKey } from "../util/rate-limit.ts";
import { limit, route } from "./route.ts";

/** Put the login cookie on a reply. */
export function setSessionCookie(
  ctx: Context,
  reply: FastifyReply,
  token: string,
): void {
  reply.setCookie(SESSION_COOKIE, token, {
    path: "/",
    // Page scripts cannot read it.
    httpOnly: true,
    // Other sites cannot use it for requests that change something.
    sameSite: "lax",
    secure: ctx.config.https,
    maxAge: ctx.config.sessionDays * 24 * 60 * 60,
  });
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { path: "/" });
}

/** Log this browser in as a user. */
export async function logIn(
  ctx: Context,
  reply: FastifyReply,
  userId: string,
): Promise<void> {
  setSessionCookie(ctx, reply, await createSession(ctx, userId));
}

export function authRoutes(
  app: FastifyInstance,
  ctx: Context,
  lobby: Lobby,
): void {
  route(app, API.getSession, "public", async ({ user }) => ({
    user: user ? toMe(user) : null,
  }));

  route(app, API.login, "public", async ({ body, request, reply }) => {
    // In this order. An address that is locked for an account is
    // stopped at the second line, so it adds no more to the count of
    // the account for everyone.
    limit(ctx.limits.loginIp, request.ip);
    limit(ctx.limits.loginEmailIp, loginKey(body.email, request.ip));
    limit(ctx.limits.loginEmail, body.email);
    const user = await checkLogin(ctx, body.email, body.password);
    ctx.limits.loginEmailIp.forget(loginKey(body.email, request.ip));
    ctx.limits.loginEmail.forget(body.email);
    await logIn(ctx, reply, user.id);
    return { user: toMe(user) };
  });

  route(app, API.logout, "public", async ({ request, reply }) => {
    if (request.sessionToken) await endSession(ctx, request.sessionToken);
    clearSessionCookie(reply);
    return {};
  });

  route(app, API.forgotPassword, "public", async ({ body, request }) => {
    limit(ctx.limits.forgotIp, request.ip);
    // Over the limit for this account: say nothing and send nothing, so
    // nobody can fill a mailbox.
    if (ctx.limits.forgotEmail.allow(body.email)) {
      // The reply does not wait for the lookup, the database or the mail.
      // It is the same, and as fast, for a known and an unknown email.
      ctx.later("password reset", () => requestPasswordReset(ctx, body.email));
    }
    return {};
  });

  route(app, API.checkPasswordReset, "public", ({ body, request }) => {
    limit(ctx.limits.tokenIp, request.ip);
    return checkPasswordReset(ctx, body.token);
  });

  route(app, API.resetPassword, "public", async ({ body, request }) => {
    limit(ctx.limits.tokenIp, request.ip);
    const { email } = await resetPassword(ctx, body.token, body.password);
    // The owner proved who they are. Lift a lock from wrong logins.
    if (email) {
      ctx.limits.loginEmailIp.forgetAll(loginKey(email, ""));
      ctx.limits.loginEmail.forget(email);
    }
    return {};
  });

  route(app, API.changePassword, "member", async ({ body, user, request }) => {
    await changePassword(ctx, user, request.sessionToken!, body);
    return {};
  });

  route(app, API.getOtherLogins, "user", async ({ user, request }) => ({
    others: await countOtherSessions(ctx, user.id, request.sessionToken!),
  }));

  route(app, API.endOtherLogins, "user", async ({ user, request }) => {
    const token = request.sessionToken!;
    await endOtherSessions(ctx.db, user.id, token);
    // The sockets of those logins end with them.
    ctx.sockets.endOthers(user.id, token);
    return { others: await countOtherSessions(ctx, user.id, token) };
  });

  route(app, API.updateMe, "user", async ({ body, user }) => {
    const next = await updateUser(ctx.db, user, body);
    // A new name shows at once at every table that knows the person.
    if (next.name !== user.name) await lobby.renamed(next);
    return { user: toMe(next) };
  });
}
