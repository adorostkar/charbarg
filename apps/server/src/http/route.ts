import type { Endpoint } from "@charbarg/protocol";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { UserRow } from "../db/schema.ts";
import { ApiFailure } from "../errors.ts";
import type { RateLimiter } from "../util/rate-limit.ts";

declare module "fastify" {
  interface FastifyRequest {
    /** The user of the login cookie, or `null`. */
    user: UserRow | null;
    /** The value of the login cookie, if it is a live login. */
    sessionToken: string | null;
  }
}

/**
 * Who may call a route.
 * - `public`: everyone, with or without a login.
 * - `user`: every logged-in person, guests too.
 * - `member`: the admin and members. Not guests.
 * - `admin`: only the admin.
 */
export type Access = "public" | "user" | "member" | "admin";

export interface Call<E extends Endpoint, A extends Access> {
  /** The checked body, or `null` if the call has none. */
  body: E["request"] extends z.ZodType ? z.output<E["request"]> : null;
  user: A extends "public" ? UserRow | null : UserRow;
  /** The ids in the path. */
  params: Record<string, string>;
  request: FastifyRequest;
  reply: FastifyReply;
}

/**
 * Add one call of the protocol to the app. The body is checked on the way
 * in and the reply on the way out, so the server cannot send a shape the
 * web app does not expect, or a field that should stay inside.
 */
export function route<E extends Endpoint, A extends Access>(
  app: FastifyInstance,
  endpoint: E,
  access: A,
  handler: (call: Call<E, A>) => Promise<z.input<E["response"]>>,
): void {
  app.route({
    method: endpoint.method,
    url: endpoint.path,
    handler: async (request, reply) => {
      const user = request.user;
      if (access !== "public") {
        if (!user) throw new ApiFailure("unauthorized", "Log in first");
        if (access === "member" && user.role === "guest") {
          throw new ApiFailure("forbidden", "Not for guests");
        }
        if (access === "admin" && user.role !== "admin") {
          throw new ApiFailure("forbidden", "Only for the admin");
        }
      }
      let body: unknown = null;
      if (endpoint.request) {
        const parsed = endpoint.request.safeParse(request.body ?? {});
        if (!parsed.success) {
          throw new ApiFailure("bad_request", z.prettifyError(parsed.error));
        }
        body = parsed.data;
      }
      const result = await handler({
        body,
        user,
        params: request.params as Record<string, string>,
        request,
        reply,
      } as Call<E, A>);
      return endpoint.response.parse(result);
    },
  });
}

/** Count one try. Throws `rate_limited` if there were too many. */
export function limit(limiter: RateLimiter, key: string): void {
  if (!limiter.allow(key)) {
    throw new ApiFailure("rate_limited", "Too many tries. Try again later.");
  }
}
