import { createHmac, timingSafeEqual } from "node:crypto";

/*
 * The server and the voice service prove who they are to each other
 * with signed tokens (JWT, signed with HMAC-SHA256 and the secret that
 * the two share). These few lines are all of it, so the server needs no
 * package for it.
 */

const HEADER = Buffer.from(
  JSON.stringify({ alg: "HS256", typ: "JWT" }),
).toString("base64url");

function sign(text: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(text).digest();
}

/** Make a token that holds `claims`. */
export function signToken(
  claims: Record<string, unknown>,
  secret: string,
): string {
  const body = `${HEADER}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}`;
  return `${body}.${sign(body, secret).toString("base64url")}`;
}

/**
 * The claims of a token, or `null` if it is not one of ours: not signed
 * with the secret, signed in another way, too old, or not good yet.
 * `nowMs` is the clock of the server.
 */
export function readToken(
  token: string,
  secret: string,
  nowMs: number,
): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts as [string, string, string];
  const given = Buffer.from(signature, "base64url");
  const wanted = sign(`${header}.${payload}`, secret);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
    return null;
  }
  let head: unknown;
  let claims: unknown;
  try {
    head = JSON.parse(Buffer.from(header, "base64url").toString());
    claims = JSON.parse(Buffer.from(payload, "base64url").toString());
  } catch {
    return null;
  }
  // Only the one way of signing that this file makes. A token that
  // names another way is refused, whatever its signature.
  if ((head as { alg?: unknown } | null)?.alg !== "HS256") return null;
  if (typeof claims !== "object" || claims === null) return null;
  const { exp, nbf } = claims as { exp?: unknown; nbf?: unknown };
  const now = nowMs / 1000;
  // A token with no end is not one of ours.
  if (typeof exp !== "number" || now >= exp) return null;
  if (nbf !== undefined && (typeof nbf !== "number" || now < nbf)) return null;
  return claims as Record<string, unknown>;
}
