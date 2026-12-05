import { expect, test, type Page } from "@playwright/test";
import { adminPage, newMember, type Person } from "./people.ts";
import { ADMIN } from "./server.ts";
import {
  callIfAsked,
  chooseFour,
  pickCards,
  playShelemUntil,
} from "./shelem.ts";
import { cloth, handCards, result, turnLine } from "./table.ts";
import { leaveAll, leaveTable, openTable, sitDown } from "./tables.ts";

/*
 * Short stories of Shelem on the real server, each at a table of its
 * own: a turn timer that runs out, a player who leaves, and the two
 * special bids. Everything goes through the controls of the pages.
 * The test server deals the same cards in the first game of every table
 * (TEST_DEAL_SEED), so each story knows its cards.
 */
test.describe.configure({ mode: "serial" });

const ARASH: Person = {
  email: "shelem-arash@e2e.test",
  name: "Arash",
  password: "arash-password-1",
};
const NEDA: Person = {
  email: "shelem-neda@e2e.test",
  name: "Neda",
  password: "neda-password-1",
};
const HAMID: Person = {
  email: "shelem-hamid@e2e.test",
  name: "Hamid",
  password: "hamid-password-1",
};

let admin: Page;
let arash: Page;
let neda: Page;
let hamid: Page;

const tag = (page: Page) => cloth(page).locator(".hakem-tag");
/** The row of a person in the pad with the calls. */
const callsOf = (page: Page, name: string) =>
  cloth(page)
    .locator(".calls tr", {
      has: page.getByRole("rowheader", { name, exact: true }),
    })
    .getByRole("cell");
/** The slip that says the time of a player ran out, and what the game did. */
const lateSlip = (page: Page) =>
  cloth(page).locator(".slip", { hasText: "ran out of time" });
const start = (page: Page) =>
  page.getByRole("button", { name: "Start the game" }).click();

test.beforeAll(async ({ browser }) => {
  admin = await adminPage(browser);
  arash = await newMember(browser, admin, ARASH);
  neda = await newMember(browser, admin, NEDA);
  hamid = await newMember(browser, admin, HAMID);
});

test("a turn timer runs out: the game passes, puts 4 cards down and leads for the person", async () => {
  test.setTimeout(3 * 60_000);
  const table = { game: "Shelem", name: "Shelem with a timer" } as const;
  // Neda opens the table, so she calls first. Arash calls after her.
  await openTable(neda, table, { timer: true });
  await sitDown(arash, table.name);
  await start(neda);
  await expect(cloth(arash).getByText("Bidding")).toBeVisible();

  // Neda does nothing. In the last seconds of her turn the countdown
  // shows on her page. When her time runs out, the game passes for her,
  // and a slip says so: to her, and by her name to him.
  await expect(neda.locator(".my-seat.is-count")).toBeVisible({
    timeout: 30_000,
  });
  await expect(lateSlip(neda)).toHaveText(
    "You ran out of timeThe game passed for you.",
    { timeout: 30_000 },
  );
  await expect(lateSlip(arash)).toHaveText(
    `${NEDA.name} ran out of timeThe game passed for ${NEDA.name}.`,
  );
  // Her controls are gone. The call is with Arash now, so the pad of the
  // calls lies on the cloth, and her row says "Pass" on both pages.
  await expect(
    neda.getByRole("button", { name: "Pass", exact: true }),
  ).toHaveCount(0);
  await expect(callsOf(neda, "You")).toHaveText(["Pass"]);
  await expect(callsOf(arash, NEDA.name)).toHaveText(["Pass"]);

  // Arash bids 90. With these cards the two bots pass, so he is the
  // declarer.
  expect(await callIfAsked(arash, "bid")).toBe(true);
  await expect(arash.locator(".my-seat .hakem-tag")).toHaveText("Bid 90");
  await expect(tag(neda)).toHaveText("Bid 90");

  // He holds 16 cards and chooses none. When his time runs out, the game
  // puts 4 cards down for him: he holds 12 cards and must lead.
  await expect(pickCards(arash)).toHaveCount(16);
  await expect(turnLine(arash)).toContainText("Put 4 cards down");
  await expect(handCards(arash)).toHaveCount(12, { timeout: 30_000 });
  await expect(lateSlip(arash)).toHaveText(
    "You ran out of timeThe game put 4 cards down for you.",
  );
  await expect(lateSlip(neda)).toHaveText(
    `${ARASH.name} ran out of timeThe game put 4 cards down for ${ARASH.name}.`,
  );
  await expect(pickCards(arash)).toHaveCount(0);
  await expect(cloth(arash).getByText("No trump yet")).toBeVisible();
  await expect(turnLine(arash)).toContainText("Your lead");

  // He does not lead. When his time runs out, the game leads the jack of
  // diamonds for him, and that card makes the trump for everyone.
  for (const page of [arash, neda]) {
    await expect(
      cloth(page).getByRole("img", { name: "Trump: Diamonds" }),
    ).toBeVisible({ timeout: 30_000 });
  }
  await expect(handCards(arash)).toHaveCount(11);
  await expect(lateSlip(arash)).toHaveText(
    "You ran out of timeThe game played J for you.",
  );
  await expect(
    lateSlip(arash).getByRole("img", { name: "J Diamonds" }),
  ).toBeVisible();
  await expect(lateSlip(neda)).toHaveText(
    `${ARASH.name} ran out of timeThe game played J for ${ARASH.name}.`,
  );
  await leaveAll([neda, arash]);
});

