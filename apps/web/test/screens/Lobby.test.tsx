import type { TableInfo } from "@charbarg/protocol";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, test, vi } from "vitest";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import type { Lang } from "../../src/i18n/format.ts";
import { en } from "../../src/i18n/messages.ts";
import { NO_ACCOUNTS, sampleAccounts } from "../../src/sample/accounts.ts";
import { sampleTables } from "../../src/sample/lobby.ts";
import { sampleMe } from "../../src/sample/people.ts";
import { SAMPLE_SITE } from "../../src/sample/site.ts";
import { LobbyScreen } from "../../src/screens/lobby/LobbyScreen.tsx";
import {
  greetingKey,
  myTable,
  openTablesKey,
  otherTables,
  rowAction,
  shelemRulesOf,
  shuffleOf,
} from "../../src/screens/lobby/lobby.ts";
import { SiteShell } from "../../src/screens/shell/SiteShell.tsx";

const tables = sampleTables("en");
const byId = (id: string) => tables.find((table) => table.id === id)!;

/** Shows the address the page is at, for the tests. */
function Where() {
  return <output data-where>{useLocation().pathname}</output>;
}
const at = () => document.querySelector("[data-where]")!.textContent;

function lobby(
  over: Partial<Parameters<typeof LobbyScreen>[0]> = {},
  lang: Lang = "en",
) {
  const me = sampleMe(lang);
  const accounts = sampleAccounts(lang, Date.now());
  const all = over.tables ?? sampleTables(lang);
  const onSendInvite = over.onSendInvite ?? (() => {});
  return (
    <I18nProvider currency={SAMPLE_SITE.currency} lang={lang}>
      <MemoryRouter>
        <SiteShell
          me={me}
          inviteTable={all.find((table) => table.you.canInvite) ?? null}
          onSendInvite={onSendInvite}
          onSignOut={() => {}}
        >
          <Where />
          <LobbyScreen
            me={me}
            site={SAMPLE_SITE}
            tables={all}
            accounts={accounts}
            now={new Date(2026, 11, 5, 20, 0)}
            onSit={() => {}}
            onWatch={() => {}}
            onCreateTable={() => {}}
            onSendInvite={onSendInvite}
            {...over}
          />
        </SiteShell>
      </MemoryRouter>
    </I18nProvider>
  );
}

const row = (name: string) =>
  screen.getByRole("heading", { name }).closest("article")!;

describe("the button of a table row", () => {
  test("follows what the server allows", () => {
    expect(rowAction(byId("t2"))).toBe("sit");
    // In play, and the game does not let people join: watch.
    expect(rowAction(byId("t4"))).toBe("watch");
    // A 21 table in play with a free seat: the server lets me sit down.
    expect(byId("t7").status).toBe("playing");
    expect(rowAction(byId("t7"))).toBe("sit");
    const own: TableInfo = {
      ...byId("t2"),
      you: { ...byId("t2").you, isHost: true, canInvite: true },
    };
    expect(rowAction(own)).toBe("invite");
  });

  test("a click reports the table", async () => {
    const onSit = vi.fn();
    const onWatch = vi.fn();
    render(lobby({ onSit, onWatch }));
    await userEvent.click(
      within(row("Quick Hokm")).getByRole("button", { name: "Sit down" }),
    );
    expect(onSit.mock.lastCall![0].id).toBe("t2");
    await userEvent.click(
      within(row("Slow Hold’em")).getByRole("button", { name: "Watch" }),
    );
    expect(onWatch.mock.lastCall![0].id).toBe("t5");
  });

  test("there is no button to ask to join", () => {
    render(lobby());
    expect(screen.queryByRole("button", { name: /ask/i })).toBeNull();
  });
});

