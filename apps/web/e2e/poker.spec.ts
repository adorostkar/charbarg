import { expect, test, type Page } from "@playwright/test";
import { adminPage, lobby, newMember, type Person } from "./people.ts";
import {
  boardCards,
  button,
  cardNames,
  cloth,
  expectNoCardLeaked,
  handNumber,
  handRows,
  leaveTable,
  myCards,
  now,
  openPokerTable,
  playUntil,
  potLines,
  press,
  recordGames,
  scoreLine,
  seat,
  sheetLine,
  sheetLines,
  showdown,
  shownCards,
  sitDownAt,
  takeTurn,
} from "./pokerTable.ts";
import { ADMIN } from "./server.ts";

/*
 * Poker on the real server: two people in two browsers, a bot, and a
 * third person who first watches and then sits down. Everything goes
 * through the controls of the pages, at the pace of a person.
 *
 * Then one shorter story each for Omaha and Five-Card Draw.
 *
 * The test server deals the same cards every time (TEST_DEAL_SEED, see
 * the README of the server), and its bots choose the same. So each
 * story knows its cards: who holds what, who wins, and with which hand.
 * Everyone plays by a plan for each hand, so that a hand goes the same
 * way however fast or slow the pages are.
 */
test.describe.configure({ mode: "serial" });

const PARI: Person = {
  email: "poker-pari@e2e.test",
  name: "Pari",
  password: "pari-password-1",
};
const ARASH: Person = {
  email: "poker-arash@e2e.test",
  name: "Arash",
  password: "arash-password-1",
};
const HOLDEM = "Hold’em evening";
const OMAHA = "Omaha evening";
const DRAW = "Draw evening";
/**
 * The sign of the site currency. The story of the admin settings, which
 * runs before this one, changes the euro to the dollar.
 */
const MONEY = "[€$]";
/** The buy-in of the Hold'em table: 20 chips, so chips run out soon. */
const BUY_IN = 20;

let admin: Page;
let pari: Page;
let arash: Page;
/** Every step of a hand that the server sent to each of the three pages. */
let records: ReturnType<typeof recordGames>[];

/** A person by the name of the sheet, from all its lines. */
const lineOf = async (page: Page, name: string) =>
  (await sheetLines(page)).find((line) => line.name === name);
/** All lines of the sheet together. A poker sheet adds up to zero. */
const sheetTotal = async (page: Page) =>
  (await sheetLines(page)).reduce((sum, line) => sum + line.net, 0);

test.beforeAll(async ({ browser }) => {
  admin = await adminPage(browser);
  pari = await newMember(browser, admin, PARI);
  arash = await newMember(browser, admin, ARASH);
  records = [pari, arash, admin].map(recordGames);
});

