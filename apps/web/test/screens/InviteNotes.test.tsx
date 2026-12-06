import type { TableInfo } from "@charbarg/protocol";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { InviteNote } from "../../src/api/invited.ts";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import type { Lang } from "../../src/i18n/format.ts";
import { sampleTables } from "../../src/sample/lobby.ts";
import {
  INVITE_NOTE_MS,
  INVITE_NOTE_READ_MS,
  inviteNoteKind,
  InviteNotes,
} from "../../src/screens/shell/InviteNotes.tsx";
import { Sheet } from "../../src/ui/Sheet.tsx";

const euro = { code: "EUR", decimals: 2 };
/** "Quick Hokm" of Omid: two seats are free. */
const quick = sampleTables("en").find((table) => table.id === "t2")!;
const tableOf = (
  canSit: boolean,
  more: Partial<TableInfo> = {},
): TableInfo => ({
  ...quick,
  ...more,
  you: { ...quick.you, seat: null, canSit },
});
const note = (table: TableInfo, at = 100): InviteNote => ({
  table,
  by: { id: "omid", name: "Omid" },
  at,
});

function show(
  notes: InviteNote[],
  where: { seatedAt?: string | null; hereId?: string | null } = {},
  lang: Lang = "en",
) {
  const on = { onSit: vi.fn(), onSee: vi.fn(), onClose: vi.fn() };
  const view = (list: InviteNote[]) => (
    <I18nProvider currency={euro} lang={lang}>
      <InviteNotes
        notes={list}
        seatedAt={where.seatedAt ?? null}
        hereId={where.hereId ?? null}
        {...on}
      />
    </I18nProvider>
  );
  const { rerender } = render(view(notes));
  return { ...on, again: (list: InviteNote[]) => rerender(view(list)) };
}
const buttons = () =>
  screen.getAllByRole("button").map((button) => button.textContent);
const texts = () =>
  [...document.querySelectorAll(".invite-note__text")].map(
    (text) => text.textContent,
  );

afterEach(() => vi.useRealTimers());

describe("what a note offers", () => {
  test("a seat is free for me: sit down", async () => {
    const mine = note(tableOf(true));
    const on = show([mine]);
    expect(texts()).toEqual([
      "Omid invites you to the Hokm table “Quick Hokm”.",
    ]);
    expect(buttons()).toEqual(["Sit down", "Not now"]);
    await userEvent.click(screen.getByRole("button", { name: "Sit down" }));
    expect(on.onSit).toHaveBeenCalledExactlyOnceWith(mine);
    await userEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(on.onClose).toHaveBeenCalledExactlyOnceWith(mine);
  });

  test("I sit at another table, and I am in the lobby: a look at the table, and why I cannot sit", async () => {
    const mine = note(tableOf(false));
    const on = show([mine], { seatedAt: "t1" });
    expect(texts()).toEqual([
      "Omid invites you to the Hokm table “Quick Hokm”.Leave your table first.",
    ]);
    expect(buttons()).toEqual(["See the table", "Not now"]);
    await userEvent.click(
      screen.getByRole("button", { name: "See the table" }),
    );
    expect(on.onSee).toHaveBeenCalledExactlyOnceWith(mine);
  });

  test("I sit at the table on this page: no way to the other table, so my game is not left alone", () => {
    show([note(tableOf(false))], { seatedAt: "t1", hereId: "t1" });
    expect(texts()).toEqual([
      "Omid invites you to the Hokm table “Quick Hokm”.Leave your table first. The invite waits for you in the lobby.",
    ]);
    expect(buttons()).toEqual(["Close"]);
  });

  test("I only watch the table on this page: the way to the other table is there", () => {
    show([note(tableOf(true))], { seatedAt: null, hereId: "t1" });
    expect(buttons()).toEqual(["Sit down", "Not now"]);
  });

  test("the invite is for the table on this page, and no seat is free: it says so", () => {
    const full = tableOf(false, {
      seats: quick.seats.map(() => quick.seats[0]!),
    });
    show([note(full)], { hereId: full.id });
    expect(texts()).toEqual([
      "Omid invites you to the Hokm table “Quick Hokm”.All seats are taken.",
    ]);
    expect(buttons()).toEqual(["Close"]);
  });

  test("the kinds, one by one", () => {
    expect(inviteNoteKind(tableOf(true), null, null)).toBe("sit");
    expect(inviteNoteKind(tableOf(true), null, "t2")).toBe("sit");
    expect(inviteNoteKind(tableOf(false), "t1", null)).toBe("see");
    expect(inviteNoteKind(tableOf(false), "t1", "t5")).toBe("see");
    expect(inviteNoteKind(tableOf(false), "t1", "t1")).toBe("stay");
    expect(inviteNoteKind(tableOf(false), null, "t2")).toBe("here");
  });
});

