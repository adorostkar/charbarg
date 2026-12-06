import type { InvitedMessage, PublicUser, TableInfo } from "@charbarg/protocol";
import { useSyncExternalStore } from "react";

/*
 * The invites that came in for me while I have the site open.
 *
 * The server sends the note of an invite once, on every socket I have
 * open at that moment: the socket of the lobby, or the socket of a
 * table. Both give it to this one place, so the note shows on whatever
 * page is open, and stays when I go to another page.
 *
 * The same place knows the table where I sit, as far as the sockets
 * said it: a note needs it to say "Leave your table first".
 */

/** One invite: the table as I see it, who invited me, and when. */
export interface InviteNote {
  table: TableInfo;
  by: PublicUser;
  at: number;
}

/** At most this many notes are kept. The oldest goes first. */
export const INVITE_NOTES_KEPT = 3;

interface Invited {
  /** The newest note first. One for each table. */
  notes: readonly InviteNote[];
  /** The table where I sit now, or `null`. */
  seatedAt: string | null;
}

let state: Invited = { notes: [], seatedAt: null };
const listeners = new Set<() => void>();

function change(next: Invited): void {
  if (next.notes === state.notes && next.seatedAt === state.seatedAt) return;
  state = next;
  for (const listener of listeners) listener();
}

const without = (notes: readonly InviteNote[], tableId: string) =>
  notes.some((note) => note.table.id === tableId)
    ? notes.filter((note) => note.table.id !== tableId)
    : notes;

/**
 * A note of the server came in. A person with several sockets gets it
 * on each: the table and the time tell one invite from the next. A new
 * invite to the same table takes the place of the old note.
 */
export function takeInvited(message: InvitedMessage): void {
  const old = state.notes.find((note) => note.table.id === message.table.id);
  if (old && old.at >= message.at) return;
  // I sit at that table already: there is nothing to tell.
  if (message.table.you.seat !== null) return;
  const note = { table: message.table, by: message.by, at: message.at };
  change({
    ...state,
    notes: [note, ...without(state.notes, note.table.id)].slice(
      0,
      INVITE_NOTES_KEPT,
    ),
  });
}

/** The note for this table is put away. */
export function dropInvited(tableId: string): void {
  change({ ...state, notes: without(state.notes, tableId) });
}

/** The lobby sent its list: it says where I sit. */
export function sawTables(tables: readonly TableInfo[]): void {
  const mine = tables.find((table) => table.you.seat !== null) ?? null;
  change({
    seatedAt: mine?.id ?? null,
    // I sat down at the table of a note, here or in another tab.
    notes: mine ? without(state.notes, mine.id) : state.notes,
  });
}

/** A table sent itself: it says if I sit at it. */
export function sawTable(table: TableInfo): void {
  if (table.you.seat !== null) {
    change({ seatedAt: table.id, notes: without(state.notes, table.id) });
  } else if (state.seatedAt === table.id) {
    change({ ...state, seatedAt: null });
  }
}

/** Forget everything: the person signed out. */
export function clearInvited(): void {
  change({ notes: [], seatedAt: null });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The notes that are open now, and the table where I sit. */
export function useInvited(): Invited {
  return useSyncExternalStore(subscribe, () => state);
}
