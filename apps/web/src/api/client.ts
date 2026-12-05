import {
  ApiError,
  fillPath,
  type Endpoint,
  type ErrorCode,
} from "@charbarg/protocol";
import type { z } from "zod";

/**
 * Why a call failed: one of the codes of the server, or `network` when
 * the server could not be reached at all.
 */
export type FailureCode = ErrorCode | "network";

/** A call that the server refused, or that did not reach the server. */
export class ApiRefusal extends Error {
  override name = "ApiRefusal";
  readonly code: FailureCode;

  constructor(code: FailureCode, message: string = code) {
    super(message);
    this.code = code;
  }
}

/** The code of anything a call may throw. A bug counts as `internal`. */
export function failureCode(error: unknown): FailureCode {
  return error instanceof ApiRefusal ? error.code : "internal";
}

/** The body a call takes: its request shape, or `null` if it has none. */
type BodyOf<E extends Endpoint> = E["request"] extends z.ZodType
  ? z.input<E["request"]>
  : null;

const listeners = new Set<() => void>();

/**
 * Be told when the server says "not logged in" to a call that needs a
 * login: the login ran out, or it was ended on another device.
 * Returns a function that stops the telling.
 */
export function onLoggedOut(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Tell everyone who listens that the server says "not logged in". */
export function tellLoggedOut(): void {
  listeners.forEach((listener) => listener());
}

/**
 * Make one call of the protocol.
 *
 *     const { user } = await call(API.login, { email, password });
 *     await call(API.leaveTable, null, { tableId });
 *
 * The reply is checked against the shape of the protocol. A failure
 * throws an `ApiRefusal` with the code of the problem.
 * The login is a cookie. The browser sends it by itself.
 */
export async function call<E extends Endpoint>(
  endpoint: E,
  body: BodyOf<E>,
  params: Record<string, string> = {},
): Promise<z.output<E["response"]>> {
  let response: Response;
  try {
    response = await fetch(fillPath(endpoint.path, params), {
      method: endpoint.method,
      credentials: "same-origin",
      headers:
        body === null ? undefined : { "Content-Type": "application/json" },
      body: body === null ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiRefusal("network");
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    // Not JSON: the answer did not come from the server of the site.
    throw new ApiRefusal(response.ok ? "internal" : "network");
  }

  if (!response.ok) {
    const failure = ApiError.safeParse(json);
    const code = failure.success ? failure.data.error.code : "internal";
    if (code === "unauthorized") tellLoggedOut();
    throw new ApiRefusal(
      code,
      failure.success ? failure.data.error.message : undefined,
    );
  }

  const parsed = endpoint.response.safeParse(json);
  if (!parsed.success) {
    throw new ApiRefusal("internal", "The reply has an unknown shape");
  }
  return parsed.data as z.output<E["response"]>;
}
