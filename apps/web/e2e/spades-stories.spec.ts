import { expect, test, type Page } from "@playwright/test";
import { adminPage, newMember, type Person } from "./people.ts";
import { playSpadesUntil } from "./spades.ts";
import { cloth, handCards, result } from "./table.ts";
import { leaveAll, leaveTable, openTable, sitDown } from "./tables.ts";

/*
 * Short stories of Spades on the real server, each at a table of its
 * own: a turn timer that runs out, a player who leaves, and a match with
 * a failed Nil and a failed Blind Nil that a team loses at 200 points
 * below zero. The test server deals the same cards in the first game of
 * every table (TEST_DEAL_SEED), so each story knows its cards. Everything goes through the
 * controls of the pages.
 */
test.describe.configure({ mode: "serial" });

const BEHROUZ: Person = {
  email: "spades-behrouz@e2e.test",
  name: "Behrouz",
  password: "behrouz-password-1",
};
const TARANEH: Person = {
  email: "spades-taraneh@e2e.test",
  name: "Taraneh",
  password: "taraneh-password-1",
};
const RAMIN: Person = {
  email: "spades-ramin@e2e.test",
  name: "Ramin",
  password: "ramin-password-1",
};

const KOUROSH: Person = {
  email: "spades-kourosh@e2e.test",
  name: "Kourosh",
  password: "kourosh-password-1",
};

let kourosh: Page;
let behrouz: Page;
let taraneh: Page;
let ramin: Page;

const spadeMark = (page: Page) =>
  cloth(page).getByRole("img", { name: /^Spades are/ });
/** The small line under my name: "You · Bid 3", "You · Won 1 of 3". */
const myLine = (page: Page) => page.locator(".my-seat .seat__sub");
/** The slip that says the time of a player ran out, and what the game did. */
const lateSlip = (page: Page) =>
  cloth(page).locator(".slip", { hasText: "ran out of time" });
const start = (page: Page) =>
  page.getByRole("button", { name: "Start the game" }).click();
const cardNames = (page: Page) =>
  handCards(page).evaluateAll((all) =>
    all.map((card) => card.getAttribute("aria-label")),
  );

test.beforeAll(async ({ browser }) => {
  // The admin of the run only invites here. Other groups of stories run
  // at the same time and seat the admin at their tables, and a person
  // has one seat. So the fourth player is a member of this file.
  const admin = await adminPage(browser);
  behrouz = await newMember(browser, admin, BEHROUZ);
  taraneh = await newMember(browser, admin, TARANEH);
  ramin = await newMember(browser, admin, RAMIN);
  kourosh = await newMember(browser, admin, KOUROSH);
  await admin.context().close();
});

/**
 * Hand 1 of the first game of a table, which the test server deals the
 * same every time: both people bid Nil. Behrouz takes a trick, so his
 * Nil fails. Taraneh takes none. His team is 168 points behind after it.
 */
async function playHandOfTwoNils(): Promise<void> {
  await playSpadesUntil(
    [
      { page: behrouz, bidding: { nil: true } },
      { page: taraneh, bidding: { nil: true } },
    ],
    () => result(behrouz).isVisible(),
  );
  await expect(result(behrouz).getByText("Hand 1")).toBeVisible();
  await expect(result(behrouz).getByText("You failed")).toBeVisible();
  await expect(
    result(behrouz).getByText(`${TARANEH.name} made it`),
  ).toBeVisible();
  await expect(result(behrouz).locator(".match-points b")).toHaveText([
    "−28",
    "140",
  ]);
}

