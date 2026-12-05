import { expect, test, type Page } from "@playwright/test";
import { adminPage, lobby, newMember, type Person } from "./people.ts";
import {
  boardCards,
  button,
  cardNames,
  cloth,
  handRows,
  leaveTable,
  myCards,
  now,
  openPokerTable,
  playUntil,
  potLines,
  press,
  scoreLine,
  seat,
  sheetLine,
  sheetLines,
  showdown,
  shownCards,
  sitDownAt,
} from "./pokerTable.ts";

/*
 * Two ends of a poker hand that need certain cards, on the real server:
 * a showdown with a side pot, and a pot that two players share.
 *
 * The test server deals the same cards every time (TEST_DEAL_SEED, see
 * the README of the server). So each story knows who holds what, and
 * every person does one thing at each turn. Three people play, each in
 * a browser of their own.
 */
test.describe.configure({ mode: "serial" });

const PEYMAN: Person = {
  email: "pots-peyman@e2e.test",
  name: "Peyman",
  password: "peyman-password-1",
};
const SETAREH: Person = {
  email: "pots-setareh@e2e.test",
  name: "Setareh",
  password: "setareh-password-1",
};
const SHIRIN: Person = {
  email: "pots-shirin@e2e.test",
  name: "Shirin",
  password: "shirin-password-1",
};

let peyman: Page;
let setareh: Page;
let shirin: Page;
const everyone = () => [peyman, setareh, shirin];

test.beforeAll(async ({ browser }) => {
  const admin = await adminPage(browser);
  peyman = await newMember(browser, admin, PEYMAN);
  setareh = await newMember(browser, admin, SETAREH);
  shirin = await newMember(browser, admin, SHIRIN);
  await admin.context().close();
});

test("a showdown with a side pot: the player with the fewest chips wins the main pot, another the side pot", async () => {
  test.setTimeout(180_000);
  // A Hold'em table for three, with 20 chips each. Peyman sits at the
  // first seat, Setareh at the second, Shirin at the third.
  await openPokerTable(peyman, {
    name: "Side pot evening",
    variant: "No-Limit Hold’em",
    seats: 3,
    buyIn: 20,
    bots: false,
  });
  await sitDownAt(setareh, "Side pot evening");
  await sitDownAt(shirin, "Side pot evening");
  await expect(seat(peyman, SHIRIN.name)).toContainText("20");
  await press(peyman, "Start the first hand");

  // Hand 1 makes the chips unequal. Shirin has the button and acts
  // first: she raises to 6. Peyman calls with a pair of aces. Setareh folds.
  for (const page of everyone()) {
    await expect(scoreLine(page)).toContainText("Hand 1");
  }
  await expect.poll(() => myCards(peyman)).toEqual(cardNames("AS AD"));
  await expect.poll(() => myCards(shirin)).toEqual(cardNames("4D 3H"));
  await expect(now(shirin)).toContainText("2 to call");
  await button(shirin, "More").click();
  await press(shirin, "Raise to 6");
  await press(peyman, "Call 5");
  await press(setareh, "Fold");
  // They check the flop, the turn and the river. Peyman is first each time.
  for (const board of ["3D KH 4S", "3D KH 4S 8D", "3D KH 4S 8D 6S"]) {
    await expect.poll(() => boardCards(peyman)).toEqual(cardNames(board));
    await press(peyman, "Check");
    await press(shirin, "Check");
  }
  // Shirin's two pair beats the aces: she wins the pot of 14.
  for (const page of everyone()) {
    await expect(showdown(page)).toBeVisible();
    expect(await potLines(page)).toEqual([
      `Pot 14 | ${SHIRIN.name} · Two pair`,
    ]);
  }
  await expect
    .poll(() => sheetLines(peyman))
    .toEqual([
      sheetLine(PEYMAN.name, 20, 14, -6),
      sheetLine(SETAREH.name, 20, 18, -2),
      sheetLine(SHIRIN.name, 20, 28, 8),
    ]);

  // Hand 2. Peyman has the button and the fewest chips, and aces again.
  // He puts his 14 chips in. Setareh and Shirin call.
  await expect(button(peyman, "Fold")).toBeVisible({ timeout: 30_000 });
  for (const page of everyone()) {
    await expect(scoreLine(page)).toContainText("Hand 2");
  }
  expect(await myCards(peyman)).toEqual(cardNames("AS AH"));
  expect(await myCards(setareh)).toEqual(cardNames("6S TH"));
  expect(await myCards(shirin)).toEqual(cardNames("5C KD"));
  await button(peyman, "All-in").click();
  await press(peyman, "All-in 14");
  await expect(seat(setareh, PEYMAN.name).locator(".pk-bet--all")).toHaveText(
    "All-in 14",
  );
  await press(setareh, "Call 13");
  await press(shirin, "Call 12");

  // The flop. Peyman can bet no more, so his 42 chips in the middle are
  // the main pot. Setareh bets her last 4 chips, and Shirin calls: these
  // 8 chips are the side pot, and Peyman cannot win them.
  await expect.poll(() => boardCards(setareh)).toEqual(cardNames("QH TC QC"));
  await expect(cloth(setareh).locator(".pk-pot")).toContainText("Pot 42");
  await expect(cloth(setareh).locator(".pk-seat__cards")).toHaveCount(0);
  await button(setareh, "All-in").click();
  await press(setareh, "All-in 4");
  await press(shirin, "Call 4");

  // Nobody can bet any more: all three hands are turned face up, the
  // turn and the river come one after the other, and then the showdown
  // names both pots. Peyman wins the main pot, Setareh the side pot.
  for (const page of everyone()) {
    await expect(showdown(page)).toBeVisible({ timeout: 15_000 });
    expect(await potLines(page)).toEqual([
      `Main pot 42 | ${PEYMAN.name} · Full house`,
      `Side pot 8 | ${SETAREH.name} · Full house`,
    ]);
    expect(await boardCards(page)).toEqual(cardNames("QH TC QC 5S QS"));
  }
  expect(await shownCards(shirin, PEYMAN.name)).toEqual(cardNames("AS AH"));
  expect(await shownCards(shirin, SETAREH.name)).toEqual(cardNames("6S TH"));
  expect(await shownCards(peyman, SHIRIN.name)).toEqual(cardNames("5C KD"));
  await expect(seat(shirin, PEYMAN.name)).toContainText("+42");
  await expect(seat(shirin, SETAREH.name)).toContainText("+8");
  await expect(seat(peyman, SHIRIN.name)).toContainText("Full house");

  // The sheet names both winners of the hand, and adds up to zero.
  await expect
    .poll(async () => (await handRows(peyman))[0])
    .toEqual(["2", `${PEYMAN.name}, ${SETAREH.name}`, "50", "Full house"]);
  expect(await sheetLines(peyman)).toEqual([
    sheetLine(PEYMAN.name, 20, 42, 22),
    sheetLine(SETAREH.name, 20, 8, -12),
    sheetLine(SHIRIN.name, 20, 10, -10),
  ]);

  for (const page of everyone()) {
    await leaveTable(page);
    await expect(lobby(page)).toBeVisible();
  }
});

