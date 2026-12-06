import type { InvitedMessage, TableInfo } from "@charbarg/protocol";
import { afterEach, describe, expect, test } from "vitest";
import {
  clearInvited,
  dropInvited,
  INVITE_NOTES_KEPT,
  sawTable,
  sawTables,
  takeInvited,
  useInvited,
} from "../../src/api/invited.ts";
import { act, renderHook } from "@testing-library/react";
import { sampleTables } from "../../src/sample/lobby.ts";

const tables = sampleTables("en");
/** A table where I do not sit, by its id. */
const table = (id: string): TableInfo => {
  const one = tables.find((each) => each.id === id)!;
  return { ...one, you: { ...one.you, seat: null } };
};
const seatedAt = (id: string): TableInfo => {
  const one = table(id);
  return { ...one, you: { ...one.you, seat: 1 } };
};
const invite = (id: string, at: number, by = "Omid"): InvitedMessage => ({
  type: "invited",
  table: table(id),
  by: { id: by.toLowerCase(), name: by },
  at,
});
/** What the store holds now, as a page reads it. */
const now = () => {
  const { result } = renderHook(() => useInvited());
  return {
    notes: result.current.notes.map((note) => `${note.table.id}@${note.at}`),
    seatedAt: result.current.seatedAt,
  };
};

afterEach(clearInvited);

describe("the invites that came in", () => {
  test("the same invite on two sockets is one note", () => {
    takeInvited(invite("t2", 100));
    takeInvited(invite("t2", 100));
    expect(now().notes).toEqual(["t2@100"]);
  });

  test("a new invite to the same table takes the place of the old note, an older one does not", () => {
    takeInvited(invite("t2", 100));
    takeInvited(invite("t2", 900, "Leila"));
    takeInvited(invite("t2", 500));
    const { result } = renderHook(() => useInvited());
    expect(result.current.notes).toHaveLength(1);
    expect(result.current.notes[0]).toMatchObject({
      at: 900,
      by: { name: "Leila" },
    });
  });

  test("the newest note is first, and only a few are kept", () => {
    for (const [index, id] of ["t2", "t3", "t4", "t5"].entries()) {
      takeInvited(invite(id, 100 + index));
    }
    expect(now().notes).toEqual(["t5@103", "t4@102", "t3@101"]);
    expect(now().notes).toHaveLength(INVITE_NOTES_KEPT);
  });

  test("a note is put away by its table", () => {
    takeInvited(invite("t2", 100));
    takeInvited(invite("t3", 101));
    dropInvited("t2");
    expect(now().notes).toEqual(["t3@101"]);
  });

  test("a page hears about a note without asking again", () => {
    const { result } = renderHook(() => useInvited());
    expect(result.current.notes).toEqual([]);
    act(() => takeInvited(invite("t2", 100)));
    expect(result.current.notes).toHaveLength(1);
  });
});

describe("the table where I sit", () => {
  test("the list of the lobby says where I sit, and that I sit nowhere", () => {
    sawTables([table("t2"), seatedAt("t3")]);
    expect(now().seatedAt).toBe("t3");
    sawTables([table("t2"), table("t3")]);
    expect(now().seatedAt).toBeNull();
  });

  test("a table says that I sit at it, and that I left it", () => {
    sawTable(seatedAt("t3"));
    expect(now().seatedAt).toBe("t3");
    // Another table that I only watch does not change it.
    sawTable(table("t2"));
    expect(now().seatedAt).toBe("t3");
    sawTable(table("t3"));
    expect(now().seatedAt).toBeNull();
  });

  test("when I sit down at the table of a note, here or in another tab, the note goes", () => {
    takeInvited(invite("t2", 100));
    takeInvited(invite("t3", 101));
    sawTable(seatedAt("t2"));
    expect(now().notes).toEqual(["t3@101"]);
    sawTables([seatedAt("t3")]);
    expect(now().notes).toEqual([]);
  });

  test("signing out forgets everything", () => {
    takeInvited(invite("t2", 100));
    sawTable(seatedAt("t3"));
    clearInvited();
    expect(now()).toEqual({ notes: [], seatedAt: null });
  });
});
