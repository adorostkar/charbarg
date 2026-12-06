import type { SeatInfo, TableInfo } from "@charbarg/protocol";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ApiRefusal } from "../../src/api/client.ts";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import type { Lang } from "../../src/i18n/format.ts";
import { LayoutProvider } from "../../src/layout/LayoutMode.tsx";
import { sampleWaitingTable } from "../../src/sample/charbarg/tables.ts";
import { sampleChat } from "../../src/sample/hokm.ts";
import { sampleMe } from "../../src/sample/people.ts";
import { SAMPLE_SITE } from "../../src/sample/site.ts";
import {
  sampleTableFull,
  sampleTableWaiting,
} from "../../src/sample/table.tsx";
import {
  pairsKey,
  partnerOf,
  seatsArranged,
  sidesOf,
  type ArrangeSeats,
} from "../../src/screens/table/arrange.ts";
import { HokmTableScreen } from "../../src/screens/table/HokmTableScreen.tsx";
import { TOAST_MS, ToastProvider } from "../../src/ui/Toast.tsx";

type Props = Parameters<typeof HokmTableScreen>[0];

/** My own Hokm table: Ali (me, the host), Babak, Shirin, Mina. */
const full = sampleTableFull("en");
const host = (table: TableInfo): TableInfo => ({
  ...table,
  you: { ...table.you, canArrange: true },
});
/** The same table with two seats in each other's place. */
const swapped = (table: TableInfo, a: number, b: number): TableInfo => {
  const seats = table.seats.map((seat, at) =>
    at === a ? table.seats[b]! : at === b ? table.seats[a]! : seat,
  );
  const mine = seats.findIndex(
    (seat) => seat.kind === "person" && seat.user.id === "ali",
  );
  return {
    ...table,
    seats,
    you: { ...table.you, seat: mine < 0 ? null : mine },
  };
};
/** The table as another person at it sees it: they are not the host. */
const seenBy = (table: TableInfo, id: string): TableInfo => ({
  ...table,
  you: {
    ...table.you,
    isHost: false,
    canArrange: false,
    canStart: false,
    seat: table.seats.findIndex(
      (seat) => seat.kind === "person" && seat.user.id === id,
    ),
  },
});
const names = (table: TableInfo) =>
  table.seats.map((seat) => (seat.kind === "person" ? seat.user.name : "–"));

function page(over: Partial<Props> = {}, lang: Lang = "en") {
  const props: Props = {
    me: sampleMe(lang),
    table: host(full),
    game: null,
    chat: sampleChat(lang),
    reaction: null,
    voice: null,
    connected: true,
    end: null,
    onAction: () => {},
    onSendChat: () => {},
    onReact: () => {},
    onToggleMic: () => {},
    onToggleMute: () => {},
    onSendInvite: () => {},
    onStart: () => {},
    onFillBots: null,
    onSit: null,
    onPlayAgain: () => {},
    onSeeAccounts: () => {},
    onLeave: () => {},
    ...over,
  };
  return (
    <I18nProvider currency={SAMPLE_SITE.currency} lang={lang}>
      <LayoutProvider force="phone">
        <ToastProvider>
          <MemoryRouter>
            <HokmTableScreen {...props} />
          </MemoryRouter>
        </ToastProvider>
      </LayoutProvider>
    </I18nProvider>
  );
}
/** A server that changes the seats of a table, and says what it did. */
function serverOf(table: TableInfo, mixTo?: TableInfo) {
  return {
    swap: vi.fn(async (a: number, b: number) => swapped(table, a, b)),
    mix: vi.fn(async () => mixTo ?? swapped(table, 0, 1)),
  } satisfies ArrangeSeats;
}
const cloth = () => within(document.querySelector<HTMLElement>(".cloth")!);
const sidesLine = () =>
  document.querySelector(".table-stage__sides")?.textContent;
const openSheet = async () => {
  await userEvent.click(screen.getByRole("button", { name: "Arrange seats" }));
  return within(screen.getByRole("dialog", { name: "Arrange seats" }));
};
/** The seats of the sheet, column by column: the name, ticked if chosen. */
const columns = () =>
  [...document.querySelectorAll(".arrange__side")].map((side) =>
    [...side.querySelectorAll(".arrange__seat")].map(
      (seat) =>
        (seat.getAttribute("aria-pressed") === "true" ? "✓ " : "") +
        seat.querySelector("b")!.textContent,
    ),
  );
