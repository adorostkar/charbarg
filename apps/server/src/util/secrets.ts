import { createHash, randomBytes } from "node:crypto";

/** A new id for a row. Random, short and safe in a web address. */
export function newId(): string {
  return randomBytes(12).toString("base64url");
}

/**
 * A new secret for a login cookie or a link in an email. It has 256 random
 * bits, so nobody can guess it.
 */
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * What the database keeps in place of a token. Someone who reads the
 * database cannot turn it back into a working cookie or link.
 */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