test("a turn timer runs out: the game turns the cards up, bids and plays a card for the person", async () => {
  test.setTimeout(4 * 60_000);
  const table = { game: "Spades", name: "Spades with a timer" } as const;
  await openTable(behrouz, table, { timer: true });
  await sitDown(taraneh, table.name);
  await start(behrouz);
  await playHandOfTwoNils();

  // Hand 2: the cards of Behrouz are face down, and he does nothing from
  // here on. The two bots bid first. Then the turn is his.
  await expect(result(behrouz)).toBeHidden({ timeout: 10_000 });
  await expect(
    cloth(behrouz).getByText("Your cards are face down"),
  ).toBeVisible();
  await expect(behrouz.locator(".hand .playing-card--back")).toHaveCount(13);
  // In the last seconds of his turn the countdown shows on his page.
  // When his time runs out, the game turns his cards face up, and a slip
  // says so: to him, and by his name to her.
  await expect(behrouz.locator(".my-seat.is-count")).toBeVisible({
    timeout: 30_000,
  });
  await expect(lateSlip(behrouz)).toHaveText(
    "You ran out of timeThe game turned your cards face up.",
    { timeout: 30_000 },
  );
  await expect(lateSlip(taraneh)).toHaveText(
    `${BEHROUZ.name} ran out of timeThe game turned the cards of ${BEHROUZ.name} face up.`,
  );
  await expect(handCards(behrouz)).toHaveCount(13);
  await expect(behrouz.locator(".hand .playing-card--back")).toHaveCount(0);

  // The turn is still his: now he must bid. When his time runs out
  // again, the game bids 2 tricks for him. His seat says so on both
  // pages, and his controls are gone.
  await expect(lateSlip(behrouz)).toHaveText(
    "You ran out of timeThe game bid 2 for you.",
    { timeout: 30_000 },
  );
  await expect(lateSlip(taraneh)).toHaveText(
    `${BEHROUZ.name} ran out of timeThe game bid 2 for ${BEHROUZ.name}.`,
  );
  await expect(myLine(behrouz)).toHaveText("You · Bid 2");
  await expect(
    cloth(taraneh).locator(".seat", { hasText: BEHROUZ.name }),
  ).toContainText("Bid 2");
  await expect(behrouz.getByRole("button", { name: /^Bid \d+$/ })).toHaveCount(
    0,
  );

  // Taraneh bids and the play starts. Behrouz plays no card. When his
  // time runs out in his turn, the game plays the 3 of hearts for him.
  await playSpadesUntil(
    [{ page: taraneh }],
    async () => (await handCards(behrouz).count()) < 13,
  );
  await expect(spadeMark(behrouz)).toBeVisible();
  await expect(handCards(behrouz)).toHaveCount(12);
  await expect(lateSlip(behrouz)).toHaveText(
    "You ran out of timeThe game played 3 for you.",
  );
  await expect(
    lateSlip(behrouz).getByRole("img", { name: "3 Hearts" }),
  ).toBeVisible();
  await expect(lateSlip(taraneh)).toHaveText(
    `${BEHROUZ.name} ran out of timeThe game played 3 for ${BEHROUZ.name}.`,
  );
  await leaveAll([taraneh, behrouz]);
});

test("a player who leaves a match with bots gives the seat to a bot, and takes it back", async () => {
  test.setTimeout(90_000);
  const table = { game: "Spades", name: "Spades to leave" } as const;
  await openTable(behrouz, table);
  await sitDown(taraneh, table.name);
  await start(behrouz);
  await expect(handCards(taraneh)).toHaveCount(13);
  const cards = await cardNames(taraneh);

  // Taraneh leaves in the bidding. A bot plays on in her seat, for her.
  await leaveTable(taraneh, "A bot takes your seat");
  await expect(
    cloth(behrouz).getByText(`for ${TARANEH.name}`, { exact: true }),
  ).toBeVisible();
  await expect(
    cloth(behrouz).getByText(`${TARANEH.name} left the table`),
  ).toBeVisible();
  // The pad with the bids keeps her name on her row.
  await expect(
    cloth(behrouz).getByRole("rowheader", {
      name: TARANEH.name,
      exact: true,
    }),
  ).toBeVisible();

  // She comes back by the address of the table. The cloth is drawn
  // from the seat that was hers: the bot is at the bottom, "for you",
  // and her partner sits across. No card of a hand shows.
  await taraneh.goto(behrouz.url());
  await expect(
    cloth(taraneh).getByText("A bot plays in your seat"),
  ).toBeVisible();
  await expect(taraneh.locator(".my-seat")).toContainText("for you");
  await expect(cloth(taraneh).locator(".seat--n")).toContainText("Partner");
  await expect(
    cloth(taraneh).locator(".seat", { hasText: BEHROUZ.name }),
  ).not.toContainText("Partner");
  await expect(handCards(taraneh)).toHaveCount(0);

  // She takes the seat back from the lobby: the table is her table
  // there, with a button for it. The cards are hers again at once: the
  // same 13 cards, as no card is played in the bidding.
  await taraneh.goto("/");
  await expect(
    taraneh.getByRole("heading", { name: table.name }),
  ).toBeVisible();
  await taraneh.getByRole("button", { name: "Take my seat back" }).click();
  await expect(cloth(taraneh)).toBeVisible();
  await expect(handCards(taraneh)).toHaveCount(13);
  expect((await cardNames(taraneh)).sort()).toEqual([...cards].sort());
  await expect(
    cloth(behrouz).getByText(`for ${TARANEH.name}`, { exact: true }),
  ).toHaveCount(0);
  await expect(
    cloth(behrouz).locator(".seat__name", { hasText: TARANEH.name }),
  ).toBeVisible();
  await leaveAll([taraneh, behrouz]);
});

