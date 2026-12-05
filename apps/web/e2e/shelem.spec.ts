import { expect, test, type Page } from "@playwright/test";
import { adminPage, newMember, type Person } from "./people.ts";
import {
  callIfAsked,
  chooseFour,
  pickCards,
  playShelemUntil,
  takeShelemTurn,
} from "./shelem.ts";
import { cloth, handCards, result, turnLine } from "./table.ts";

/*
 * Live play of Shelem on the real server: two people in two browsers,
 * two bots, and a third person who watches. Everything goes through the
 * controls of the pages, at the pace of a person.
 *
 * Roya bids until she wins the bidding, so a person puts the 4 cards
 * down. Farhad passes.
 */
test.describe.configure({ mode: "serial" });

const ROYA: Person = {
  email: "shelem-roya@e2e.test",
  name: "Roya",
  password: "roya-password-1",
};
const FARHAD: Person = {
  email: "shelem-farhad@e2e.test",
  name: "Farhad",
  password: "farhad-password-1",
};
const TABLE = "Shelem table";

let admin: Page;
let roya: Page;
let farhad: Page;
const players = () =>
  [
    { page: roya, calling: "bid" },
    { page: farhad, calling: "pass" },
  ] as const;

/** The face-up cards on a page that do not lie in the trick. */
const cardsNotInTrick = (page: Page) =>
  cloth(page).locator(".playing-card:not(.trick__card)");
const tag = (page: Page) => cloth(page).locator(".hakem-tag");

test.beforeAll(async ({ browser }) => {
  admin = await adminPage(browser);
  roya = await newMember(browser, admin, ROYA);
  farhad = await newMember(browser, admin, FARHAD);
});

test("two people sit at a Shelem table, bots take the other seats, and the bidding starts", async () => {
  test.setTimeout(60_000);
  await roya.getByRole("button", { name: "New table" }).click();
  const form = roya.getByRole("dialog", { name: "New table" });
  await form.getByRole("button", { name: "Shelem" }).click();
  await form.getByLabel("Table name").fill(TABLE);
  await form.getByRole("button", { name: "Bots may fill them" }).click();
  await form.getByRole("button", { name: "Open the table" }).click();
  await expect(cloth(roya).getByText("Before the game")).toBeVisible();
  await expect(cloth(roya).getByText(/^Match to 1165 points/)).toBeVisible();

  await farhad
    .locator("article", { hasText: TABLE })
    .getByRole("button", { name: "Sit down" })
    .click();
  await expect(
    cloth(roya).getByText(FARHAD.name, { exact: true }),
  ).toBeVisible();
  // The admin comes to watch, by the address of the table.
  await admin.goto(roya.url());
  await expect(
    cloth(admin).getByText(ROYA.name, { exact: true }),
  ).toBeVisible();

  await roya.getByRole("button", { name: "Start the game" }).click();
  for (const page of [roya, farhad, admin]) {
    await expect(
      cloth(page).locator(".seat__name", { hasText: "Bot" }),
    ).toHaveCount(2);
    await expect(cloth(page).getByText("Bidding")).toBeVisible();
    // The two bots are numbered, also in the pad with the calls.
    for (const bot of ["Bot 1", "Bot 2"]) {
      await expect(
        cloth(page).locator(".seat__name", { hasText: bot }),
      ).toHaveCount(1);
      await expect(
        cloth(page).getByRole("rowheader", { name: bot, exact: true }),
      ).toBeVisible();
    }
  }
  // Each player holds 12 cards. The watcher holds none.
  await expect(handCards(roya)).toHaveCount(12);
  await expect(handCards(farhad)).toHaveCount(12);
  await expect(cardsNotInTrick(admin)).toHaveCount(0);
  // One seat is the dealer, and everyone sees which.
  await expect(cloth(farhad).getByText(/Dealer/)).toHaveCount(1);
});