describe("how long a note stays", () => {
  test("a note with something to do goes by itself after its time, not before", () => {
    vi.useFakeTimers();
    const mine = note(tableOf(true));
    const on = show([mine]);
    act(() => vi.advanceTimersByTime(INVITE_NOTE_MS - 1000));
    expect(on.onClose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1000));
    expect(on.onClose).toHaveBeenCalledExactlyOnceWith(mine);
  });

  test("a note with nothing to do but to read it goes sooner", () => {
    vi.useFakeTimers();
    const on = show([note(tableOf(false))], { seatedAt: "t1", hereId: "t1" });
    act(() => vi.advanceTimersByTime(INVITE_NOTE_READ_MS));
    expect(on.onClose).toHaveBeenCalledTimes(1);
  });

  test("while a sheet lies over the page the time does not run", () => {
    vi.useFakeTimers();
    const on = { onSit: vi.fn(), onSee: vi.fn(), onClose: vi.fn() };
    const view = (open: boolean) => (
      <I18nProvider currency={euro} lang="en">
        <InviteNotes
          notes={[note(tableOf(true))]}
          seatedAt={null}
          hereId={null}
          {...on}
        />
        <Sheet open={open} onClose={() => {}} title="Chat">
          …
        </Sheet>
      </I18nProvider>
    );
    const { rerender } = render(view(true));
    act(() => vi.advanceTimersByTime(INVITE_NOTE_MS * 2));
    expect(on.onClose).not.toHaveBeenCalled();
    // The sheet closes: now the note has its whole time.
    rerender(view(false));
    act(() => vi.advanceTimersByTime(INVITE_NOTE_MS - 1000));
    expect(on.onClose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1000));
    expect(on.onClose).toHaveBeenCalledTimes(1);
  });

  test("a new invite to the same table starts its time again", () => {
    vi.useFakeTimers();
    const on = show([note(tableOf(true), 100)]);
    act(() => vi.advanceTimersByTime(INVITE_NOTE_MS - 1000));
    on.again([note(tableOf(true), 900)]);
    act(() => vi.advanceTimersByTime(INVITE_NOTE_MS - 1000));
    expect(on.onClose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1000));
    expect(on.onClose).toHaveBeenCalledTimes(1);
  });
});

describe("the notes on a page", () => {
  test("with no note there is nothing on the page", () => {
    show([]);
    expect(document.querySelector(".invite-notes")).toBeNull();
  });

  test("two invites at once are two notes, in the order given, each with its own buttons", async () => {
    const spades = sampleTables("en").find((table) => table.id === "t4")!;
    const first = note(tableOf(true));
    const second: InviteNote = {
      table: { ...spades, you: { ...spades.you, canSit: true } },
      by: { id: "nasrin", name: "Nasrin" },
      at: 50,
    };
    const on = show([first, second]);
    expect(texts()).toEqual([
      "Omid invites you to the Hokm table “Quick Hokm”.",
      "Nasrin invites you to the Spades table “Spades after dinner”.",
    ]);
    await userEvent.click(
      screen.getAllByRole("button", { name: "Sit down" })[1]!,
    );
    expect(on.onSit).toHaveBeenCalledExactlyOnceWith(second);
    // Screen readers find them as one region, and hear a new one.
    const region = screen.getByRole("region", { name: "You are invited" });
    expect(region.getAttribute("aria-live")).toBe("polite");
  });

  test("in Persian", () => {
    const fa = sampleTables("fa").find((table) => table.id === "t2")!;
    show(
      [
        {
          table: { ...fa, you: { ...fa.you, canSit: false } },
          by: { id: "omid", name: "امید" },
          at: 1,
        },
      ],
      { seatedAt: "t1" },
      "fa",
    );
    expect(texts()).toEqual([
      "امید شما را به میز حکم «حکمِ سرپایی» دعوت می‌کند.اول باید میز خودتان را ترک کنید.",
    ]);
    expect(buttons()).toEqual(["دیدن میز", "بعداً"]);
  });
});
