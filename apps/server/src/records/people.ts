import type { Person } from "@charbarg/protocol";
import type { Db } from "../db/schema.ts";

/** The people with these ids, as the records show them. */
export async function people(
  db: Db,
  ids: string[],
): Promise<Map<string, Person>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await db
    .selectFrom("users")
    .select(["id", "name", "role"])
    .where("id", "in", unique)
    .execute();
  return new Map(
    rows.map((row) => [
      row.id,
      { id: row.id, name: row.name, guest: row.role === "guest" },
    ]),
  );
}