test("a player who leaves a match with no bots ends the match for everyone", async () => {
  test.setTimeout(90_000);
  const table = { game: "Spades", name: "Spades, people only" } as const;
  await openTable(behrouz, table, { bots: false });
  for (const page of [taraneh, ramin, kourosh]) await sitDown(page, table.name);
  await expect(cloth(behrouz).getByText("Everyone is here")).toBeVisible();
  await start(behrouz);
  for (const page of [behrouz, taraneh, ramin, kourosh]) {
    await expect(handCards(page)).toHaveCount(13);
  }

  // Ramin leaves. The question says what it means, and the match is over
  // for the three who stay: who left, and nobody can bid.
  await leaveTable(ramin, "The match ends for everyone");
  for (const page of [behrouz, taraneh, kourosh]) {
    await expect(result(page).getByText("Match ended")).toBeVisible();
    await expect(
      result(page).getByRole("heading", {
        name: `${RAMIN.name} left the table`,
      }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /^Bid \d+$/ })).toHaveCount(
      0,
    );
  }
  // Staying leads back to the table before a game, with a free seat.
  await result(behrouz)
    .getByRole("button", { name: "Stay and wait for a player" })
    .click();
  await expect(cloth(behrouz).getByText("Before the game")).toBeVisible();
  await expect(cloth(behrouz).getByText("1 seat is free")).toBeVisible();
  await leaveAll([taraneh, kourosh, behrouz]);
});