const news = () => document.querySelector(".arrange .form-result")!.textContent;
const toastText = () => {
  const toast = document.querySelector(".toast")!;
  return toast.classList.contains("is-on") ? toast.textContent : null;
};

afterEach(() => vi.useRealTimers());

describe("who plays with whom", () => {
  test("the people across from each other are one side", () => {
    expect(sidesOf(full)).toEqual([
      [0, 2],
      [1, 3],
    ]);
    expect(names(full)).toEqual(["Ali", "Babak", "Shirin", "Mina"]);
    expect(partnerOf(full, 0)?.name).toBe("Shirin");
    expect(partnerOf(full, 3)?.name).toBe("Babak");
    // A free seat across is no partner yet.
    expect(partnerOf(sampleTableWaiting("en"), 1)).toBeNull();
    // Charbarg for three has no sides.
    const three = sampleWaitingTable("en", 3);
    expect(sidesOf(three)).toBeNull();
    expect(partnerOf(three, 0)).toBeNull();
  });

  test("the pairs are the same whatever the seats of a side are, and differ when a person changes sides", () => {
    // Ali and Shirin change places: the same two play together.
    expect(pairsKey(swapped(full, 0, 2))).toBe(pairsKey(full));
    // The two sides change places as a whole: still the same pairs.
    expect(pairsKey(swapped(swapped(full, 0, 1), 2, 3))).toBe(pairsKey(full));
    expect(pairsKey(swapped(full, 0, 1))).not.toBe(pairsKey(full));
  });

  test("the seats were arranged when the same people sit in other seats, not when someone came or went", () => {
    expect(seatsArranged(full, swapped(full, 1, 2))).toBe(true);
    expect(seatsArranged(full, full)).toBe(false);
    const two = sampleTableWaiting("en");
    // Shirin moved to a free seat.
    expect(seatsArranged(two, swapped(two, 2, 1))).toBe(true);
    // Two free seats changed places: nobody moved.
    expect(seatsArranged(two, swapped(two, 1, 3))).toBe(false);
    // Babak and Mina sat down.
    expect(seatsArranged(two, full)).toBe(false);
  });
});

describe("the table before a match", () => {
  test('everyone reads who plays with whom: I am "You", and my side comes first', () => {
    const { rerender } = render(page({ table: full }));
    expect(sidesLine()).toBe("You & Shirin against Babak & Mina");
    // Babak reads it from his seat.
    rerender(page({ table: seenBy(full, "babak") }));
    expect(sidesLine()).toBe("You & Mina against Ali & Shirin");
    // A person who watches reads the names.
    rerender(
      page({
        table: { ...full, you: { ...seenBy(full, "x").you, seat: null } },
      }),
    );
    expect(sidesLine()).toBe("Ali & Shirin against Babak & Mina");
  });

  test("a free seat is named, and with one person alone the line is not there", () => {
    const two = sampleTableWaiting("en");
    const { rerender } = render(page({ table: two }));
    expect(sidesLine()).toBe("You & Shirin against two free seats");
    rerender(page({ table: swapped(two, 2, 1) }));
    expect(sidesLine()).toBe("You & a free seat against Shirin & a free seat");
    const alone: TableInfo = {
      ...two,
      seats: two.seats.map((seat, at): SeatInfo =>
        at === 2 ? { kind: "empty" } : seat,
      ),
    };
    rerender(page({ table: alone }));
    expect(sidesLine()).toBeUndefined();
  });

  test("a free seat that a bot will take says so, only where bots are allowed", () => {
    const two = sampleTableWaiting("en");
    const { rerender } = render(page({ table: two }));
    expect(cloth().getAllByText("or a bot")).toHaveLength(2);
    rerender(page({ table: { ...two, botsAllowed: false } }));
    expect(cloth().queryByText("or a bot")).toBeNull();
  });

  test("only the host has the button, and only while the server says so", () => {
    const arrange = serverOf(full);
    const { rerender } = render(page({ arrange }));
    expect(screen.getByRole("button", { name: "Arrange seats" })).toBeTruthy();
    // Babak is not the host.
    rerender(page({ arrange, table: seenBy(full, "babak") }));
    expect(screen.queryByRole("button", { name: "Arrange seats" })).toBeNull();
    // A page that cannot ask the server has no button either.
    rerender(page({ table: host(full) }));
    expect(screen.queryByRole("button", { name: "Arrange seats" })).toBeNull();
  });
});