test("a split pot: two players hold the same hand and share the pot", async () => {
  test.setTimeout(120_000);
  // An Omaha table for four: the three people, and a bot at the last seat.
  await openPokerTable(peyman, {
    name: "Split pot evening",
    variant: "Pot-Limit Omaha",
    seats: 4,
    buyIn: 20,
    bots: true,
  });
  await sitDownAt(setareh, "Split pot evening");
  await sitDownAt(shirin, "Split pot evening");
  await press(peyman, "Seat a bot here");
  await expect(seat(shirin, "Bot")).toContainText("20");
  await press(peyman, "Start the first hand");

  // Peyman has the button. The bot is first and folds. The three people
  // call and check to the end.
  for (const page of everyone()) {
    await expect(scoreLine(page)).toContainText("Hand 1");
  }
  await expect.poll(() => myCards(peyman)).toEqual(cardNames("AD KH 6D 8S"));
  await expect.poll(() => myCards(setareh)).toEqual(cardNames("AS KS 4S JH"));
  await expect(seat(peyman, "Bot")).toContainText("Folded");
  await playUntil(
    everyone().map((page) => ({ page, plan: "call" as const })),
    () => showdown(peyman).isVisible(),
  );

  // Peyman and Setareh both hold aces and tens with a king: they share
  // the pot of 6, 3 chips each. Shirin lost and did not show.
  for (const page of everyone()) {
    await expect(showdown(page)).toBeVisible();
    expect(await potLines(page)).toEqual([
      `Pot 6 | ${SETAREH.name}, ${PEYMAN.name} · Two pair`,
    ]);
    expect(await boardCards(page)).toEqual(cardNames("AH 2C TD 7H TH"));
  }
  expect(await shownCards(shirin, PEYMAN.name)).toEqual(
    cardNames("AD KH 6D 8S"),
  );
  expect(await shownCards(shirin, SETAREH.name)).toEqual(
    cardNames("AS KS 4S JH"),
  );
  await expect(seat(shirin, PEYMAN.name)).toContainText("+3");
  await expect(seat(shirin, SETAREH.name)).toContainText("+3");
  await expect(cloth(shirin).getByText(/· Not shown$/)).toBeVisible();
  await expect(cloth(peyman).locator(".pk-seat__cards")).toHaveCount(1);

  // The sheet names both winners, and adds up to zero.
  await expect
    .poll(() => handRows(peyman))
    .toEqual([["1", `${SETAREH.name}, ${PEYMAN.name}`, "6", "Two pair"]]);
  expect(await sheetLines(peyman)).toEqual([
    sheetLine(PEYMAN.name, 20, 21, 1),
    sheetLine(SETAREH.name, 20, 21, 1),
    sheetLine(SHIRIN.name, 20, 18, -2),
    sheetLine("Bots", 20, 20, 0),
  ]);
});