test("the bidding: a person bids, a person passes, and the winner takes the 4 cards", async () => {
  test.setTimeout(90_000);
  // They only call, until the bidding is over: someone has the gold tag.
  await playShelemUntil(
    players(),
    async () => {
      // A person who watches never has controls or cards.
      expect(await cardsNotInTrick(admin).count()).toBe(0);
      return tag(roya).isVisible();
    },
    callIfAsked,
  );
  // All three pages name the same bid.
  const bid = (await tag(roya).textContent())!;
  expect(bid).toMatch(/^Bid \d+$|^Shelem$|^Blind Shelem$/);
  await expect(tag(farhad)).toHaveText(bid);
  await expect(tag(admin)).toHaveText(bid);

  // Roya bid higher than everyone, so she is the declarer, unless a bot
  // bid Shelem. Then the rest of this story has nothing to check.
  const mine = roya.locator(".my-seat .hakem-tag");
  test.skip(!(await mine.isVisible()), "a bot bid Shelem in this deal");

  // She holds 16 cards and must put 4 down. Four of them have the mark of
  // the 4 cards. Nobody else sees a card more.
  await expect(pickCards(roya)).toHaveCount(16);
  await expect(roya.locator(".hand__pick.is-widow")).toHaveCount(4);
  await expect(turnLine(roya)).toContainText("Put 4 cards down");
  await expect(turnLine(farhad)).toContainText(
    `${ROYA.name} is putting 4 cards down`,
  );
  await expect(handCards(farhad)).toHaveCount(12);
  await expect(pickCards(farhad)).toHaveCount(0);
  await expect(cardsNotInTrick(admin)).toHaveCount(0);

  // She chooses two cards and loses her page. She comes back to the same
  // moment: 16 cards, none chosen, and the 4 cards still marked.
  await pickCards(roya).nth(0).click();
  await pickCards(roya).nth(1).click();
  await expect(turnLine(roya)).toContainText("2 of 4 chosen");
  const address = roya.url();
  await roya.goto("about:blank");
  await roya.goto(address);
  await expect(pickCards(roya)).toHaveCount(16);
  await expect(roya.locator(".hand__pick.is-widow")).toHaveCount(4);
  await expect(turnLine(roya)).toContainText("0 of 4 chosen");
  await expect(tag(roya)).toHaveText(bid);

  // The button works only with 4 cards chosen.
  const putDown = roya.getByRole("button", { name: "Put these 4 down" });
  await expect(putDown).toHaveAttribute("aria-disabled", "true");
  await chooseFour(roya);
  await expect(turnLine(roya)).toContainText("4 of 4 chosen");
  await putDown.click();

  // She leads, and her first card makes the trump for everyone.
  await expect(handCards(roya)).toHaveCount(12);
  await expect(cloth(roya).getByText("No trump yet")).toBeVisible();
  await expect(turnLine(roya)).toContainText("Your lead");
  await expect(
    cloth(farhad).getByText(
      `The suit of ${ROYA.name}’s first card becomes trump.`,
    ),
  ).toBeVisible();
  expect(await takeShelemTurn(roya, "bid")).toBe(true);
  for (const page of [roya, farhad, admin]) {
    await expect(
      cloth(page).getByRole("img", { name: /^Trump:/ }),
    ).toBeVisible();
  }
});

test("they play the hand to its end, with a new connection, and a watcher who never gets a card", async () => {
  test.setTimeout(180_000);
  // The points of the hand show beside the team names once a trick is won.
  const handPoints = (page: Page) =>
    page.locator(".score-line .hand-points b").allTextContents();
  await playShelemUntil(players(), async () => {
    expect(await cardsNotInTrick(admin).count()).toBe(0);
    return (await handPoints(roya)).some((points) => points !== "0");
  });
  // Both players see the same two numbers, each from their own side.
  const [we, they] = await handPoints(roya);
  await expect.poll(() => handPoints(farhad)).toEqual([they, we]);

  // Farhad loses his page in the middle of the hand. Roya sees that he is
  // away. He comes back to the same hand and plays on.
  await playShelemUntil(
    players(),
    async () => (await handCards(farhad).count()) <= 8,
  );
  const cardsBefore = await handCards(farhad).count();
  const bid = (await tag(farhad).textContent())!;
  const address = farhad.url();
  await farhad.goto("about:blank");
  await expect(cloth(roya).getByText("Reconnecting")).toBeVisible();
  await farhad.goto(address);
  await expect(cloth(roya).getByText("Reconnecting")).toHaveCount(0);
  await expect(handCards(farhad).first()).toBeVisible();
  expect(await handCards(farhad).count()).toBeLessThanOrEqual(cardsBefore);
  await expect(tag(farhad)).toHaveText(bid);
  await expect(
    cloth(farhad).getByRole("img", { name: /^Trump:/ }),
  ).toBeVisible();

  // The hand is played to its end: all see the result, each from their side.
  await playShelemUntil(players(), async () => {
    expect(await cardsNotInTrick(admin).count()).toBe(0);
    return result(roya).isVisible();
  });
  await expect(result(roya).getByText("Hand 1")).toBeVisible();
  await expect(result(farhad).getByText("Hand 1")).toBeVisible();
  await expect(result(admin).getByText("Hand 1")).toBeVisible();
  const royaTitle = await result(roya).getByRole("heading").textContent();
  const other: Record<string, string> = {
    "Your team made the bid": "They made their bid",
    "Your team did not make the bid": "They did not make their bid",
    "They made their bid": "Your team made the bid",
    "They did not make their bid": "Your team did not make the bid",
  };
  await expect(result(farhad).getByRole("heading")).toHaveText(
    other[royaTitle!]!,
  );
  // The points made by both teams are the 165 points of a hand.
  const made = (
    await result(roya).locator(".result__numbers b").allTextContents()
  ).map(Number);
  expect(made[0]! + made[1]!).toBe(165);
  await expect(result(roya).getByText(/Next hand in \d second/)).toBeVisible();
  // The score sheet has the hand as a finished row.
  await expect(
    roya.locator(".score-box .score-sheet__hands tbody tr"),
  ).toHaveCount(1);

  // Then the next hand starts: new cards and a new bidding.
  await expect(result(roya)).toBeHidden({ timeout: 10_000 });
  await expect(cloth(roya).getByText("Bidding")).toBeVisible();
  await expect(handCards(farhad)).toHaveCount(12);
  await expect(cardsNotInTrick(admin)).toHaveCount(0);
  expect(await takeShelemTurn(admin, "bid")).toBe(false);
});
