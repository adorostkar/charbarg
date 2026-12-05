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

const KIAN: Person = {
  email: "pots-kian@e2e.test",
  name: "Kian",
  password: "kian-password-1",
};
const YASAMAN: Person = {
  email: "pots-yasaman@e2e.test",
  name: "Yasaman",
  password: "yasaman-password-1",
};
const SHIRIN: Person = {
  email: "pots-shirin@e2e.test",
  name: "Shirin",
  password: "shirin-password-1",
};

let kian: Page;
let yasaman: Page;
let shirin: Page;
const everyone = () => [kian, yasaman, shirin];

test.beforeAll(async ({ browser }) => {
  const admin = await adminPage(browser);
  kian = await newMember(browser, admin, KIAN);
  yasaman = await newMember(browser, admin, YASAMAN);
  shirin = await newMember(browser, admin, SHIRIN);
  await admin.context().close();
});

test("a showdown with a side pot: the player with the fewest chips wins the main pot, another the side pot", async () => {
  test.setTimeout(180_000);
  // A Hold'em table for three, with 20 chips each. Kian sits at the
  // first seat, Yasaman at the second, Shirin at the third.
  await openPokerTable(kian, {
    name: "Side pot evening",
    variant: "No-Limit Hold’em",
    seats: 3,
    buyIn: 20,
    bots: false,
  });
  await sitDownAt(yasaman, "Side pot evening");
  await sitDownAt(shirin, "Side pot evening");
  await expect(seat(kian, SHIRIN.name)).toContainText("20");
  await press(kian, "Start the first hand");

  // Hand 1 makes the chips unequal. Shirin has the button and acts
  // first: she raises to 6. Kian calls with a pair of aces. Yasaman folds.
  for (const page of everyone()) {
    await expect(scoreLine(page)).toContainText("Hand 1");
  }
  await expect.poll(() => myCards(kian)).toEqual(cardNames("AS AD"));
  await expect.poll(() => myCards(shirin)).toEqual(cardNames("4D 3H"));
  await expect(now(shirin)).toContainText("2 to call");
  await button(shirin, "More").click();
  await press(shirin, "Raise to 6");
  await press(kian, "Call 5");
  await press(yasaman, "Fold");
  // They check the flop, the turn and the river. Kian is first each time.
  for (const board of ["3D KH 4S", "3D KH 4S 8D", "3D KH 4S 8D 6S"]) {
    await expect.poll(() => boardCards(kian)).toEqual(cardNames(board));
    await press(kian, "Check");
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
    .poll(() => sheetLines(kian))
    .toEqual([
      sheetLine(KIAN.name, 20, 14, -6),
      sheetLine(YASAMAN.name, 20, 18, -2),
      sheetLine(SHIRIN.name, 20, 28, 8),
    ]);

  // Hand 2. Kian has the button and the fewest chips, and aces again.
  // He puts his 14 chips in. Yasaman and Shirin call.
  await expect(button(kian, "Fold")).toBeVisible({ timeout: 30_000 });
  for (const page of everyone()) {
    await expect(scoreLine(page)).toContainText("Hand 2");
  }
  expect(await myCards(kian)).toEqual(cardNames("AS AH"));
  expect(await myCards(yasaman)).toEqual(cardNames("6S TH"));
  expect(await myCards(shirin)).toEqual(cardNames("5C KD"));
  await button(kian, "All-in").click();
  await press(kian, "All-in 14");
  await expect(seat(yasaman, KIAN.name).locator(".pk-bet--all")).toHaveText(
    "All-in 14",
  );
  await press(yasaman, "Call 13");
  await press(shirin, "Call 12");

  // The flop. Kian can bet no more, so his 42 chips in the middle are
  // the main pot. Yasaman bets her last 4 chips, and Shirin calls: these
  // 8 chips are the side pot, and Kian cannot win them.
  await expect.poll(() => boardCards(yasaman)).toEqual(cardNames("QH TC QC"));
  await expect(cloth(yasaman).locator(".pk-pot")).toContainText("Pot 42");
  await expect(cloth(yasaman).locator(".pk-seat__cards")).toHaveCount(0);
  await button(yasaman, "All-in").click();
  await press(yasaman, "All-in 4");
  await press(shirin, "Call 4");

  // Nobody can bet any more: all three hands are turned face up, the
  // turn and the river come one after the other, and then the showdown
  // names both pots. Kian wins the main pot, Yasaman the side pot.
  for (const page of everyone()) {
    await expect(showdown(page)).toBeVisible({ timeout: 15_000 });
    expect(await potLines(page)).toEqual([
      `Main pot 42 | ${KIAN.name} · Full house`,
      `Side pot 8 | ${YASAMAN.name} · Full house`,
    ]);
    expect(await boardCards(page)).toEqual(cardNames("QH TC QC 5S QS"));
  }
  expect(await shownCards(shirin, KIAN.name)).toEqual(cardNames("AS AH"));
  expect(await shownCards(shirin, YASAMAN.name)).toEqual(cardNames("6S TH"));
  expect(await shownCards(kian, SHIRIN.name)).toEqual(cardNames("5C KD"));
  await expect(seat(shirin, KIAN.name)).toContainText("+42");
  await expect(seat(shirin, YASAMAN.name)).toContainText("+8");
  await expect(seat(kian, SHIRIN.name)).toContainText("Full house");

  // The sheet names both winners of the hand, and adds up to zero.
  await expect
    .poll(async () => (await handRows(kian))[0])
    .toEqual(["2", `${KIAN.name}, ${YASAMAN.name}`, "50", "Full house"]);
  expect(await sheetLines(kian)).toEqual([
    sheetLine(KIAN.name, 20, 42, 22),
    sheetLine(YASAMAN.name, 20, 8, -12),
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
  await openPokerTable(kian, {
    name: "Split pot evening",
    variant: "Pot-Limit Omaha",
    seats: 4,
    buyIn: 20,
    bots: true,
  });
  await sitDownAt(yasaman, "Split pot evening");
  await sitDownAt(shirin, "Split pot evening");
  await press(kian, "Seat a bot here");
  await expect(seat(shirin, "Bot")).toContainText("20");
  await press(kian, "Start the first hand");

  // Kian has the button. The bot is first and folds. The three people
  // call and check to the end.
  for (const page of everyone()) {
    await expect(scoreLine(page)).toContainText("Hand 1");
  }
  await expect.poll(() => myCards(kian)).toEqual(cardNames("AD KH 6D 8S"));
  await expect.poll(() => myCards(yasaman)).toEqual(cardNames("AS KS 4S JH"));
  await expect(seat(kian, "Bot")).toContainText("Folded");
  await playUntil(
    everyone().map((page) => ({ page, plan: "call" as const })),
    () => showdown(kian).isVisible(),
  );

  // Kian and Yasaman both hold aces and tens with a king: they share
  // the pot of 6, 3 chips each. Shirin lost and did not show.
  for (const page of everyone()) {
    await expect(showdown(page)).toBeVisible();
    expect(await potLines(page)).toEqual([
      `Pot 6 | ${YASAMAN.name}, ${KIAN.name} · Two pair`,
    ]);
    expect(await boardCards(page)).toEqual(cardNames("AH 2C TD 7H TH"));
  }
  expect(await shownCards(shirin, KIAN.name)).toEqual(cardNames("AD KH 6D 8S"));
  expect(await shownCards(shirin, YASAMAN.name)).toEqual(
    cardNames("AS KS 4S JH"),
  );
  await expect(seat(shirin, KIAN.name)).toContainText("+3");
  await expect(seat(shirin, YASAMAN.name)).toContainText("+3");
  await expect(cloth(shirin).getByText(/· Not shown$/)).toBeVisible();
  await expect(cloth(kian).locator(".pk-seat__cards")).toHaveCount(1);

  // The sheet names both winners, and adds up to zero.
  await expect
    .poll(() => handRows(kian))
    .toEqual([["1", `${YASAMAN.name}, ${KIAN.name}`, "6", "Two pair"]]);
  expect(await sheetLines(kian)).toEqual([
    sheetLine(KIAN.name, 20, 21, 1),
    sheetLine(YASAMAN.name, 20, 21, 1),
    sheetLine(SHIRIN.name, 20, 18, -2),
    sheetLine("Bots", 20, 20, 0),
  ]);
});