test.describe("No-Limit Hold'em", () => {
  test("a person opens a table from the form, another sits down, the host seats a bot, and the first hand starts", async () => {
    test.setTimeout(60_000);
    await openPokerTable(pari, {
      name: HOLDEM,
      variant: "No-Limit Hold’em",
      seats: 4,
      buyIn: BUY_IN,
      bots: true,
    });
    await expect(
      cloth(pari).getByText(
        new RegExp(`^No-Limit Hold’em · Blinds 1 / 2 · Buy-in ${MONEY}20$`),
      ),
    ).toBeVisible();
    await expect(now(pari)).toContainText("Waiting for players");

    // Arash sits down from the lobby. Both see each other with the buy-in.
    await sitDownAt(arash, HOLDEM);
    await expect(seat(pari, ARASH.name)).toContainText("20");
    await expect(seat(arash, PARI.name)).toContainText("20");
    await expect(now(pari)).toContainText("You can start");
    await expect(now(arash)).toContainText("Waiting for the host");

    // Only the host seats bots: two, one by one, and takes one off again.
    await expect(button(arash, "Seat a bot here")).toHaveCount(0);
    await expect(button(pari, "Seat a bot here")).toHaveCount(2);
    // Two bots at a table are named "Bot 1" and "Bot 2".
    const bots = (page: Page) => cloth(page).getByText(/^Bot( \d)?$/);
    await button(pari, "Seat a bot here").first().click();
    await expect(bots(arash)).toHaveCount(1);
    await button(pari, "Seat a bot here").first().click();
    await expect(bots(arash)).toHaveCount(2);
    await button(pari, "Remove the bot from this seat").last().click();
    await expect(bots(arash)).toHaveCount(1);
    await expect(cloth(arash).getByText("Empty", { exact: true })).toHaveCount(
      1,
    );

    // The admin comes to watch, by the address of the table.
    await admin.goto(pari.url());
    await expect(cloth(admin).getByText("You are watching")).toBeVisible();
    await expect(pari.getByText("1 watching")).toBeVisible();

    // Pari starts. Everyone sees hand 1. Pari has the button, Arash the
    // small blind and the bot the big blind. Pari must act first.
    await button(pari, "Start the first hand").click();
    for (const page of [pari, arash, admin]) {
      await expect(scoreLine(page)).toContainText("Hand 1");
      await expect(scoreLine(page)).toContainText("Blinds 1 / 2");
      await expect(cloth(page).locator(".pk-pot")).toContainText("Pot 3");
    }
    await expect(
      cloth(pari).locator(".pk-me").getByRole("img", { name: "Dealer" }),
    ).toBeVisible();
    await expect(
      seat(pari, ARASH.name).getByRole("img", { name: "Small blind" }),
    ).toBeVisible();
    await expect(
      seat(pari, "Bot").getByRole("img", { name: "Big blind" }),
    ).toBeVisible();
    expect(await myCards(pari)).toEqual(cardNames("4D 3H"));
    expect(await myCards(arash)).toHaveLength(2);
    await expect(now(pari)).toContainText("Your turn");
    await expect(now(pari)).toContainText("2 to call");
  });

  test("a person folds, a page goes away and comes back in the middle of a hand, and hidden cards stay hidden", async () => {
    test.setTimeout(120_000);
    // The hand waits for Pari. The person who watches holds no cards,
    // and no card of a player lies face up on their page.
    const cards = await myCards(pari);
    await expect(
      cloth(admin).getByRole("group", { name: "Your cards" }),
    ).toHaveCount(0);
    await expect(cloth(admin).locator(".pk-seat__cards")).toHaveCount(0);
    for (const name of cards) {
      await expect(admin.locator(`[aria-label="${name}"]`)).toHaveCount(0);
      await expect(arash.locator(`[aria-label="${name}"]`)).toHaveCount(0);
    }
    // Pari loses her page. Arash sees that she is away. She comes back
    // to the same hand, with the same cards, and it is still her turn.
    const address = pari.url();
    await pari.goto("about:blank");
    await expect(seat(arash, PARI.name)).toContainText("Reconnecting");
    await expect(cloth(arash).locator(".slip")).toContainText(
      `${PARI.name} lost the connection`,
    );
    await expect(cloth(arash).locator(".slip")).toContainText(
      /The seat is kept for \d+ more seconds\. After that, the seat is free again\./,
    );
    await pari.goto(address);
    await expect(button(pari, "Fold")).toBeVisible();
    expect(await myCards(pari)).toEqual(cards);
    expect(await handNumber(pari)).toBe(1);
    await expect(cloth(pari).locator(".pk-pot")).toContainText("Pot 3");
    await expect(seat(arash, PARI.name)).not.toContainText("Reconnecting");
    await expect(cloth(arash).locator(".slip")).toHaveCount(0);
    await press(pari, "Call 2");

    // Arash folds: his cards are gone, and everyone sees it.
    await expect(now(arash)).toContainText("1 to call");
    await press(arash, "Fold");
    await expect(now(arash)).toContainText("You folded");
    await expect(seat(pari, ARASH.name)).toContainText("Folded");
    await expect(seat(admin, ARASH.name)).toContainText("Folded");
    expect(await myCards(arash)).toHaveLength(0);

    // The bot raises to 5, bets 6 on the flop, and puts its last 9 in on
    // the turn. Pari calls each time: the last call is all her chips too.
    await expect(now(pari)).toContainText("3 to call");
    await press(pari, "Call 3");
    expect(await boardCards(pari)).toEqual(cardNames("3D KH 4S"));
    await expect(cloth(pari).getByText("Two pair")).toBeVisible();
    await press(pari, "Call 6");
    expect(await boardCards(pari)).toEqual(cardNames("3D KH 4S 8D"));
    await expect(seat(pari, "Bot").locator(".pk-bet--all")).toHaveText(
      "All-in 9",
    );
    await press(pari, "Call 9, all-in");

    // The river comes, and the showdown: Pari wins with two pair. The
    // bot's cards lie face up for everyone, also for the watcher.
    for (const page of [pari, arash, admin]) {
      await expect(showdown(page)).toBeVisible();
      expect(await potLines(page)).toEqual([
        `Pot 41 | ${PARI.name} · Two pair`,
      ]);
      expect(await boardCards(page)).toEqual(cardNames("3D KH 4S 8D 6S"));
      expect(await shownCards(page, "Bot")).toEqual(cardNames("7S KS"));
    }
    expect(await shownCards(arash, PARI.name)).toEqual(cardNames("4D 3H"));
    await expect(seat(arash, PARI.name)).toContainText("+41");

    // The hand is on the sheet. The bot has no chips left and is gone.
    await expect
      .poll(() => handRows(pari))
      .toEqual([["1", PARI.name, "41", "Two pair"]]);
    expect(await sheetLines(pari)).toEqual([
      sheetLine(PARI.name, 20, 41, 21),
      sheetLine(ARASH.name, 20, 19, -1),
      expect.objectContaining({ name: "Bots", boughtIn: 40, net: -20 }),
    ]);
    expect(await sheetTotal(admin)).toBe(0);
  });

  test("a person who watches sits down during a hand and gets cards in the next one", async () => {
    test.setTimeout(120_000);
    // Hand 2 is for Pari and Arash alone, and it waits for Arash.
    await expect(button(arash, "Fold")).toBeVisible({ timeout: 25_000 });
    expect(await handNumber(arash)).toBe(2);
    await expect(now(arash)).toContainText("1 to call");
    await expect(cloth(pari).getByText(/^Bot/)).toHaveCount(0);

    // The admin takes a free seat. They hold no cards in this hand.
    await expect(
      cloth(admin).getByText(
        new RegExp(`The buy-in is ${MONEY}20\\. You post the big blind`),
      ),
    ).toBeVisible();
    await button(admin, new RegExp(`^Sit down · ${MONEY}20$`)).click();
    await expect(now(admin)).toContainText("You play from the next hand");
    await expect(
      cloth(admin).getByRole("group", { name: "Your cards" }),
    ).toHaveCount(0);
    await expect(seat(pari, ADMIN.name)).toContainText("Sitting out");
    expect(await handNumber(pari)).toBe(2);
    expect(await lineOf(pari, ADMIN.name)).toEqual(
      sheetLine(ADMIN.name, 20, 20, 0),
    );

    // Pari and Arash check hand 2 down. Nobody does anything in hand 3 yet.
    const inHand2 = (hand: number) => (hand === 2 ? "call" : null);
    await playUntil(
      [
        { page: arash, plan: inHand2 },
        { page: pari, plan: inHand2 },
      ],
      async () =>
        (await handNumber(admin)) === 3 && (await myCards(admin)).length === 2,
    );
    // Pari won hand 2 with two pair. Arash did not show his cards.
    expect((await handRows(pari))[0]).toEqual([
      "2",
      PARI.name,
      "4",
      "Two pair",
    ]);
    expect(await lineOf(pari, PARI.name)).toEqual(
      sheetLine(PARI.name, 20, 43, 23),
    );

    // Hand 3 deals the admin in: they have the button, and they posted a
    // big blind because they are new.
    await expect(seat(pari, ADMIN.name)).not.toContainText("Sitting out");
    await expect(
      cloth(admin).locator(".pk-me").getByRole("img", { name: "Dealer" }),
    ).toBeVisible();
    await expect(cloth(admin).locator(".pk-me .pk-bet")).toHaveText("2");
    await expect(button(admin, "Check")).toBeVisible();
  });

  test("all chips go in: a showdown with the cards face up, a person runs out of chips and buys in again", async () => {
    test.setTimeout(180_000);
    // From hand 3 on Pari and Arash put all their chips in. The admin
    // checks or folds. Arash wins hand 3 and hand 4, and Pari is out of
    // chips after hand 4.
    const out = () => cloth(pari).getByText("You are out of chips").isVisible();
    while (!(await out())) {
      const acted = [
        await takeTurn(admin, "fold"),
        await takeTurn(pari, "shove", { rebuy: false }),
        await takeTurn(arash, "shove", { rebuy: false }),
      ];
      if (!acted.includes(true)) await pari.waitForTimeout(150);
    }
    expect(await handNumber(pari)).toBe(4);
    await expect(
      cloth(pari).getByText(
        new RegExp(`You have bought in for ${MONEY}20 at this table\\.`),
      ),
    ).toBeVisible();
    expect(await potLines(pari)).toEqual([`Pot 54 | ${ARASH.name} · Pair`]);
    // She buys in again at once, to be in the next hand.
    await press(pari, new RegExp(`^Buy in again · ${MONEY}20$`));

    // Both hands lie face up, as they did from the moment all chips were
    // in, and they are the cards each of them holds.
    expect(await shownCards(pari, ARASH.name)).toEqual(cardNames("5H 8S"));
    expect(await shownCards(arash, PARI.name)).toEqual(cardNames("7S 5D"));
    expect(await myCards(arash)).toEqual(cardNames("5H 8S"));
    expect(await boardCards(admin)).toEqual(cardNames("QC 8C TS KS 2C"));
    expect(await potLines(admin)).toEqual([`Pot 54 | ${ARASH.name} · Pair`]);

    // The sheet has both hands and the second buy-in, and adds up to zero.
    await expect
      .poll(() => lineOf(pari, PARI.name))
      .toEqual(sheetLine(PARI.name, 40, 20, -20));
    expect(await lineOf(pari, ARASH.name)).toEqual(
      sheetLine(ARASH.name, 20, 64, 44),
    );
    expect(await lineOf(pari, ADMIN.name)).toEqual(
      sheetLine(ADMIN.name, 20, 16, -4),
    );
    expect((await handRows(pari)).slice(0, 2)).toEqual([
      ["4", ARASH.name, "54", "Pair"],
      ["3", ARASH.name, "36", "Two pair"],
    ]);
    expect(await sheetTotal(pari)).toBe(0);

    // Hand 5 deals her in again. It waits for Arash.
    await expect(button(arash, "Fold")).toBeVisible({ timeout: 30_000 });
    expect(await handNumber(arash)).toBe(5);
    expect(await myCards(pari)).toHaveLength(2);
  });

  test("a person leaves in a hand: the game folds for them, they take their chips, and the sheet adds up to zero", async () => {
    test.setTimeout(120_000);
    // It is Arash's turn in hand 5. He leaves.
    await arash
      .getByRole("button", { name: "Leave the table" })
      .first()
      .click();
    const question = arash.getByRole("dialog", { name: "Leave the table?" });
    await expect(
      question.getByText("You take your chips with you"),
    ).toBeVisible();
    await expect(
      question.getByText(
        "You bought in for 20 and leave with 64. That is 44 up.",
      ),
    ).toBeVisible();
    await expect(question.getByText(/A hand is in play/)).toBeVisible();
    await question.getByRole("button", { name: "Leave the table" }).click();
    await expect(lobby(arash)).toBeVisible();

    // His cards play on to the end of the hand. The stamp on his star
    // says that he left; the seat does not also say it in words.
    const hisSeat = pari.getByRole("group", { name: ARASH.name });
    await expect(hisSeat.locator(".left-stamp")).toHaveText("Left");
    await expect(hisSeat).not.toContainText("(left)");

    // The game folds for him. The admin folds the small blind, and Pari
    // wins the hand with no showdown.
    const inHand5 = (hand: number) => (hand === 5 ? "fold" : null);
    await playUntil(
      [
        { page: admin, plan: inHand5 },
        { page: pari, plan: inHand5 },
      ],
      async () => (await handRows(pari))[0]?.[0] === "5",
    );
    expect((await handRows(pari))[0]).toEqual([
      "5",
      PARI.name,
      "2",
      "no showdown",
    ]);
    // He stays on the sheet as a player who left, with what he took
    // away, and all lines together are still zero.
    expect(await lineOf(pari, `${ARASH.name} (left)`)).toEqual(
      sheetLine(`${ARASH.name} (left)`, 20, 64, 44),
    );
    expect(await lineOf(pari, PARI.name)).toEqual(
      sheetLine(PARI.name, 40, 21, -19),
    );
    expect(await lineOf(pari, ADMIN.name)).toEqual(
      sheetLine(ADMIN.name, 20, 15, -5),
    );
    expect(await sheetTotal(pari)).toBe(0);
    expect(await sheetTotal(admin)).toBe(0);

    // In the hand after it his seat is empty.
    await expect.poll(() => handNumber(pari), { timeout: 20_000 }).toBe(6);
    await expect(seat(pari, ARASH.name)).toHaveCount(0);
    await expect(seat(admin, ARASH.name)).toHaveCount(0);
    expect(
      await cloth(admin).getByText("Empty", { exact: true }).count(),
    ).toBeGreaterThanOrEqual(1);

    // In all these hands, no message of the server gave anyone the hole
    // cards of another seat that were not turned face up.
    expect(expectNoCardLeaked(records)).toBeGreaterThan(0);
  });
});