describe("the host arranges the seats", () => {
  test("the sheet has one column for each side, and a tap on two seats makes them change places", async () => {
    const arrange = serverOf(host(full));
    const { rerender } = render(page({ arrange }));
    const sheet = await openSheet();
    expect(
      sheet.getByText(
        "Tap two seats to make them change places. The people in one column play together.",
      ),
    ).toBeTruthy();
    expect(sheet.getByRole("group", { name: "Team 1" })).toBeTruthy();
    expect(columns()).toEqual([
      ["Ali", "Shirin"],
      ["Babak", "Mina"],
    ]);
    // The first tap only chooses.
    await userEvent.click(sheet.getByRole("button", { name: /Shirin/ }));
    expect(arrange.swap).not.toHaveBeenCalled();
    expect(columns()[0]).toEqual(["Ali", "✓ Shirin"]);
    // A tap on the same seat takes the choice back.
    await userEvent.click(sheet.getByRole("button", { name: /Shirin/ }));
    expect(columns()[0]).toEqual(["Ali", "Shirin"]);

    await userEvent.click(sheet.getByRole("button", { name: /Shirin/ }));
    await userEvent.click(sheet.getByRole("button", { name: /Babak/ }));
    expect(arrange.swap).toHaveBeenCalledExactlyOnceWith(2, 1);
    expect(news()).toBe("Shirin and Babak changed places.");
    // The table of the server comes in: the columns and the line follow.
    rerender(page({ arrange, table: swapped(host(full), 2, 1) }));
    expect(columns()).toEqual([
      ["Ali", "Babak"],
      ["Shirin", "Mina"],
    ]);
    expect(sidesLine()).toBe("You & Babak against Shirin & Mina");
  });

  test("a person moves to a free seat, and two free seats do nothing", async () => {
    const two = host(sampleTableWaiting("en"));
    const arrange = serverOf(two);
    render(page({ arrange, table: two }));
    const sheet = await openSheet();
    const free = sheet.getAllByRole("button", { name: /Empty seat/ });
    expect(free[0]!.textContent).toBe("Seat 2Empty seator a bot");
    await userEvent.click(free[0]!);
    await userEvent.click(free[1]!);
    expect(arrange.swap).not.toHaveBeenCalled();
    // The second free seat is the chosen one now.
    await userEvent.click(sheet.getByRole("button", { name: /Shirin/ }));
    expect(arrange.swap).toHaveBeenCalledExactlyOnceWith(3, 2);
    expect(news()).toBe("Shirin moved to the free seat.");
  });

  test("a mix says that the seats are mixed, and says it when the same people still play together", async () => {
    // The server put Babak beside me.
    const arrange = serverOf(host(full));
    const { unmount } = render(page({ arrange }));
    let sheet = await openSheet();
    await userEvent.click(sheet.getByRole("button", { name: "Mix seats" }));
    expect(arrange.mix).toHaveBeenCalledTimes(1);
    expect(news()).toBe("The seats are mixed.");
    unmount();

    // The seats changed, and the pairs did not: Ali and Shirin changed
    // places.
    const same = serverOf(host(full), swapped(host(full), 0, 2));
    render(page({ arrange: same }));
    sheet = await openSheet();
    await userEvent.click(sheet.getByRole("button", { name: "Mix seats" }));
    expect(news()).toBe(
      "The seats are mixed. The same people play together as before. You can mix again.",
    );
  });

  test("a refusal is said in the words of the seats, and nothing stays chosen", async () => {
    const arrange = serverOf(host(full));
    arrange.swap.mockRejectedValueOnce(new ApiRefusal("game_in_progress"));
    arrange.mix.mockRejectedValueOnce(new ApiRefusal("forbidden"));
    render(page({ arrange }));
    const sheet = await openSheet();
    await userEvent.click(sheet.getByRole("button", { name: /Shirin/ }));
    await userEvent.click(sheet.getByRole("button", { name: /Mina/ }));
    expect(news()).toBe("The seats are fixed while a match is in play.");
    expect(
      columns()
        .flat()
        .some((name) => name.startsWith("✓")),
    ).toBe(false);
    await userEvent.click(sheet.getByRole("button", { name: "Mix seats" }));
    expect(news()).toBe("Only the host can change the seats.");
  });

  test("when the match starts, the sheet and the button are gone, and they do not come back by themselves", async () => {
    const arrange = serverOf(host(full));
    const { rerender } = render(page({ arrange }));
    await openSheet();
    // The server says that the seats are fixed now.
    rerender(page({ arrange, table: full }));
    expect(screen.queryByRole("dialog", { name: "Arrange seats" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Arrange seats" })).toBeNull();
    // After the match the host may arrange again: the button, no sheet.
    rerender(page({ arrange }));
    expect(screen.getByRole("button", { name: "Arrange seats" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Arrange seats" })).toBeNull();
  });

  test("a table with no sides has one list of seats", async () => {
    const three = host(sampleWaitingTable("en", 3));
    render(page({ arrange: serverOf(three), table: three }));
    const sheet = await openSheet();
    expect(
      sheet.getByText("Tap two seats to make them change places."),
    ).toBeTruthy();
    expect(document.querySelectorAll(".arrange__side")).toHaveLength(1);
    expect(sheet.queryByText("Team 1")).toBeNull();
    expect(sheet.getAllByRole("button", { name: /^Seat/ })).toHaveLength(3);
  });

  test("in Persian", async () => {
    const table = host(sampleTableFull("fa"));
    const arrange = serverOf(table);
    render(page({ arrange, table }, "fa"));
    expect(sidesLine()).toBe("شما و شیرین در برابر بابک و مینا");
    await userEvent.click(
      screen.getByRole("button", { name: "چیدن صندلی‌ها" }),
    );
    const sheet = within(screen.getByRole("dialog", { name: "چیدن صندلی‌ها" }));
    await userEvent.click(sheet.getByRole("button", { name: /شیرین/ }));
    await userEvent.click(sheet.getByRole("button", { name: /بابک/ }));
    expect(news()).toBe("شیرین و بابک جایشان را عوض کردند.");
  });
});

describe("the others at the table", () => {
  const forBabak = seenBy(full, "babak");

  test("read that the host changed the seats, and who they play with now", () => {
    const { rerender } = render(page({ table: forBabak }));
    expect(toastText()).toBeNull();
    // The host put Babak across from himself.
    rerender(page({ table: seenBy(swapped(full, 2, 1), "babak") }));
    expect(toastText()).toBe("Ali changed the seats. You play with Ali now.");
    expect(sidesLine()).toBe("You & Ali against Shirin & Mina");
  });

  test("with the same partner as before, the line is only about the seats", () => {
    vi.useFakeTimers();
    const { rerender } = render(page({ table: forBabak }));
    // Babak and Mina, who play together, changed places.
    rerender(page({ table: seenBy(swapped(full, 1, 3), "babak") }));
    expect(toastText()).toBe("Ali changed the seats.");
    act(() => vi.advanceTimersByTime(TOAST_MS));
    expect(toastText()).toBeNull();
  });

  test("a person who watches reads it too", () => {
    const watching = (table: TableInfo): TableInfo => ({
      ...table,
      you: { ...seenBy(table, "x").you, seat: null },
    });
    const { rerender } = render(page({ table: watching(full) }));
    rerender(page({ table: watching(swapped(full, 2, 1)) }));
    expect(toastText()).toBe("Ali changed the seats.");
  });

  test("a person who sits down or gets up is not a change of the host", () => {
    const two = seenBy(sampleTableWaiting("en"), "shirin");
    const { rerender } = render(page({ table: two }));
    rerender(page({ table: forBabak }));
    rerender(page({ table: two }));
    expect(toastText()).toBeNull();
  });

  test("the host is not told what the host did", () => {
    const arrange = serverOf(host(full));
    const { rerender } = render(page({ arrange }));
    rerender(page({ arrange, table: swapped(host(full), 2, 1) }));
    expect(toastText()).toBeNull();
  });
});
