import type { TableInfo } from "@charbarg/protocol";
import type { InviteNote } from "../api/invited.ts";
import type { Lang } from "../i18n/format.ts";
import { sampleTables } from "./lobby.ts";
import { samplePeople, type SampleId } from "./people.ts";

/*
 * Invites that came in for me, for the sample pages: the note at the
 * top of a page, and the table that is marked in the lobby. The real
 * site gets both from the server.
 */

/** A sample table that someone invited me to, a minute ago. */
export function sampleInvitedTable(
  lang: Lang,
  now: number,
  tableId: string,
  by: SampleId,
  /** Can I sit down there now? Not while I sit at another table. */
  canSit: boolean,
): TableInfo {
  const table = sampleTables(lang).find((one) => one.id === tableId)!;
  return {
    ...table,
    you: {
      ...table.you,
      canSit,
      invited: { by: samplePeople(lang)[by], at: now - 60_000 },
    },
  };
}

/** The note of the invite to a table that is marked as invited. */
export function sampleInviteNote(table: TableInfo): InviteNote {
  const { invited } = table.you;
  if (!invited) throw new Error("this sample table has no invite");
  return { table, by: invited.by, at: invited.at };
}

/** The sample tables, with the invited ones in the place of their twins. */
export function withInvited(
  tables: readonly TableInfo[],
  invited: readonly TableInfo[],
): TableInfo[] {
  return tables.map(
    (table) => invited.find((one) => one.id === table.id) ?? table,
  );
}