test("a turn timer runs out for the last person to call: the game passes, and the cards are dealt again", async () => {
  test.setTimeout(2 * 60_000);
  const table = { game: "Shelem", name: "Shelem, all four pass" } as const;
  // Four people and no bots. They call in the order of their seats.
  await openTable(arash, table, { bots: false, timer: true });
  for (const page of [neda, hamid, admin]) await sitDown(page, table.name);
  await expect(cloth(arash).getByText("Everyone is here")).toBeVisible();
  await start(arash);
  const pass = (page: Page) =>
    page.getByRole("button", { name: "Pass", exact: true });
  const cards = await handCards(arash).evaluateAll((all) =>
    all.map((card) => card.getAttribute("aria-label")),
  );

  // Three pass, each when the call is theirs.
  for (const page of [arash, neda, hamid]) {
    await expect(pass(page)).toBeVisible();
    expect(await callIfAsked(page, "pass")).toBe(true);
  }
  // The last person may pass too: the Pass button is not dimmed.
  await expect(pass(admin)).toBeVisible();
  await expect(pass(admin)).not.toHaveAttribute("aria-disabled", "true");
  // They do nothing. When their time runs out, the game passes for
  // them, and a slip says so on every page.
  await expect(lateSlip(admin)).toHaveText(
    "You ran out of timeThe game passed for you.",
    { timeout: 30_000 },
  );
  for (const page of [arash, neda, hamid]) {
    await expect(lateSlip(page)).toHaveText(
      `${ADMIN.name} ran out of timeThe game passed for ${ADMIN.name}.`,
    );
  }
  // All four passed, so the cards are dealt again: nobody is the
  // declarer, the first person calls again, and holds 12 other cards.
  await expect(tag(arash)).toHaveCount(0);
  await expect(pass(arash)).toBeVisible();
  await expect(handCards(arash)).toHaveCount(12);
  expect(
    await handCards(arash).evaluateAll((all) =>
      all.map((card) => card.getAttribute("aria-label")),
    ),
  ).not.toEqual(cards);
  await leaveAll([hamid, neda, admin, arash]);
});

