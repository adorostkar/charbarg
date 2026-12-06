import { hokm, shelem } from "@charbarg/engine";
import { CreateTableRequest, GAME_IDS, type GameId } from "@charbarg/protocol";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { ApiRefusal } from "../../src/api/client.ts";
import { orderGames } from "../../src/games.ts";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import {
  amountFrom,
  latinDigits,
} from "../../src/screens/new-table/newTable.ts";
import { NewTableForm } from "../../src/screens/new-table/NewTableForm.tsx";

const euro = { code: "EUR", decimals: 2 };
const games = orderGames(GAME_IDS);

function open(onCreate = vi.fn(), siteVoice = true, idleTurnSeconds = 300) {
  render(
    <I18nProvider currency={euro} lang="en">
      <NewTableForm
        games={games}
        ownerName="Ali"
        voice={siteVoice}
        idleTurnSeconds={idleTurnSeconds}
        onCreate={onCreate}
        onCancel={() => {}}
      />
    </I18nProvider>,
  );
  return onCreate;
}

const choose = (name: string) =>
  userEvent.click(screen.getByRole("button", { name }));
const group = (name: string) => screen.queryByRole("group", { name });
const sent = (onCreate: ReturnType<typeof vi.fn>) =>
  onCreate.mock.lastCall![0] as CreateTableRequest;

describe("what the form shows for each game", () => {
  const cases: [name: string, game: GameId, shows: Record<string, boolean>][] =
    [
      ["Hokm", "hokm", { variant: false, bots: true, stake: true }],
      ["Shelem", "shelem", { variant: false, bots: true, stake: true }],
      ["Spades", "spades", { variant: false, bots: true, stake: true }],
      ["Charbarg", "charbarg", { variant: false, bots: true, stake: true }],
      ["Poker", "poker", { variant: true, bots: true, stake: false }],
      ["21", "twenty-one", { variant: false, bots: false, stake: false }],
    ];

  test.each(cases)("%s", async (name, game, shows) => {
    open();
    await choose(name);
    expect(!!group("Variant")).toBe(shows.variant);
    expect(!!group("Empty seats")).toBe(shows.bots);
    expect(!!screen.queryByLabelText("Stake per match (€)")).toBe(shows.stake);
    expect(!!screen.queryByLabelText("Buy-in (€)")).toBe(game === "poker");
    expect(!!screen.queryByText(/21 is played for fun/)).toBe(
      game === "twenty-one",
    );
    // These are asked for every game.
    expect(screen.getByLabelText("Table name")).toBeTruthy();
    expect(group("Who can sit down")).toBeTruthy();
    expect(group("Voice at the table")).toBeTruthy();
    expect(group("Turn timer")).toBeTruthy();
  });
});

