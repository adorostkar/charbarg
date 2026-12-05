import { expect, test, type Page } from "@playwright/test";
import { adminPage, lobby, newMember, type Person } from "./people.ts";
import {
  button,
  cloth,
  expectNoCardLeaked,
  handNumber,
  lastHands,
  leaveTable,
  myCards,
  now,
  openPokerTable,
  playUntil,
  recordGames,
  scoreLine,
  seat,
  sheetLines,
  showdown,
  shownCards,
  sitDownAt,
  takeTurn,
  type Player,
} from "./pokerTable.ts";
import { ADMIN } from "./server.ts";

/*
 * Poker on the real server: two people in two browsers, a bot, and a
 * third person who first watches and then sits down. Everything goes
 * through the controls of the pages, at the pace of a person.
 *
 * Then one shorter story each for Omaha and Five-Card Draw.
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

const isAsked = (page: Page) => button(page, "Fold").isVisible();
/** The hand on the cloth is over: its end shows. */
const handOver = async (page: Page) =>
  /Next hand|out of chips|starts soon|Waiting for players/.test(
    await now(page).innerText(),
  );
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

    // Pari starts. Everyone sees hand 1. The players get two cards each.
    await button(pari, "Start the first hand").click();
    for (const page of [pari, arash, admin]) {
      await expect(scoreLine(page)).toContainText("Hand 1");
      await expect(scoreLine(page)).toContainText("Blinds 1 / 2");
      await expect(cloth(page).locator(".pk-pot")).toContainText("Pot");
    }
    expect(await myCards(pari)).toHaveLength(2);
    expect(await myCards(arash)).toHaveLength(2);
    expect(await myCards(pari)).not.toEqual(await myCards(arash));
  });

  test("a person folds, a page goes away and comes back in the middle of a hand, and hidden cards stay hidden", async () => {
    test.setTimeout(180_000);
    let folded = false;
    let cameBack = false;
    while (!(folded && cameBack)) {
      if (await isAsked(arash)) {
        if (folded) {
          await takeTurn(arash, "call");
        } else {
          // Arash folds: his cards are gone, and everyone sees it.
          await button(arash, "Fold").click();
          await expect(button(arash, "Fold")).toBeHidden();
          // If his fold ends the hand, the line says when the next one comes.
          await expect(now(arash)).toContainText(/You folded|Next hand/);
          await expect(seat(pari, ARASH.name)).toContainText("Folded");
          await expect(seat(admin, ARASH.name)).toContainText("Folded");
          expect(await myCards(arash)).toHaveLength(0);
          folded = true;
        }
      } else if (await isAsked(pari)) {
        if (!cameBack) {
          // The hand waits for Pari. The person who watches holds no
          // cards, and no card of a player lies face up on their page.
          const cards = await myCards(pari);
          expect(cards).toHaveLength(2);
          await expect(
            cloth(admin).getByRole("group", { name: "Your cards" }),
          ).toHaveCount(0);
          await expect(cloth(admin).locator(".pk-seat__cards")).toHaveCount(0);
          for (const name of cards) {
            await expect(admin.locator(`[aria-label="${name}"]`)).toHaveCount(
              0,
            );
            await expect(arash.locator(`[aria-label="${name}"]`)).toHaveCount(
              0,
            );
          }
          // Pari loses her page. Arash sees that she is away. She comes
          // back to the same hand, with the same cards, and it is still
          // her turn.
          const hand = await handNumber(pari);
          const pot = await cloth(pari).locator(".pk-pot").innerText();
          const address = pari.url();
          await pari.goto("about:blank");
          await expect(seat(arash, PARI.name)).toContainText("Reconnecting");
          await pari.goto(address);
          await expect(button(pari, "Fold")).toBeVisible();
          expect(await myCards(pari)).toEqual(cards);
          expect(await handNumber(pari)).toBe(hand);
          await expect(cloth(pari).locator(".pk-pot")).toHaveText(pot);
          await expect(seat(arash, PARI.name)).not.toContainText(
            "Reconnecting",
          );
          cameBack = true;
        }
        await takeTurn(pari, "call");
      } else {
        // A bot plays, or the end of a hand is shown.
        await pari.waitForTimeout(150);
      }
    }
    // The hand is played to its end, and it is on the sheet.
    const players: Player[] = [
      { page: pari, style: "call" },
      { page: arash, style: "call" },
    ];
    await playUntil(players, () => handOver(pari));
    await expect(lastHands(pari).first()).toBeVisible();
    expect(await sheetTotal(pari)).toBe(0);
    expect(await sheetTotal(admin)).toBe(0);
  });

  test("a person who watches sits down during a hand and gets cards in the next one", async () => {
    test.setTimeout(180_000);
    const players: Player[] = [
      { page: pari, style: "call" },
      { page: arash, style: "call" },
    ];
    // A new hand is in play and waits for a person.
    const last = await handNumber(pari);
    await playUntil(
      players,
      async () =>
        (await handNumber(pari)) > last &&
        ((await isAsked(pari)) || (await isAsked(arash))),
    );
    const hand = await handNumber(pari);

    // The admin takes the free seat. They hold no cards in this hand.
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
    expect(await handNumber(pari)).toBe(hand);
    expect(
      (await sheetLines(pari)).find((line) => line.name === ADMIN.name),
    ).toMatchObject({ boughtIn: BUY_IN, net: 0 });

    // The next hand deals them in.
    players.push({ page: admin, style: "fold" });
    await playUntil(players, async () => (await handNumber(admin)) > hand);
    await expect
      .poll(async () => (await myCards(admin)).length, { timeout: 15_000 })
      .toBe(2);
    await expect(seat(pari, ADMIN.name)).not.toContainText("Sitting out");
  });

  test("all chips go in: a showdown with the cards face up, a person runs out of chips and buys in again", async () => {
    test.setTimeout(240_000);
    // Pari and Arash put all their chips in, hand after hand, until one
    // of them has none left. The admin stays out of it.
    const out = (page: Page) =>
      cloth(page).getByText("You are out of chips").isVisible();
    let broke: Page | null = null;
    while (!broke) {
      broke = (await out(pari)) ? pari : (await out(arash)) ? arash : null;
      if (broke) break;
      const acted = [
        await takeTurn(pari, "shove", { rebuy: false }),
        await takeTurn(arash, "shove", { rebuy: false }),
        await takeTurn(admin, "fold"),
      ];
      if (!acted.includes(true)) await pari.waitForTimeout(150);
    }
    const [loser, other] =
      broke === pari
        ? ([PARI, { page: arash, ...ARASH }] as const)
        : ([ARASH, { page: pari, ...PARI }] as const);

    // The hand ended with a showdown. The winner's cards lie face up. If
    // the cards of the other person lie face up, they are the cards
    // that person holds.
    await expect(showdown(broke)).toBeVisible();
    await expect(showdown(admin)).toBeVisible();
    const [shown, held, faceUp] = await Promise.all([
      shownCards(broke, other.name),
      myCards(other.page),
      cloth(broke).locator(".pk-seat__cards").count(),
    ]);
    expect(faceUp).toBeGreaterThanOrEqual(1);
    if (shown.length > 0) expect(shown).toEqual(held);

    // Out of chips: the seat stays, and the table offers the buy-in.
    await expect(
      cloth(broke).getByText(
        new RegExp(`You have bought in for ${MONEY}\\d+ at this table\\.`),
      ),
    ).toBeVisible();
    const line = async () =>
      (await sheetLines(broke!)).find((one) => one.name === loser.name)!;
    await expect.poll(async () => (await line()).chips).toBe(0);
    const before = await line();
    await button(broke, new RegExp(`^Buy in again · ${MONEY}20$`)).click();
    await expect(cloth(broke).getByText("You are out of chips")).toBeHidden();
    await expect
      .poll(async () => (await line()).boughtIn)
      .toBe(before.boughtIn + BUY_IN);
    expect((await line()).chips).toBe(BUY_IN);
    expect(await sheetTotal(broke)).toBe(0);

    // They get cards again in a hand that follows.
    const hand = await handNumber(broke);
    const players: Player[] = [
      { page: pari, style: "call" },
      { page: arash, style: "call" },
      { page: admin, style: "fold" },
    ];
    await playUntil(
      players,
      async () =>
        (await handNumber(broke!)) > hand &&
        (await myCards(broke!)).length === 2,
    );
  });

  test("a person leaves with their chips, and the sheet still adds up to zero", async () => {
    test.setTimeout(180_000);
    const leftIn = await handNumber(pari);
    await arash
      .getByRole("button", { name: "Leave the table" })
      .first()
      .click();
    const question = arash.getByRole("dialog", { name: "Leave the table?" });
    await expect(
      question.getByText("You take your chips with you"),
    ).toBeVisible();
    await expect(
      question.getByText(/You bought in for \d+ and leave with \d+\./),
    ).toBeVisible();
    await question.getByRole("button", { name: "Leave the table" }).click();
    await expect(lobby(arash)).toBeVisible();

    // The others play on. If Arash left in a hand, his cards stay on the
    // cloth and the game plays them to the end of that hand. In the hand
    // after it his seat is empty.
    const players: Player[] = [
      { page: pari, style: "call" },
      { page: admin, style: "fold" },
    ];
    await playUntil(players, async () => (await handNumber(pari)) > leftIn);
    await expect(seat(pari, ARASH.name)).toHaveCount(0);
    await expect(seat(admin, ARASH.name)).toHaveCount(0);
    expect(
      await cloth(admin).getByText("Empty", { exact: true }).count(),
    ).toBeGreaterThanOrEqual(1);
    // He stays on the sheet as a player who left, with what he took
    // away, and all lines together are still zero.
    const lines = await sheetLines(pari);
    expect(lines.map((line) => line.name)).toContain(`${ARASH.name} (left)`);
    expect(lines.reduce((sum, line) => sum + line.net, 0)).toBe(0);
    expect(await sheetTotal(admin)).toBe(0);
    // Every hand that ended is on the list, the newest first.
    expect(await lastHands(pari).count()).toBeGreaterThanOrEqual(3);

    // In all these hands, no message of the server gave anyone the hole
    // cards of another seat that were not turned face up.
    expect(expectNoCardLeaked(records)).toBeGreaterThan(0);
  });
});