describe("a table row", () => {
  test("shows the terms of the table", () => {
    render(lobby());
    const poker = within(row("Slow Hold’em"));
    expect(poker.getByText("Poker · No-Limit Hold’em")).toBeTruthy();
    expect(poker.getByText("4 of 8 seats")).toBeTruthy();
    expect(poker.getByText("Dariush, Neda, Hamid, Sara")).toBeTruthy();
    for (const term of [
      "In play",
      "Private",
      "No bots",
      "Buy-in €100",
      "Voice",
      "1 watching",
    ])
      expect(poker.getByText(term), term).toBeTruthy();

    const hokm = within(row("Quick Hokm"));
    for (const term of [
      "Waiting for 2 more",
      "Open to all",
      "Bots allowed",
      "Stake €10",
    ])
      expect(hokm.getByText(term), term).toBeTruthy();
    expect(hokm.queryByText(/watching/)).toBeNull();
  });

  test("a shuffle that is not full is one of the terms, and the full shuffle is not named", () => {
    const withShuffle = (id: string, shuffle: string) =>
      tables.map((table) =>
        table.id === id ? { ...table, options: { shuffle } } : table,
      );
    const quick = tables.find((table) => table.name === "Quick Hokm")!;
    const page = render(lobby({ tables: withShuffle(quick.id, "light") }));
    expect(within(row(quick.name)).getByText("Light shuffle")).toBeTruthy();
    // No other table of the list says anything about the shuffle.
    expect(screen.getAllByText(/shuffle/i)).toHaveLength(1);
    page.rerender(lobby({ tables: withShuffle(quick.id, "barely") }));
    expect(within(row(quick.name)).getByText("Barely shuffled")).toBeTruthy();
    page.rerender(lobby({ tables: withShuffle(quick.id, "full") }));
    expect(screen.queryByText(/shuffle/i)).toBeNull();
  });

  test("a Shelem table names its rules in the terms, only where they are not the usual ones", () => {
    const shelemTable = tables.find((table) => table.game === "shelem")!;
    const withRules = (options: TableInfo["options"]) =>
      tables.map((table) =>
        table.id === shelemTable.id ? { ...table, options } : table,
      );
    const terms = () =>
      [...row(shelemTable.name).querySelectorAll(".terms__in > span")].map(
        (term) => term.textContent,
      );
    // The rules of the game as it is: nothing is said.
    const page = render(
      lobby({ tables: withRules({ strictMode: false, triplePenalty: true }) }),
    );
    const usual = terms();
    expect(usual.join()).not.toMatch(/bid/i);
    // Both rules changed, and less shuffle: after the stake, in this order.
    page.rerender(
      lobby({
        tables: withRules({
          strictMode: true,
          triplePenalty: false,
          shuffle: "barely",
        }),
      }),
    );
    const stake = usual.findIndex((term) => term!.startsWith("Stake"));
    expect(terms()).toEqual([
      ...usual.slice(0, stake + 1),
      "Made bid: only the bid",
      "Failed bid: double at most",
      "Barely shuffled",
      ...usual.slice(stake + 1),
    ]);
    // One rule alone.
    page.rerender(lobby({ tables: withRules({ triplePenalty: false }) }));
    expect(terms()).toContain("Failed bid: double at most");
    expect(terms()).not.toContain("Made bid: only the bid");
  });

  test("the rules are read from the settings of a Shelem table only", () => {
    const of = (game: TableInfo["game"], options: TableInfo["options"]) =>
      shelemRulesOf({ game, options });
    expect(of("shelem", {})).toEqual([]);
    expect(of("shelem", { strictMode: false, triplePenalty: true })).toEqual(
      [],
    );
    expect(of("shelem", { strictMode: true })).toEqual(["strict"]);
    expect(of("shelem", { strictMode: true, triplePenalty: false })).toEqual([
      "strict",
      "double",
    ]);
    expect(of("hokm", { strictMode: true, triplePenalty: false })).toEqual([]);
  });

  test("the level of shuffle is read from the settings of a Hokm or Shelem table only", () => {
    const of = (game: TableInfo["game"], options: TableInfo["options"]) =>
      shuffleOf({ game, options });
    expect(of("hokm", {})).toBe("full");
    expect(of("hokm", { shuffle: "light" })).toBe("light");
    expect(of("shelem", { strictMode: true, shuffle: "barely" })).toBe(
      "barely",
    );
    // A Hokm table from before "barely" went away for Hokm still says it.
    expect(of("hokm", { shuffle: "barely" })).toBe("barely");
    // A value that is no level, and a game with no such setting.
    expect(of("shelem", { shuffle: "none" })).toBe("full");
    expect(of("spades", { shuffle: "light" })).toBe("full");
  });

  test("a 21 table shows no stake and says nothing about bots", () => {
    render(lobby());
    const twentyOne = within(row("Late-night 21"));
    expect(twentyOne.getByText("No stake")).toBeTruthy();
    expect(twentyOne.queryByText(/bots/i)).toBeNull();
  });

  test("a bot takes a seat and is named", () => {
    render(lobby());
    const spades = row("Spades after dinner");
    expect(within(spades).getByText("Saman, Nasrin, Bot, Bot")).toBeTruthy();
    expect(spades.querySelectorAll(".pip.is-bot")).toHaveLength(2);
    expect(spades.querySelectorAll(".pip.is-on")).toHaveLength(4);
  });
});