describe("what the form sends", () => {
  test("a Hokm table with the starting choices", async () => {
    const onCreate = open();
    expect(group("Voice at the table")).not.toBeNull();
    await choose("Open the table");
    expect(sent(onCreate)).toEqual({
      game: "hokm",
      variant: null,
      name: "Ali’s table",
      visibility: "open",
      botsAllowed: true,
      voice: true,
      turnSeconds: null,
      stake: 1000,
      options: {},
    });
  });

  test("on a site without voice the form has no choice of voice, and the table opens without", async () => {
    const onCreate = open(vi.fn(), false);
    expect(group("Voice at the table")).toBeNull();
    expect(group("Turn timer")).not.toBeNull();
    await choose("Open the table");
    expect(sent(onCreate).voice).toBe(false);
  });

  test("each choice goes into the request", async () => {
    const onCreate = open();
    await userEvent.clear(screen.getByLabelText("Table name"));
    await userEvent.type(screen.getByLabelText("Table name"), "  Friday  ");
    await choose("Only people I invite");
    await choose("People only");
    await choose("Off");
    await choose("20 seconds a turn");
    await userEvent.clear(screen.getByLabelText("Stake per match (€)"));
    await userEvent.type(screen.getByLabelText("Stake per match (€)"), "25");
    await choose("Open the table");
    expect(sent(onCreate)).toMatchObject({
      name: "Friday",
      visibility: "private",
      botsAllowed: false,
      voice: false,
      turnSeconds: 20,
      stake: 2500,
    });
  });

  test("a game with a choice of seats asks for the players and sends the number", async () => {
    const onCreate = open();
    // Hokm always has four seats: no question, and nothing is sent.
    expect(group("Players")).toBeNull();
    await choose("Open the table");
    expect("seats" in sent(onCreate)).toBe(false);

    await choose("Charbarg");
    const players = within(group("Players")!);
    expect(
      players.getAllByRole("button").map((button) => button.textContent),
    ).toEqual(["2", "3", "4"]);
    // It starts with the most seats, as the server does.
    expect(
      players.getByRole("button", { name: "4" }).getAttribute("aria-pressed"),
    ).toBe("true");
    await userEvent.click(players.getByRole("button", { name: "2" }));
    await choose("Open the table");
    expect(sent(onCreate)).toMatchObject({ game: "charbarg", seats: 2 });
  });

  test("a number of seats that another variant does not allow falls back to its most", async () => {
    const onCreate = open();
    await choose("Poker");
    await userEvent.click(
      within(group("Players")!).getByRole("button", { name: "9" }),
    );
    await choose("Five-Card Draw");
    expect(
      within(group("Players")!)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["2", "3", "4", "5", "6"]);
    await choose("Open the table");
    expect(sent(onCreate)).toMatchObject({
      variant: "five-card-draw",
      seats: 6,
    });
  });

  test("poker sends its two blinds, and blinds that make no sense are not sent", async () => {
    const onCreate = open();
    await choose("Poker");
    expect(
      screen.getByText(/Every player sits down with this many chips/),
    ).toBeTruthy();
    const small = screen.getByLabelText("Small blind");
    const big = screen.getByLabelText("Big blind");
    expect((small as HTMLInputElement).value).toBe("1");
    expect((big as HTMLInputElement).value).toBe("2");

    await userEvent.clear(small);
    await userEvent.type(small, "5");
    await choose("Open the table");
    expect(onCreate).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toMatch(
      /the small blind cannot be more than the big blind/,
    );

    // Persian digits are read too.
    await userEvent.clear(big);
    await userEvent.type(big, "۱۰");
    await choose("Open the table");
    expect(sent(onCreate).options).toEqual({ smallBlind: 5, bigBlind: 10 });
  });

  test("when the server does not take a poker table, the form says what to check", async () => {
    const onCreate = vi.fn(() => Promise.reject(new ApiRefusal("bad_request")));
    open(onCreate);
    await choose("Poker");
    await choose("Open the table");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "These settings do not fit a poker table. The buy-in must be at least the big blind.",
    );
  });

  test("Shelem sends its two rules, as the game has them at the start or as chosen", async () => {
    const onCreate = open();
    await choose("Shelem");
    expect(screen.getByText(/A failed bid costs the bid/)).toBeTruthy();
    await choose("Open the table");
    expect(sent(onCreate).options).toEqual({
      strictMode: false,
      triplePenalty: true,
    });
    await choose("Only the bid");
    await choose("Double at most");
    await choose("Open the table");
    expect(sent(onCreate).options).toEqual({
      strictMode: true,
      triplePenalty: false,
    });
    // Another game has no settings of its own.
    await choose("Spades");
    expect(group("A bid that is made scores")).toBeNull();
    await choose("Open the table");
    expect(sent(onCreate).options).toEqual({});
  });

  test("Hokm and Shelem ask how much the cards are shuffled, and send it only when it is not the full shuffle", async () => {
    const onCreate = open();
    const levels = () =>
      within(group("Shuffle")!)
        .getAllByRole("button")
        .map((button) => [
          button.textContent,
          button.getAttribute("aria-pressed"),
        ]);
    // Hokm has two levels. The full shuffle is chosen, and nothing is
    // sent for it.
    expect(levels()).toEqual([
      ["Full shuffle", "true"],
      ["Light shuffle", "false"],
    ]);
    expect(
      screen.getByText(/the Hakem’s side wins a hand more often/),
    ).toBeTruthy();
    await choose("Open the table");
    expect(sent(onCreate).options).toEqual({});
    await choose("Light shuffle");
    await choose("Open the table");
    expect(sent(onCreate).options).toEqual({ shuffle: "light" });

    // Shelem has three. It keeps the choice and sends it beside its
    // two rules.
    await choose("Shelem");
    expect(levels()).toEqual([
      ["Full shuffle", "false"],
      ["Light shuffle", "true"],
      ["Barely shuffled", "false"],
    ]);
    expect(screen.getByText(/longer suits and higher bids/)).toBeTruthy();
    await choose("Barely shuffled");
    await choose("Open the table");
    expect(sent(onCreate).options).toEqual({
      strictMode: false,
      triplePenalty: true,
      shuffle: "barely",
    });
    await choose("Full shuffle");
    await choose("Open the table");
    expect(sent(onCreate).options).toEqual({
      strictMode: false,
      triplePenalty: true,
    });
  });

  test("Hokm has no barely shuffled: the choice of Shelem is not taken along", async () => {
    const onCreate = open();
    await choose("Shelem");
    await choose("Barely shuffled");
    // At Hokm the full shuffle is chosen again, and nothing is sent.
    await choose("Hokm");
    expect(
      screen.queryByRole("button", { name: "Barely shuffled" }),
    ).toBeNull();
    expect(
      screen
        .getByRole("button", { name: "Full shuffle" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    await choose("Open the table");
    expect(sent(onCreate).options).toEqual({});
    // Shelem still has what was chosen for it.
    await choose("Shelem");
    await choose("Open the table");
    expect(sent(onCreate).options).toMatchObject({ shuffle: "barely" });
  });

  test("the other games have no choice of shuffle and send none, whatever was chosen before", async () => {
    const onCreate = open();
    await choose("Light shuffle");
    for (const name of ["Spades", "Charbarg", "Poker", "21"]) {
      await choose(name);
      expect(group("Shuffle"), name).toBeNull();
      await choose("Open the table");
      expect(sent(onCreate).options, name).not.toHaveProperty("shuffle");
    }
    // Back at Hokm the choice is still there.
    await choose("Hokm");
    await choose("Open the table");
    expect(sent(onCreate).options).toEqual({ shuffle: "light" });
  });

  test("the games take every level of shuffle that the form offers for them", async () => {
    const onCreate = open();
    for (const [name, game] of [
      ["Hokm", hokm],
      ["Shelem", shelem],
    ] as const) {
      await choose(name);
      const levels = within(group("Shuffle")!)
        .getAllByRole("button")
        .map((button) => button.textContent!);
      for (const level of levels) {
        await choose(level);
        await choose("Open the table");
        const { options } = sent(onCreate);
        expect(
          () => game.create({ seatCount: 4, options, seed: "a" }),
          `${name}, ${level}`,
        ).not.toThrow();
      }
    }
  });

  test("poker sends its variant and the buy-in", async () => {
    const onCreate = open();
    await choose("Poker");
    await choose("Pot-Limit Omaha");
    await userEvent.clear(screen.getByLabelText("Buy-in (€)"));
    await userEvent.type(screen.getByLabelText("Buy-in (€)"), "100");
    await choose("Open the table");
    expect(sent(onCreate)).toMatchObject({
      game: "poker",
      variant: "omaha",
      stake: 10000,
    });
  });

  test("a 21 table has no bots and no stake, whatever was chosen before", async () => {
    const onCreate = open();
    await userEvent.clear(screen.getByLabelText("Stake per match (€)"));
    await userEvent.type(screen.getByLabelText("Stake per match (€)"), "50");
    await choose("21");
    await choose("Open the table");
    expect(sent(onCreate)).toMatchObject({
      game: "twenty-one",
      variant: null,
      botsAllowed: false,
      stake: 0,
    });
  });

  test("the server accepts the request of every game", async () => {
    const onCreate = open();
    for (const name of [
      "Hokm",
      "Shelem",
      "Spades",
      "Poker",
      "Charbarg",
      "21",
    ]) {
      await choose(name);
      await choose("Open the table");
      expect(CreateTableRequest.safeParse(sent(onCreate)).success, name).toBe(
        true,
      );
    }
  });

  test("an empty name becomes the default name", async () => {
    const onCreate = open();
    await userEvent.clear(screen.getByLabelText("Table name"));
    await choose("Open the table");
    expect(sent(onCreate).name).toBe("Ali’s table");
  });

  test("Enter in a text box opens the table", async () => {
    const onCreate = open();
    await userEvent.type(screen.getByLabelText("Table name"), "{Enter}");
    expect(onCreate).toHaveBeenCalledTimes(1);
    // Only "Open and invite" asks for the invite sheet.
    expect(onCreate.mock.lastCall![1]).toBe(false);
  });

  test('"Open and invite" sends the same table, and says that the invite comes next', async () => {
    const plain = open();
    await choose("Open the table");
    expect(plain.mock.lastCall![1]).toBe(false);
    cleanup();

    const onCreate = open();
    await choose("Open and invite");
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(sent(onCreate)).toEqual(sent(plain));
    expect(onCreate.mock.lastCall![1]).toBe(true);
  });

  test('"Open and invite" checks the form like the other button', async () => {
    const onCreate = open();
    await choose("Poker");
    await userEvent.clear(screen.getByLabelText("Small blind"));
    await userEvent.type(screen.getByLabelText("Small blind"), "5");
    await choose("Open and invite");
    expect(onCreate).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toMatch(
      /the small blind cannot be more than the big blind/,
    );
  });
});

describe("the amount typed", () => {
  test("is read in the smallest unit of the currency", () => {
    expect(amountFrom("10", euro)).toBe(1000);
    expect(amountFrom(" 5 ", { code: "IRR", decimals: 0 })).toBe(5);
  });

  test("Persian and Arabic digits are read too", () => {
    expect(latinDigits("۱۲۳ ٤٥٦")).toBe("123 456");
    expect(amountFrom("۲۰", euro)).toBe(2000);
  });

  test("anything else counts as 0", () => {
    expect(amountFrom("", euro)).toBe(0);
    expect(amountFrom("abc", euro)).toBe(0);
    expect(amountFrom("-5", euro)).toBe(0);
  });
});

test("the form says that no timer is not for ever, with the time of the site", async () => {
  open(vi.fn(), true, 120);
  const hint =
    "With no timer, the game still plays a turn that takes more than 2 minutes.";
  expect(screen.getByText(hint)).toBeTruthy();
  // 21 has a time limit of its own for every turn.
  await choose("21");
  expect(screen.queryByText(hint)).toBeNull();
});