test("a Nil fails, a Blind Nil fails, and a bid of 13 loses the match at 200 below zero", async () => {
  test.setTimeout(5 * 60_000);
  const table = { game: "Spades", name: "Spades, far too high" } as const;
  await openTable(behrouz, table);
  await sitDown(taraneh, table.name);
  await start(behrouz);
  /** The two cells of a row of the result of a hand: mine first. */
  const row = (page: Page, name: string) =>
    result(page)
      .getByRole("row", { name: new RegExp(`^${name}`) })
      .getByRole("cell")
      .allTextContents();
  const blindNil = behrouz.getByRole("button", {
    name: "Blind Nil",
    exact: true,
  });

  // Hand 1: both bid Nil. Behrouz takes a trick and Taraneh takes none.
  // His partner made the bid of 7, so the title says so. The Nil has a
  // row of its own: it cost him 100 points and won her 100.
  await playHandOfTwoNils();
  await expect(result(behrouz).getByRole("heading")).toHaveText(
    "Your team made its bid",
  );
  expect(await row(behrouz, "Bid")).toEqual(["7 + Nil", "4 + Nil"]);
  expect(await row(behrouz, "Nil")).toEqual([
    "You failed−100",
    `${TARANEH.name} made it+100`,
  ]);
  expect(await row(behrouz, "Points")).toEqual(["−28", "+140"]);
  await expect(result(taraneh).getByText("You made it")).toBeVisible();
  await expect(
    result(taraneh).getByText(`${BEHROUZ.name} failed`),
  ).toBeVisible();

  // Hand 2: his team is 100 points or more behind, so his cards are
  // face down, and he may bid Blind Nil. Card backs lie in the place of
  // his hand: no card of his shows.
  await expect(result(behrouz)).toBeHidden({ timeout: 10_000 });
  await expect(
    cloth(behrouz).getByText("Your cards are face down"),
  ).toBeVisible();
  await expect(behrouz.locator(".hand .playing-card--back")).toHaveCount(13);
  await expect(handCards(behrouz)).toHaveCount(0);
  // The bots bid first. Then the choice is his: he reads how far behind
  // his team is, and bids Blind Nil in the place of a look.
  await expect(blindNil).toBeVisible();
  await expect(
    cloth(behrouz).getByText("Your team is 168 points behind"),
  ).toBeVisible();
  await blindNil.click();
  await expect(blindNil).toBeHidden();
  // The bid is made: his seat says so on both pages, and now he sees his
  // 13 cards.
  await expect(myLine(behrouz)).toHaveText("You · Blind Nil");
  await expect(
    cloth(taraneh).locator(".seat", { hasText: BEHROUZ.name }),
  ).toContainText("Blind Nil");
  await expect(handCards(behrouz)).toHaveCount(13);
  await expect(behrouz.locator(".hand .playing-card--back")).toHaveCount(0);

  // They play the hand. He takes 2 tricks, so the Blind Nil fails and
  // costs 200 points. His team is still above 200 below zero, so the
  // match goes on and the result of the hand shows.
  const players = [{ page: behrouz }, { page: taraneh }];
  await playSpadesUntil(players, () => result(behrouz).isVisible());
  await expect(result(behrouz).getByText("Hand 2")).toBeVisible();
  expect(await row(behrouz, "Bid")).toEqual(["5 + Blind Nil", "3"]);
  expect(await row(behrouz, "Tricks won")).toEqual(["9", "4"]);
  expect(await row(behrouz, "Nil")).toEqual(["You failed−200", "–"]);
  expect(await row(behrouz, "Points")).toEqual(["−146", "+31"]);
  await expect(result(behrouz).locator(".match-points b")).toHaveText([
    "−174",
    "171",
  ]);
  // Taraneh reads the same from her side, with his name.
  expect(await row(taraneh, "Bid")).toEqual(["3", "5 + Blind Nil"]);
  expect(await row(taraneh, "Nil")).toEqual([
    "–",
    `${BEHROUZ.name} failed−200`,
  ]);
  // The score sheet has a row for each of the two hands.
  await expect(
    behrouz.locator(".score-box .score-sheet__hands tbody tr"),
  ).toHaveCount(2);

  // Hand 3: his cards are face down again. This time he looks at them,
  // and bids 13 tricks. The team cannot make that, and loses the match:
  // it is 200 points or more below zero. Both read it from their side.
  await expect(result(behrouz)).toBeHidden({ timeout: 10_000 });
  await expect(
    cloth(behrouz).getByText("Your cards are face down"),
  ).toBeVisible();
  const taken = await playSpadesUntil(
    [{ page: behrouz, bidding: { tricks: 13 } }, { page: taraneh }],
    () => result(behrouz).isVisible(),
  );
  expect(taken.look).toBe(1);
  await expect(result(behrouz).getByText("Match over · 3 hands")).toBeVisible();
  await expect(result(behrouz).getByRole("heading")).toHaveText(
    "They won the match",
  );
  await expect(result(taraneh).getByRole("heading")).toHaveText(
    "Your team won the match",
  );
  // The score below zero is written with a true minus sign in front.
  await expect(result(behrouz).locator(".result__numbers b")).toHaveText([
    "−334",
    "221",
  ]);
  await expect(result(taraneh).locator(".result__numbers b")).toHaveText([
    "221",
    "−334",
  ]);
});
