import { expect, test, type Page } from "@playwright/test";
import { adminPage, newMember, type Person } from "./people.ts";
import { playSpadesUntil, takeSpadesTurn } from "./spades.ts";
import { cloth, handCards, result, turnLine } from "./table.ts";

/*
 * Live play of Spades on the real server: two people in two browsers,
 * two bots, and a third person who watches. Everything goes through the
 * controls of the pages, at the pace of a person.
 *
 * Nasrin bids a number of tricks. Saman bids Nil.
 */
test.describe.configure({ mode: "serial" });

const NASRIN: Person = {
  email: "spades-nasrin@e2e.test",
  name: "Nasrin",
  password: "nasrin-password-1",
};
const SAMAN: Person = {
  email: "spades-saman@e2e.test",
  name: "Saman",
  password: "saman-password-1",
};
const TABLE = "Spades table";

let admin: Page;
let nasrin: Page;
let saman: Page;
const players = () =>
  [{ page: nasrin }, { page: saman, bidding: { nil: true } }] as const;

/** The face-up cards on a page that do not lie in the trick. */
const cardsNotInTrick = (page: Page) =>
  cloth(page).locator(".playing-card:not(.trick__card)");
/** The tricks won and bid beside a team name: "3/7". */
const teamTricks = (page: Page) =>
  page.locator(".score-line .hand-points").allTextContents();
const spadeMark = (page: Page) =>
  cloth(page).getByRole("img", { name: /^Spades are/ });

test.beforeAll(async ({ browser }) => {
  admin = await adminPage(browser);
  nasrin = await newMember(browser, admin, NASRIN);
  saman = await newMember(browser, admin, SAMAN);
});

test("two people sit at a Spades table, bots take the other seats, and the bidding starts", async () => {
  test.setTimeout(60_000);
  await nasrin.getByRole("button", { name: "New table" }).click();
  const form = nasrin.getByRole("dialog", { name: "New table" });
  await form.getByRole("button", { name: "Spades" }).click();
  await form.getByLabel("Table name").fill(TABLE);
  await form.getByRole("button", { name: "Bots may fill them" }).click();
  await form.getByRole("button", { name: "Open the table" }).click();
  await expect(cloth(nasrin).getByText("Before the game")).toBeVisible();
  await expect(cloth(nasrin).getByText(/^Match to 500 points/)).toBeVisible();

  await saman
    .locator("article", { hasText: TABLE })
    .getByRole("button", { name: "Sit down" })
    .click();
  await expect(
    cloth(nasrin).getByText(SAMAN.name, { exact: true }),
  ).toBeVisible();
  // The admin comes to watch, by the address of the table.
  await admin.goto(nasrin.url());
  await expect(
    cloth(admin).getByText(NASRIN.name, { exact: true }),
  ).toBeVisible();

  await nasrin.getByRole("button", { name: "Start the game" }).click();
  for (const page of [nasrin, saman, admin]) {
    await expect(
      cloth(page).locator(".seat__name", { hasText: "Bot" }),
    ).toHaveCount(2);
    await expect(cloth(page).getByText("Bids", { exact: true })).toBeVisible();
    // The two bots are numbered, also in the pad with the bids.
    for (const bot of ["Bot 1", "Bot 2"]) {
      await expect(
        cloth(page).locator(".seat__name", { hasText: bot }),
      ).toHaveCount(1);
      await expect(
        cloth(page).getByRole("rowheader", { name: bot, exact: true }),
      ).toBeVisible();
    }
  }
  // Each player holds 13 cards, face up: nobody is far behind in the
  // first hand. The watcher holds none.
  await expect(handCards(nasrin)).toHaveCount(13);
  await expect(handCards(saman)).toHaveCount(13);
  await expect(cardsNotInTrick(admin)).toHaveCount(0);
});

test("the bidding: one person bids a number, the other bids Nil, and everyone sees it", async () => {
  test.setTimeout(60_000);
  // They bid until the first card can be played: the spade mark shows.
  await playSpadesUntil(players(), async () => {
    expect(await cardsNotInTrick(admin).count()).toBe(0);
    return spadeMark(nasrin).isVisible();
  });
  // Saman bid Nil: all three pages say so at his seat.
  await expect(cloth(nasrin).getByText("Nil · won 0")).toBeVisible();
  await expect(cloth(admin).getByText("Nil · won 0")).toBeVisible();
  await expect(cloth(saman).getByText("You · Nil · won 0")).toBeVisible();
  // Nasrin bid the number her controls started at.
  await expect(cloth(nasrin).getByText(/^You · Won 0 of \d+$/)).toBeVisible();
  // No spade was played yet, and the score line counts the tricks.
  for (const page of [nasrin, saman, admin]) {
    await expect(spadeMark(page)).toHaveAccessibleName(
      "Spades are not broken yet",
    );
  }
  expect(
    (await teamTricks(nasrin)).every((text) => /^0\/\d+$/.test(text)),
  ).toBe(true);
});