test("a player who leaves a match with bots gives the seat to a bot, and takes it back", async () => {
  test.setTimeout(90_000);
  const table = { game: "Shelem", name: "Shelem to leave" } as const;
  await openTable(arash, table);
  await sitDown(neda, table.name);
  await start(arash);
  await expect(handCards(neda)).toHaveCount(12);
  const cards = await handCards(neda).evaluateAll((all) =>
    all.map((card) => card.getAttribute("aria-label")),
  );

  // Neda leaves in the bidding. A bot plays on in her seat, for her.
  await leaveTable(neda, "A bot takes your seat");
  await expect(
    cloth(arash).getByText(`for ${NEDA.name}`, { exact: true }),
  ).toBeVisible();
  await expect(
    cloth(arash).getByText(`${NEDA.name} left the table`),
  ).toBeVisible();
  // The bidding keeps her name on her row.
  await expect(
    cloth(arash).getByRole("rowheader", { name: NEDA.name, exact: true }),
  ).toBeVisible();

  // She comes back by the address of the table. She reads that a bot
  // plays in her seat, and sees no card of a hand. Then she takes her
  // seat back with the button.
  await neda.goto(arash.url());
  await expect(cloth(neda).getByText("A bot plays in your seat")).toBeVisible();
  // The cloth is drawn from the seat that was hers: the bot is at the
  // bottom, "for you", and her partner sits across.
  await expect(neda.locator(".my-seat")).toContainText("for you");
  await expect(cloth(neda).locator(".seat--n")).toContainText("Partner");
  await expect(
    cloth(neda).locator(".seat", { hasText: ARASH.name }),
  ).not.toContainText("Partner");
  await expect(
    cloth(neda).locator(".playing-card:not(.trick__card)"),
  ).toHaveCount(0);
  await cloth(neda).getByRole("button", { name: "Take my seat back" }).click();
  // Arash sees her in her seat again at once.
  await expect(
    cloth(arash).locator(".seat__name", { hasText: NEDA.name }),
  ).toBeVisible();
  // The cards are hers again at once: the same hand, less what the bot
  // played.
  await expect(handCards(neda).first()).toBeVisible();
  const now = await handCards(neda).evaluateAll((all) =>
    all.map((card) => card.getAttribute("aria-label")),
  );
  // The first call is with Arash, who does not call in this story. So
  // the bot called nothing and played nothing for her.
  expect(now.sort()).toEqual([...cards].sort());
  await expect(
    cloth(arash).getByText(`for ${NEDA.name}`, { exact: true }),
  ).toHaveCount(0);
  await leaveAll([neda, arash]);
});