/** The two people of the shorter stories, each with their page. */
const two = () =>
  [
    { page: pari, name: PARI.name },
    { page: arash, name: ARASH.name },
  ] as const;

/** Open a table for two with no bots. Arash sits, the admin watches, Pari starts. */
async function startTableOfTwo(
  name: string,
  variant: "Pot-Limit Omaha" | "Five-Card Draw",
) {
  await openPokerTable(pari, {
    name,
    variant,
    seats: 2,
    buyIn: 100,
    bots: false,
  });
  await sitDownAt(arash, name);
  await admin.goto(pari.url());
  await expect(cloth(admin).getByText("You are watching")).toBeVisible();
  // A table of two is full: there is no seat to take.
  await expect(
    cloth(admin).getByText("No seat is free right now."),
  ).toBeVisible();
  await button(pari, "Start the first hand").click();
  await expect(scoreLine(admin)).toContainText("Hand 1");
}

/**
 * The end of a hand at the table of two: Arash wins and his cards lie
 * face up for Pari and for the watcher. Pari lost and does not show.
 */
async function expectArashWins(pot: number, hand: string, cards: string) {
  for (const page of [pari, arash, admin]) {
    await expect(showdown(page)).toBeVisible();
    expect(await potLines(page)).toEqual([
      `Pot ${pot} | ${ARASH.name} · ${hand}`,
    ]);
  }
  expect(await myCards(arash)).toEqual(cardNames(cards));
  expect(await shownCards(pari, ARASH.name)).toEqual(cardNames(cards));
  expect(await shownCards(admin, ARASH.name)).toEqual(cardNames(cards));
  // Pari's cards stay hidden from the others, and her page says so.
  await expect(cloth(pari).getByText(/· Not shown$/)).toBeVisible();
  await expect(cloth(arash).locator(".pk-seat__cards")).toHaveCount(0);
  await expect(cloth(admin).locator(".pk-seat__cards")).toHaveCount(1);
  await expect(seat(pari, ARASH.name)).toContainText(`+${pot}`);
  // The hand is on the sheet, and the sheet adds up to zero.
  await expect
    .poll(() => handRows(pari))
    .toEqual([["1", ARASH.name, String(pot), hand]]);
  expect(await sheetLines(pari)).toEqual([
    sheetLine(PARI.name, 100, 100 - pot / 2, -pot / 2),
    sheetLine(ARASH.name, 100, 100 + pot / 2, pot / 2),
  ]);
  expect(expectNoCardLeaked(records)).toBeGreaterThan(0);
}