describe("the table list", () => {
  test("my own table is in the banner, not in the list", () => {
    expect(myTable(tables)?.id).toBe("t1");
    expect(otherTables(tables, "all").map((table) => table.id)).toEqual([
      "t2",
      "t3",
      "t4",
      "t5",
      "t6",
      "t7",
    ]);
    render(lobby({ myTurn: true }));
    expect(
      screen.getByText("You are seated at one table. 6 more are open."),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Friday night Hokm" }),
    ).toBeTruthy();
    expect(
      screen.getByText("A hand is in play. It is your turn."),
    ).toBeTruthy();
    const back = screen.getByRole("link", { name: "Back to your seat" });
    expect(back.getAttribute("href")).toBe("/tables/t1");
  });

  test("a table I am invited to stands first with its mark, the newest invite at the top", () => {
    const invitedBy = (id: string, name: string, at: number) => ({
      ...byId(id),
      you: { ...byId(id).you, invited: { by: { id: name, name }, at } },
    });
    const withInvites = tables.map((table) =>
      table.id === "t5"
        ? invitedBy("t5", "Dariush", 100)
        : table.id === "t3"
          ? invitedBy("t3", "Kaveh", 900)
          : table,
    );
    expect(otherTables(withInvites, "all").map((table) => table.id)).toEqual([
      "t3",
      "t5",
      "t2",
      "t4",
      "t6",
      "t7",
    ]);
    // Under a filter the order holds for the tables of that game.
    expect(otherTables(withInvites, "poker").map((table) => table.id)).toEqual([
      "t5",
    ]);
    render(lobby({ tables: withInvites }));
    const rows = [...document.querySelectorAll<HTMLElement>(".table-row")];
    expect(
      rows.map((row) => row.querySelector(".table-row__invited")?.textContent),
    ).toEqual([
      "You are invited · by Kaveh",
      "You are invited · by Dariush",
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(within(rows[0]!).getByRole("heading").textContent).toBe(
      byId("t3").name,
    );
  });

  test("with no seat there is no banner", () => {
    render(lobby({ tables: tables.filter((table) => table.id !== "t1") }));
    expect(screen.queryByText("Your table")).toBeNull();
    expect(screen.getByText("6 tables are open.")).toBeTruthy();
  });

  test("the filter shows one game, with a count on each chip", async () => {
    render(lobby());
    expect(screen.getByRole("button", { name: "All 6" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Poker 1" }));
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Slow Hold’em" })).toBeTruthy();
  });

  test("a game with no table says so", async () => {
    render(lobby({ tables: tables.filter((table) => table.game !== "poker") }));
    await userEvent.click(screen.getByRole("button", { name: "Poker 0" }));
    expect(screen.getByText("No open table for this game yet.")).toBeTruthy();
  });
});

describe("a table where a bot plays in my seat", () => {
  /** "Quick Hokm" (t2), with a bot that plays for me in a seat. */
  const withMyBot = (all: readonly TableInfo[]): TableInfo[] =>
    all.map((table) =>
      table.id === "t2"
        ? {
            ...table,
            status: "playing",
            seats: table.seats.map((seat, at) =>
              at === 3
                ? { kind: "bot", standsInFor: sampleMe("en"), chips: null }
                : seat,
            ),
          }
        : table,
    );

  test("it is my table: the banner offers the seat back, and the list leaves it out", async () => {
    const onSit = vi.fn();
    const free = withMyBot(tables.filter((table) => table.id !== "t1"));
    render(lobby({ tables: free, onSit }));
    expect(
      screen.getByText("A bot plays for you at one table. 5 more are open."),
    ).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Quick Hokm" })).toBeTruthy();
    expect(
      screen.getByText(
        "A bot plays in your seat. The result still counts for you.",
      ),
    ).toBeTruthy();
    expect(screen.getAllByRole("article")).toHaveLength(5);
    await userEvent.click(
      screen.getByRole("button", { name: "Take my seat back" }),
    );
    expect(onSit).toHaveBeenCalledTimes(1);
    expect(onSit.mock.calls[0]![0].id).toBe("t2");
  });

  test("while I sit at another table, a strip says why the seat stays with the bot", async () => {
    const onWatch = vi.fn();
    render(lobby({ tables: withMyBot(tables), onWatch }));
    expect(
      screen.getByText(
        "You are seated at one table. A bot plays for you at another. 5 more are open.",
      ),
    ).toBeTruthy();
    // The banner is for the table where I sit.
    expect(
      screen.getByRole("link", { name: "Back to your seat" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Take my seat back" }),
    ).toBeNull();
    const strip = document.querySelector<HTMLElement>(".bot-strip")!;
    expect(strip.textContent).toContain(
      "A bot plays in your seat at Quick Hokm. The result still counts for you. To take that seat back, leave Friday night Hokm first.",
    );
    await userEvent.click(within(strip).getByRole("button", { name: "Watch" }));
    expect(onWatch.mock.calls[0]![0].id).toBe("t2");
  });
});

test("the line under the greeting counts the open tables", () => {
  const line = (seated: boolean, others: number) =>
    en[openTablesKey(seated, others)].replace("{0}", String(others));
  expect(line(true, 6)).toBe("You are seated at one table. 6 more are open.");
  expect(line(true, 1)).toBe("You are seated at one table. 1 more is open.");
  expect(line(true, 0)).toBe(
    "You are seated at one table. No other table is open.",
  );
  expect(line(false, 6)).toBe("6 tables are open.");
  expect(line(false, 1)).toBe("1 table is open.");
  expect(line(false, 0)).toBe("You are not seated at a table.");
});

test("the greeting follows the time of day", () => {
  const at = (hour: number) => greetingKey(new Date(2026, 0, 1, hour));
  expect([at(5), at(11)]).toEqual(["helloMorning", "helloMorning"]);
  expect([at(12), at(17)]).toEqual(["helloAfternoon", "helloAfternoon"]);
  expect([at(18), at(23), at(4)]).toEqual([
    "helloEvening",
    "helloEvening",
    "helloEvening",
  ]);
  render(lobby());
  expect(
    screen.getByRole("heading", { name: "Good evening, Ali" }),
  ).toBeTruthy();
});

describe("who owes whom", () => {
  test("shows my total and only the lines that involve me", () => {
    render(lobby());
    const panel = within(
      screen
        .getByRole("heading", { name: "Who owes whom" })
        .closest("section")!,
    );
    // 40 + 45 owed to me, 20 owed by me.
    expect(panel.getByText("€65")).toBeTruthy();
    expect(panel.getByText("is owed to you in total")).toBeTruthy();
    expect(panel.getByText("Kaveh owes you")).toBeTruthy();
    expect(panel.getByText("You owe Mina")).toBeTruthy();
    expect(panel.getByText("€20").classList.contains("is-minus")).toBe(true);
    expect(panel.queryByText("Omid owes Leila")).toBeNull();
  });

  test("a person who is even with me has no line in the box", () => {
    render(lobby());
    const panel = within(
      screen
        .getByRole("heading", { name: "Who owes whom" })
        .closest("section")!,
    );
    // Dariush and I are even: 35 lost, 35 paid.
    expect(panel.queryByText(/Dariush/)).toBeNull();
    expect(panel.getAllByRole("listitem")).toHaveLength(3);
  });

  test("with nothing owed the box says so, and what it waits for", () => {
    render(lobby({ accounts: NO_ACCOUNTS }));
    const panel = within(
      screen
        .getByRole("heading", { name: "Who owes whom" })
        .closest("section")!,
    );
    expect(panel.getByText("Nothing is owed")).toBeTruthy();
    expect(
      panel.getByText("You owe nobody, and nobody owes you."),
    ).toBeTruthy();
    expect(
      panel.queryByRole("button", { name: "See all accounts" }),
    ).toBeNull();
  });

  test("the link leads to the page with all accounts", async () => {
    render(lobby());
    await userEvent.click(
      screen.getByRole("button", { name: "See all accounts" }),
    );
    expect(at()).toBe("/debts");
  });
});

describe("invite a friend", () => {
  const panel = () =>
    within(
      screen
        .getByRole("heading", { name: "Invite a friend" })
        .closest("section")!,
    );

  test("an address that is not an email is refused and nothing is sent", async () => {
    const onSendInvite = vi.fn();
    render(lobby({ onSendInvite }));
    await userEvent.type(
      panel().getByLabelText("Email address"),
      "not an email",
    );
    await userEvent.click(panel().getByRole("button", { name: "Send invite" }));
    expect(panel().getByText("Please enter an email address.")).toBeTruthy();
    expect(onSendInvite).not.toHaveBeenCalled();
  });

  test("a good address is sent, to the site or to my table", async () => {
    const onSendInvite = vi.fn();
    render(lobby({ onSendInvite }));
    const box = panel().getByLabelText("Email address") as HTMLInputElement;
    await userEvent.type(box, " Sara@Example.com ");
    await userEvent.click(panel().getByRole("button", { name: "Send invite" }));
    expect(onSendInvite).toHaveBeenLastCalledWith({
      to: "site",
      tableId: null,
      email: "sara@example.com",
    });
    expect(
      await panel().findByText("Invite sent to sara@example.com"),
    ).toBeTruthy();
    expect(box.value).toBe("");

    await userEvent.click(
      panel().getByRole("button", { name: "My Hokm table" }),
    );
    await userEvent.type(box, "kian@example.com");
    await userEvent.click(panel().getByRole("button", { name: "Send invite" }));
    expect(onSendInvite).toHaveBeenLastCalledWith({
      to: "table",
      tableId: "t1",
      email: "kian@example.com",
    });
  });

  test("with no table of my own, there is only the invite to the site", () => {
    render(lobby({ tables: tables.filter((table) => table.id !== "t1") }));
    expect(panel().queryByRole("group", { name: "Invite to" })).toBeNull();
  });
});

test("Persian shows Persian names, digits and money", () => {
  render(lobby({}, "fa"));
  expect(
    screen.getByRole("heading", { name: "سلام علی، خوش آمدی" }),
  ).toBeTruthy();
  const quick = within(row("حکمِ سرپایی"));
  expect(quick.getByText("۲ از ۴ صندلی")).toBeTruthy();
  expect(quick.getByText("شرط ۱۰ یورو")).toBeTruthy();
  expect(quick.getByText("امید، لیلا")).toBeTruthy();
});
