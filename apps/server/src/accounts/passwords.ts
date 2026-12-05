import { argon2, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const argon2Async = promisify(argon2);

/** Argon2id with the settings OWASP advises: 19 MiB, 2 passes, 1 lane. */
const MEMORY_KIB = 19_456;
const PASSES = 2;
const PARALLELISM = 1;
const TAG_LENGTH = 32;

function derive(
  password: string,
  salt: Buffer,
  memory: number,
  passes: number,
  parallelism: number,
  tagLength: number,
): Promise<Buffer> {
  return argon2Async("argon2id", {
    // The same password must give the same bytes on every keyboard.
    message: Buffer.from(password.normalize("NFKC"), "utf8"),
    nonce: salt,
    memory,
    passes,
    parallelism,
    tagLength,
  });
}

/**
 * Turn a password into the text the database keeps. The text holds the
 * settings and the salt, in the usual Argon2 form, so the settings can
 * change later and old passwords still work.
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await derive(
    password,
    salt,
    MEMORY_KIB,
    PASSES,
    PARALLELISM,
    TAG_LENGTH,
  );
  const b64 = (bytes: Buffer) => bytes.toString("base64").replace(/=+$/, "");
  return `$argon2id$v=19$m=${MEMORY_KIB},t=${PASSES},p=${PARALLELISM}$${b64(salt)}$${b64(hash)}`;
}

const STORED = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([^$]+)\$([^$]+)$/;

/** Does this password belong to this stored text? */
export async function verifyPassword(
  stored: string,
  password: string,
): Promise<boolean> {
  const match = STORED.exec(stored);
  if (!match) return false;
  const salt = Buffer.from(match[4]!, "base64");
  const expected = Buffer.from(match[5]!, "base64");
  const actual = await derive(
    password,
    salt,
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    expected.length,
  );
  return timingSafeEqual(actual, expected);
}

/**
 * Do the work of a password check with no account behind it. A login for
 * an unknown email then takes as long as one for a known email.
 */
let decoy: Promise<string> | undefined;
export async function verifyDecoy(password: string): Promise<void> {
  decoy ??= hashPassword("not a real password");
  await verifyPassword(await decoy, password);
}