test.describe("Pot-Limit Omaha", () => {
  test("two people play a hand: four cards, a raise of the pot at most, and a showdown", async () => {
    test.setTimeout(120_000);
    // Pari and the admin leave the Hold'em table. Arash left it before.
    for (const page of [pari, admin]) {
      await leaveTable(page);
      await expect(lobby(page)).toBeVisible();
    }
    await startTableOfTwo(OMAHA, "Pot-Limit Omaha");
    for (const { page } of two()) {
      await expect(scoreLine(page)).toContainText("Omaha");
      await expect(
        cloth(page).getByText("A hand uses exactly 2 of your 4 cards."),
      ).toBeVisible();
    }
    await expect.poll(() => myCards(pari)).toEqual(cardNames("7S AD 3H KH"));
    await expect.poll(() => myCards(arash)).toEqual(cardNames("AS 4D KS 3D"));

    // Pari has the button: with two players she is the small blind and
    // acts first. The most is the pot: 6, not all her chips.
    await expect(now(pari)).toContainText("1 to call · Pot limit: 6 at most");
    await expect(button(pari, "All-in")).toHaveCount(0);
    await button(pari, "Max").click();
    await press(pari, "Raise to 6");
    await expect(now(pari)).toContainText("You raised to 6");
    await expect(seat(arash, PARI.name)).toContainText("6");
    await expect(now(arash)).toContainText("4 to call · Pot limit: 18 at most");
    await press(arash, "Call 4");

    // The flop comes for everyone. No hole card lies face up yet.
    for (const page of [pari, arash, admin]) {
      await expect.poll(() => boardCards(page)).toEqual(cardNames("4S 8D 6S"));
      await expect(cloth(page).locator(".pk-seat__cards")).toHaveCount(0);
    }
    // Each reads the name of their own hand: two of their cards, three
    // of the board.
    await expect(cloth(arash).locator(".pk-me .pk-hand-name")).toHaveText(
      "Pair",
    );
    await expect(cloth(pari).locator(".pk-me .pk-hand-name")).toHaveText(
      "High card",
    );

    // They check to the end. Arash wins with two pair.
    await playUntil(
      two().map(({ page }) => ({ page, plan: "call" as const })),
      () => showdown(pari).isVisible(),
    );
    expect(await boardCards(pari)).toEqual(cardNames("4S 8D 6S 6D JH"));
    await expectArashWins(12, "Two pair", "AS 4D KS 3D");
  });
});

