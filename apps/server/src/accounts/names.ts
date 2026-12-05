import type { Db } from "../db/schema.ts";
import { ApiFailure } from "../errors.ts";

/** ي and ى of an Arabic keyboard, and ك: the same letters as ی and ک. */
const SAME_LETTERS: Record<string, string> = {
  "\u064A": "\u06CC",
  "\u0649": "\u06CC",
  "\u0643": "\u06A9",
};

/**
 * What a name is compared by. Two names with the same key are the same
 * name for the people who read them:
 *
 * - Capital and small letters are the same.
 * - Forms of one character are the same: wide letters, joined forms of
 *   Arabic letters, a letter with its mark as one sign or as two.
 * - The yeh and the kaf of an Arabic keyboard (ي, ى, ك) are the Persian
 *   ones (ی, ک). Arabic-Indic and Persian digits are the digits 0 to 9.
 * - What is not seen, or hardly, does not count: the joiner of Persian
 *   and every other sign with no width, the short vowel marks of Arabic,
 *   the stroke that makes a word longer (tatweel).
 * - Any run of spaces is one space.
 *
 * Other letters stay as they are: ه and ة, ا and أ, e and é are not the
 * same, and a Latin letter is not the Cyrillic one that looks like it.
 */
export function nameKey(name: string): string {
  return name
    .normalize("NFKC")
    .replace(/\p{Cf}/gu, "")
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, "")
    .replace(/[\u064A\u0649\u0643]/g, (letter) => SAME_LETTERS[letter]!)
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))
    .toLowerCase()
    .normalize("NFKC")
    .replace(/\s+/gu, " ")
    .trim();
}

/**
 * Refuse a name that another person has: a member, or a guest whose
 * table is open. `self` is the person who asks, if they have a row: their
 * own name does not stand in their way.
 *
 * Call it inside `checkThenWrite`, before the name is written, so that
 * two people who ask for one name at the same moment do not both get it.
 *
 * The names are compared here and not by the database: the rules of
 * `nameKey` are more than a database can do the same way in SQLite and
 * in PostgreSQL. The site has few people, so reading them all is cheap.
 */
export async function refuseTakenName(
  trx: Db,
  name: string,
  self: string | null,
): Promise<void> {
  const key = nameKey(name);
  const people = await trx
    .selectFrom("users")
    .leftJoin("tables", "tables.id", "users.guest_table_id")
    .select(["users.id", "users.name", "users.role", "tables.status"])
    .execute();
  const taken = people.some(
    (person) =>
      person.id !== self &&
      // A guest has a name only while their table is open.
      (person.role !== "guest" ||
        (person.status !== null && person.status !== "closed")) &&
      nameKey(person.name) === key,
  );
  if (taken) throw new ApiFailure("name_taken", "Another person has this name");
}
