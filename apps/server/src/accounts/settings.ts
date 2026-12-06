import type { AdminSettings } from "@charbarg/protocol";
import type { Db } from "../db/schema.ts";

/**
 * The settings of the site before the admin changes them.
 *
 * A setting is stored only when the admin saves it. Until then the
 * value here holds, also on a site that runs already: a change of a
 * default reaches every site whose admin never set that value.
 */
export const DEFAULT_SETTINGS: AdminSettings = {
  currency: "EUR",
  inviteLimit: 2,
};

/** The settings of the site. Each one is a row with a JSON value. */
export async function getSettings(db: Db): Promise<AdminSettings> {
  const rows = await db.selectFrom("settings").selectAll().execute();
  const stored = Object.fromEntries(
    rows.map((row) => [row.key, JSON.parse(row.value) as unknown]),
  );
  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function updateSettings(
  db: Db,
  changes: Partial<AdminSettings>,
): Promise<AdminSettings> {
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) continue;
    const json = JSON.stringify(value);
    await db
      .insertInto("settings")
      .values({ key, value: json })
      .onConflict((conflict) =>
        conflict.column("key").doUpdateSet({ value: json }),
      )
      .execute();
  }
  return getSettings(db);
}

/** How many decimals a currency has: 2 for EUR, 0 for JPY. */
export function currencyDecimals(code: string): number {
  return (
    new Intl.NumberFormat("en", {
      style: "currency",
      currency: code,
    }).resolvedOptions().maximumFractionDigits ?? 2
  );
}