test("they play the hand to its end, with a new connection, and a watcher who never gets a card", async () => {
  test.setTimeout(180_000);
  // They play until Saman holds 8 cards or fewer.
  await playSpadesUntil(players(), async () => {
    expect(await cardsNotInTrick(admin).count()).toBe(0);
    return (await handCards(saman).count()) <= 8;
  });
  // Both players see the same two counts, each from their own side.
  const [we, they] = await teamTricks(nasrin);
  await expect.poll(() => teamTricks(saman)).toEqual([they, we]);

  // Saman loses his page in the middle of the hand. Nasrin sees that he
  // is away. He comes back to the same hand, with his Nil, and plays on.
  const cardsBefore = await handCards(saman).count();
  const address = saman.url();
  await saman.goto("about:blank");
  await expect(cloth(nasrin).getByText("Reconnecting")).toBeVisible();
  await saman.goto(address);
  await expect(cloth(nasrin).getByText("Reconnecting")).toHaveCount(0);
  await expect(handCards(saman).first()).toBeVisible();
  expect(await handCards(saman).count()).toBeLessThanOrEqual(cardsBefore);
  await expect(cloth(saman).getByText(/^You · Nil · won \d+$/)).toBeVisible();
  await expect(spadeMark(saman)).toBeVisible();

  // The hand is played to its end: all see the result, each from their side.
  await playSpadesUntil(players(), async () => {
    expect(await cardsNotInTrick(admin).count()).toBe(0);
    return result(nasrin).isVisible();
  });
  for (const page of [nasrin, saman, admin]) {
    await expect(result(page).getByText("Hand 1")).toBeVisible();
  }
  /** The two cells of a row of the result: mine first. */
  const row = async (page: Page, name: string) =>
    result(page)
      .getByRole("row", { name: new RegExp(`^${name}`) })
      .getByRole("cell")
      .allTextContents();
  // The test server deals the same cards in the first game of every
  // table. With these cards Nasrin bids 1 and her partner 7, and they
  // win 9 of the 13 tricks. Saman takes no trick.
  expect(await row(nasrin, "Bid")).toEqual(["8", "4 + Nil"]);
  expect(await row(nasrin, "Tricks won")).toEqual(["9", "4"]);
  expect(await row(nasrin, "Points")).toEqual(["+81", "+140"]);
  // Saman is on the other team: his page has the same numbers, turned.
  for (const name of ["Bid", "Tricks won", "Points"]) {
    const [mine, theirs] = await row(nasrin, name);
    expect(await row(saman, name)).toEqual([theirs, mine]);
  }
  // The Nil of Saman is on the result: he made it. It says so by his
  // own name for Nasrin and as "You" for him. Both teams made their bid.
  await expect(result(nasrin).getByText(`${SAMAN.name} made it`)).toBeVisible();
  await expect(result(saman).getByText("You made it")).toBeVisible();
  for (const page of [nasrin, saman]) {
    await expect(result(page).getByRole("heading")).toHaveText(
      "Your team made its bid",
    );
  }
  await expect(
    result(nasrin).getByText(/Next hand in \d second/),
  ).toBeVisible();
  // The score sheet has the hand as a row.
  await expect(
    nasrin.locator(".score-box .score-sheet__hands tbody tr"),
  ).toHaveCount(1);
  // The teams of the sheet name the two bots by their numbers.
  for (const bot of ["Bot 1", "Bot 2"]) {
    await expect(
      nasrin.locator(".score-box .score-sheet__teams"),
    ).toContainText(bot);
  }

  // Then the next hand starts: new cards and new bids. No team is 100
  // points behind, so nobody gets cards face down.
  await expect(result(nasrin)).toBeHidden({ timeout: 10_000 });
  await expect(cloth(nasrin).getByText("Bids", { exact: true })).toBeVisible();
  await expect(handCards(nasrin)).toHaveCount(13);
  await expect(handCards(saman)).toHaveCount(13);
  await expect(turnLine(nasrin)).not.toBeEmpty();
  await expect(cardsNotInTrick(admin)).toHaveCount(0);
  expect(await takeSpadesTurn(admin)).toBeNull();
});