/** The cards of the board that lie face up. */
const boardCards = (page: Page) =>
  cloth(page).locator(".pk-board .playing-card:not(.pk-board__gap)");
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
 * The end of a hand with a showdown, at a table of two. The winner's
 * cards lie face up. The other player may give up their cards without
 * showing them. Every card that lies face up is a card its player holds,
 * and the person who watches sees the same as the players.
 */
async function expectTrueShowdown(cards: number) {
  const [first, second] = two();
  await expect(showdown(first.page)).toBeVisible();
  const [ofSecond, heldBySecond, ofFirst, heldByFirst, watcherOfFirst] =
    await Promise.all([
      shownCards(first.page, second.name),
      myCards(second.page),
      shownCards(second.page, first.name),
      myCards(first.page),
      shownCards(admin, first.name),
    ]);
  expect(heldByFirst).toHaveLength(cards);
  expect(heldBySecond).toHaveLength(cards);
  expect(ofFirst.length + ofSecond.length).toBeGreaterThanOrEqual(cards);
  if (ofSecond.length > 0) expect(ofSecond).toEqual(heldBySecond);
  if (ofFirst.length > 0) expect(ofFirst).toEqual(heldByFirst);
  expect(watcherOfFirst).toEqual(ofFirst);
  // A player who did not show reads that on their own page.
  for (const [player, shown] of [
    [first, ofFirst],
    [second, ofSecond],
  ] as const) {
    await expect(cloth(player.page).getByText(/· Not shown$/)).toHaveCount(
      shown.length > 0 ? 0 : 1,
    );
  }
  // The hand is on the sheet, and the sheet adds up to zero.
  await expect(lastHands(first.page)).toHaveCount(1);
  expect(await sheetTotal(first.page)).toBe(0);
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
      await expect.poll(async () => (await myCards(page)).length).toBe(4);
      await expect(
        cloth(page).getByText("A hand uses exactly 2 of your 4 cards."),
      ).toBeVisible();
    }

    // The small blind acts first. The most is the pot: 6, not all chips.
    await expect
      .poll(async () => (await isAsked(pari)) || (await isAsked(arash)))
      .toBe(true);
    const [opener, caller] = (await isAsked(pari))
      ? two()
      : [two()[1], two()[0]];
    await expect(now(opener.page)).toContainText(
      "1 to call · Pot limit: 6 at most",
    );
    await expect(button(opener.page, "All-in")).toHaveCount(0);
    await button(opener.page, "Max").click();
    await button(opener.page, "Raise to 6").click();
    await expect(now(opener.page)).toContainText("You raised to 6");
    await expect(seat(caller.page, opener.name)).toContainText("6");
    await expect(now(caller.page)).toContainText(
      /4 to call · Pot limit: \d+ at most/,
    );
    await button(caller.page, "Call 4").click();

    // The flop comes for everyone. No hole card lies face up yet.
    for (const page of [pari, arash, admin]) {
      await expect(boardCards(page)).toHaveCount(3);
      await expect(cloth(page).locator(".pk-seat__cards")).toHaveCount(0);
    }
    await expect(cloth(pari).locator(".pk-me .pk-hand-name")).not.toBeEmpty();

    // They check to the end. Both hands of four cards are turned face up.
    await playUntil(
      two().map(({ page }) => ({ page, style: "call" as const })),
      () => showdown(pari).isVisible(),
    );
    await expect(boardCards(pari)).toHaveCount(5);
    await expectTrueShowdown(4);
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
      await expect.poll(async () => (await myCards(page)).length).toBe(5);
      await expect(cloth(page).locator(".pk-board")).toHaveCount(0);
    }
    await expect(cloth(admin).locator(".playing-card")).toHaveCount(0);

    // The first betting round: they call and check. Then the draw.
    const drawing = (page: Page) => button(page, "Keep all 5").isVisible();
    while (!((await drawing(pari)) || (await drawing(arash)))) {
      const acted = [
        await takeTurn(pari, "call", { draw: false }),
        await takeTurn(arash, "call", { draw: false }),
      ];
      if (!acted.includes(true)) await pari.waitForTimeout(150);
    }
    const [first, second] = (await drawing(pari))
      ? two()
      : [two()[1], two()[0]];

    // The first player changes two cards: the other three stay, and two
    // new ones come. The other player sees only how many were changed.
    await expect(now(first.page)).toContainText("Change cards");
    const before = await myCards(first.page);
    const mine = cloth(first.page).getByRole("group", { name: "Your cards" });
    await mine.getByRole("button").nth(0).click();
    await mine.getByRole("button").nth(1).click();
    await expect(mine.getByRole("button", { pressed: true })).toHaveCount(2);
    await button(first.page, "Change 2 cards").click();
    await expect(now(first.page)).toContainText("You changed 2 cards");
    await expect(seat(second.page, first.name)).toContainText("Changed 2");
    await expect(seat(admin, first.name)).toContainText("Changed 2");
    const after = await myCards(first.page);
    expect(after).toHaveLength(5);
    expect(after.slice(0, 3)).toEqual(before.slice(2));
    expect(after).not.toContain(before[0]);
    expect(after).not.toContain(before[1]);

    // The second player keeps all five.
    await expect(now(second.page)).toContainText("Change cards");
    await button(second.page, "Keep all 5").click();
    await expect(button(second.page, "Keep all 5")).toBeHidden();
    await expect(seat(first.page, second.name)).toContainText("Kept all 5");

    // The second betting round, then both hands of five are face up.
    await playUntil(
      two().map(({ page }) => ({ page, style: "call" as const })),
      () => showdown(pari).isVisible(),
    );
    await expectTrueShowdown(5);
  });
});