test.describe("Five-Card Draw", () => {
  test("two people play a hand: five cards, no board, the draw, and a showdown", async () => {
    test.setTimeout(120_000);
    // Both leave the Omaha table. The admin only watched it.
    for (const page of [pari, arash]) {
      await leaveTable(page);
      await expect(lobby(page)).toBeVisible();
    }
    await startTableOfTwo(DRAW, "Five-Card Draw");
    for (const { page } of two()) {
      await expect(scoreLine(page)).toContainText("Five-Card Draw");
      await expect(cloth(page).locator(".pk-board")).toHaveCount(0);
    }
    await expect.poll(() => myCards(pari)).toEqual(cardNames("7S AD 3H KH 8D"));
    await expect
      .poll(() => myCards(arash))
      .toEqual(cardNames("AS 4D KS 3D 4S"));
    await expect(cloth(admin).locator(".playing-card")).toHaveCount(0);

    // The first betting round: Pari calls the big blind, Arash checks.
    await press(pari, "Call 1");
    await press(arash, "Check");

    // The draw: Arash is first. He changes two cards: the other three
    // stay, and two new ones come. Pari and the watcher see only how
    // many he changed.
    await expect(now(arash)).toContainText("Change cards");
    const mine = cloth(arash).getByRole("group", { name: "Your cards" });
    await mine.getByRole("button", { name: "A Spades" }).click();
    await mine.getByRole("button", { name: "4 Diamonds" }).click();
    await expect(mine.getByRole("button", { pressed: true })).toHaveCount(2);
    await press(arash, "Change 2 cards");
    await expect(now(arash)).toContainText("You changed 2 cards");
    await expect(seat(pari, ARASH.name)).toContainText("Changed 2");
    await expect(seat(admin, ARASH.name)).toContainText("Changed 2");
    expect(await myCards(arash)).toEqual(cardNames("KS 3D 4S 6S 6D"));

    // Pari keeps all five.
    await expect(now(pari)).toContainText("Change cards");
    await press(pari, "Keep all 5");
    await expect(now(pari)).toContainText("You kept your cards");
    await expect(seat(arash, PARI.name)).toContainText("Kept all 5");
    expect(await myCards(pari)).toEqual(cardNames("7S AD 3H KH 8D"));

    // The second betting round: both check. Arash wins with his new pair.
    await press(arash, "Check");
    await press(pari, "Check");
    await expectArashWins(4, "Pair", "KS 3D 4S 6S 6D");
  });
});