test("a player who leaves a match with no bots ends the match for everyone", async () => {
  test.setTimeout(90_000);
  const table = { game: "Shelem", name: "Shelem, people only" } as const;
  await openTable(arash, table, { bots: false });
  for (const page of [neda, hamid, admin]) await sitDown(page, table.name);
  await expect(cloth(arash).getByText("Everyone is here")).toBeVisible();
  await start(arash);
  for (const page of [arash, neda, hamid, admin]) {
    await expect(handCards(page)).toHaveCount(12);
  }

  // Hamid leaves. The question says what it means, and the match is over
  // for the three who stay: who left, and no card can be played.
  await leaveTable(hamid, "The match ends for everyone");
  for (const page of [arash, neda, admin]) {
    await expect(result(page).getByText("Match ended")).toBeVisible();
    await expect(
      result(page).getByRole("heading", {
        name: `${HAMID.name} left the table`,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Pass", exact: true }),
    ).toHaveCount(0);
  }
  // Staying leads back to the table before a game, with a free seat.
  await result(arash)
    .getByRole("button", { name: "Stay and wait for a player" })
    .click();
  await expect(cloth(arash).getByText("Before the game")).toBeVisible();
  await expect(cloth(arash).getByText("1 seat is free")).toBeVisible();
  await leaveAll([neda, admin, arash]);
});

test("a person bids Shelem, then Blind Shelem, loses both, and the match ends by the gap", async () => {
  test.setTimeout(5 * 60_000);
  const table = { game: "Shelem", name: "Shelem all or nothing" } as const;
  await openTable(arash, table);
  await sitDown(neda, table.name);
  await start(arash);
  const players = [
    { page: arash, calling: "bid" },
    { page: neda, calling: "pass" },
  ] as const;
  const special = (name: "Shelem" | "Blind Shelem") =>
    arash.getByRole("button", { name, exact: true });
  /** Neda passes and the bots call, until Arash may call. */
  const untilArashCalls = () =>
    playShelemUntil(
      [{ page: neda, calling: "pass" }],
      () => special("Shelem").isVisible(),
      callIfAsked,
    );
  const points = async (page: Page) =>
    (await result(page).locator(".result__numbers u").allTextContents()).map(
      (text) => Number(text.replace("−", "-").replace("+", "")),
    );

  // Hand 1: Arash bids Shelem. Nothing in points is higher, so he is the
  // declarer once the others have passed. His tag says "Shelem".
  await untilArashCalls();
  await special("Shelem").click();
  await playShelemUntil(
    [{ page: neda, calling: "pass" }],
    () => pickCards(arash).first().isVisible(),
    callIfAsked,
  );
  await expect(arash.locator(".my-seat .hakem-tag")).toHaveText("Shelem");
  await expect(tag(neda)).toHaveText("Shelem");
  // He takes the 4 cards, as with a bid in points.
  await expect(pickCards(arash)).toHaveCount(16);
  await chooseFour(arash);
  const putDown = arash.getByRole("button", { name: "Put these 4 down" });
  await putDown.click();
  await expect(putDown).toBeHidden();
  await playShelemUntil(players, () => result(arash).isVisible());
  // A Shelem wins or loses 330, whatever the points made.
  await expect(
    result(arash).getByText("You bid Shelem · Trump: Hearts"),
  ).toBeVisible();
  await expect(
    result(neda).getByText(`${ARASH.name} bid Shelem · Trump: Hearts`),
  ).toBeVisible();
  // With these cards his team wins 100 of the 165 points, not all of
  // them: the Shelem is lost.
  await expect(result(arash).getByRole("heading")).toHaveText(
    "Your team did not make the bid",
  );
  expect((await points(arash))[0]).toBe(-330);
  await expect(result(neda).getByRole("heading")).toHaveText(
    "They did not make their bid",
  );
  expect((await points(neda))[1]).toBe(-330);

  // Hand 2 and hand 3: he bids Blind Shelem. He does not take the 4
  // cards: he holds 12 cards and leads at once. It wins or loses 660.
  const blindShelemHand = async () => {
    await expect(result(arash)).toBeHidden({ timeout: 10_000 });
    await untilArashCalls();
    await special("Blind Shelem").click();
    await expect(arash.locator(".my-seat .hakem-tag")).toHaveText(
      "Blind Shelem",
    );
    await expect(cloth(arash).getByText("No trump yet")).toBeVisible();
    await expect(handCards(arash)).toHaveCount(12);
    await expect(pickCards(arash)).toHaveCount(0);
    await expect(turnLine(arash)).toContainText("Your lead");
    await playShelemUntil(players, () => result(arash).isVisible());
  };
  // Hand 2 is lost: 990 below zero, against 155.
  await blindShelemHand();
  await expect(
    result(arash).getByText("You bid Blind Shelem · Trump: Spades"),
  ).toBeVisible();
  await expect(result(arash).getByRole("heading")).toHaveText(
    "Your team did not make the bid",
  );
  expect((await points(arash))[0]).toBe(-660);
  // Hand 3 is lost too, and with it the match: the other team leads by
  // 1165 points or more. Both people read it from their own side.
  await blindShelemHand();
  await expect(result(arash).getByText("Match over · 3 hands")).toBeVisible();
  await expect(result(arash).getByRole("heading")).toHaveText(
    "They won the match",
  );
  await expect(result(arash).locator(".result__numbers b")).toHaveText([
    "−1650",
    "250",
  ]);
  await expect(result(neda).getByRole("heading")).toHaveText(
    "Your team won the match",
  );
  await expect(result(neda).locator(".result__numbers b")).toHaveText([
    "250",
    "−1650",
  ]);
  // The score sheet names the special bids.
  const sheet = arash.locator(".score-box .score-sheet__hands tbody");
  await expect(sheet.getByText("Blind Shelem").first()).toBeVisible();
  await expect(sheet.locator("tr").last()).toContainText("Shelem");
});
