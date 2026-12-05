import { expect, test, type Page } from "@playwright/test";
import { adminPage, newMember, type Person } from "./people.ts";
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

const BAHRAM: Person = {
  email: "shelem-bahram@e2e.test",
  name: "Bahram",
  password: "bahram-password-1",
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

const SHAHIN: Person = {
  email: "shelem-shahin@e2e.test",
  name: "Shahin",
  password: "shahin-password-1",
};

let shahin: Page;
let bahram: Page;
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
  // The admin of the run only invites here. Other groups of stories run
  // at the same time and seat the admin at their tables, and a person
  // has one seat. So the fourth player is a member of this file.
  const admin = await adminPage(browser);
  bahram = await newMember(browser, admin, BAHRAM);
  neda = await newMember(browser, admin, NEDA);
  hamid = await newMember(browser, admin, HAMID);
  shahin = await newMember(browser, admin, SHAHIN);
  await admin.context().close();
});

test("a turn timer runs out: the game passes, puts 4 cards down and leads for the person", async () => {
  test.setTimeout(3 * 60_000);
  const table = { game: "Shelem", name: "Shelem with a timer" } as const;
  // Neda opens the table, so she calls first. Bahram calls after her.
  await openTable(neda, table, { timer: true });
  await sitDown(bahram, table.name);
  await start(neda);
  await expect(cloth(bahram).getByText("Bidding")).toBeVisible();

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
  await expect(lateSlip(bahram)).toHaveText(
    `${NEDA.name} ran out of timeThe game passed for ${NEDA.name}.`,
  );
  // Her controls are gone. The call is with Bahram now, so the pad of the
  // calls lies on the cloth, and her row says "Pass" on both pages.
  await expect(
    neda.getByRole("button", { name: "Pass", exact: true }),
  ).toHaveCount(0);
  await expect(callsOf(neda, "You")).toHaveText(["Pass"]);
  await expect(callsOf(bahram, NEDA.name)).toHaveText(["Pass"]);

  // Bahram bids 90. With these cards the two bots pass, so he is the
  // declarer.
  expect(await callIfAsked(bahram, "bid")).toBe(true);
  await expect(bahram.locator(".my-seat .hakem-tag")).toHaveText("Bid 90");
  await expect(tag(neda)).toHaveText("Bid 90");

  // He holds 16 cards and chooses none. When his time runs out, the game
  // puts 4 cards down for him: he holds 12 cards and must lead.
  await expect(pickCards(bahram)).toHaveCount(16);
  await expect(turnLine(bahram)).toContainText("Put 4 cards down");
  await expect(handCards(bahram)).toHaveCount(12, { timeout: 30_000 });
  await expect(lateSlip(bahram)).toHaveText(
    "You ran out of timeThe game put 4 cards down for you.",
  );
  await expect(lateSlip(neda)).toHaveText(
    `${BAHRAM.name} ran out of timeThe game put 4 cards down for ${BAHRAM.name}.`,
  );
  await expect(pickCards(bahram)).toHaveCount(0);
  await expect(cloth(bahram).getByText("No trump yet")).toBeVisible();
  await expect(turnLine(bahram)).toContainText("Your lead");

  // He does not lead. When his time runs out, the game leads the jack of
  // diamonds for him, and that card makes the trump for everyone.
  for (const page of [bahram, neda]) {
    await expect(
      cloth(page).getByRole("img", { name: "Trump: Diamonds" }),
    ).toBeVisible({ timeout: 30_000 });
  }
  await expect(handCards(bahram)).toHaveCount(11);
  await expect(lateSlip(bahram)).toHaveText(
    "You ran out of timeThe game played J for you.",
  );
  await expect(
    lateSlip(bahram).getByRole("img", { name: "J Diamonds" }),
  ).toBeVisible();
  await expect(lateSlip(neda)).toHaveText(
    `${BAHRAM.name} ran out of timeThe game played J for ${BAHRAM.name}.`,
  );
  await leaveAll([neda, bahram]);
});

/** The Pass button of my call. */
const pass = (page: Page) =>
  page.getByRole("button", { name: "Pass", exact: true });
/** The words in the middle of the cloth, in the place of the pad. */
const stage = (page: Page) => cloth(page).locator(".table-stage");
/** The rows of the pad with the calls, as text: "NedaPass", "You". */
const padRows = (page: Page) =>
  cloth(page)
    .locator(".calls tr")
    .evaluateAll((rows) => rows.map((row) => row.textContent));
/**
 * Four people and no bots at a table with a timer. They call in the
 * order of their seats: Bahram, Neda, Hamid. Shahin sits in the
 * fourth seat, is the dealer, and would call last.
 */
async function fourPeopleStart(name: string): Promise<void> {
  const table = { game: "Shelem", name } as const;
  await openTable(bahram, table, { bots: false, timer: true });
  for (const page of [neda, hamid, shahin]) await sitDown(page, table.name);
  await expect(cloth(bahram).getByText("Everyone is here")).toBeVisible();
  await start(bahram);
  await expect(shahin.locator(".my-seat")).toContainText("You · Dealer");
}
/** These people pass, each when the call is theirs. */
async function passInTurn(pages: readonly Page[]): Promise<void> {
  for (const page of pages) {
    await expect(pass(page)).toBeVisible({ timeout: 10_000 });
    expect(await callIfAsked(page, "pass")).toBe(true);
  }
}

test("all three before the dealer pass, the last by the timer: the dealer is not asked, and the cards are dealt again", async () => {
  test.setTimeout(2 * 60_000);
  await fourPeopleStart("Shelem, all three pass");
  const cards = await handCards(bahram).evaluateAll((all) =>
    all.map((card) => card.getAttribute("aria-label")),
  );

  // Two pass. The third person may pass too: the Pass button is not
  // dimmed, and the page says what that pass does.
  await passInTurn([bahram, neda]);
  // From here the page of Bahram measures, by its own clock, how long
  // his next call is open before the countdown of the last 8 seconds
  // shows. He has no Pass button now, until the cards are dealt again.
  const openBeforeCountdown = bahram.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let asked: number | null = null;
        const timer = setInterval(() => {
          const pass = [...document.querySelectorAll("button")].some(
            (button) => button.textContent === "Pass",
          );
          if (asked === null && pass) asked = performance.now();
          if (asked !== null && document.querySelector(".my-seat.is-count")) {
            clearInterval(timer);
            resolve(performance.now() - asked);
          }
        }, 50);
      }),
  );
  await expect(pass(hamid)).toBeVisible();
  await expect(pass(hamid)).not.toHaveAttribute("aria-disabled", "true");
  await expect(hamid.locator(".my-seat")).toContainText(
    "If you pass too, the cards are dealt again",
  );
  // The dealer waits, with no controls.
  await expect(pass(shahin)).toHaveCount(0);
  expect(await padRows(shahin)).toEqual([
    `${BAHRAM.name}Pass`,
    `${NEDA.name}Pass`,
    HAMID.name,
    "You",
  ]);

  // Hamid does nothing. When his time runs out, the game passes for him.
  // For a moment the pad shows the three passes, and nothing for the
  // dealer. The story watches the page of the dealer for it.
  await shahin.waitForFunction(
    (rows) =>
      [...document.querySelectorAll(".cloth .calls tr")]
        .map((row) => row.textContent)
        .join() === rows.join(),
    [`${BAHRAM.name}Pass`, `${NEDA.name}Pass`, `${HAMID.name}Pass`, "You"],
    { timeout: 30_000 },
  );
  // The line beside the name of the dealer says so too.
  await expect(turnLine(shahin)).toHaveText(
    "All three passedThe cards are dealt again",
  );
  // Then the cloth says what happens, on every page.
  for (const page of [shahin, bahram, neda, hamid]) {
    await expect(stage(page)).toHaveText(
      "All three passedThe same dealer deals the cards again.",
    );
  }
  // A slip says what the game did for Hamid, on every page.
  await expect(lateSlip(hamid)).toHaveText(
    "You ran out of timeThe game passed for you.",
  );
  for (const page of [bahram, neda, shahin]) {
    await expect(lateSlip(page)).toHaveText(
      `${HAMID.name} ran out of timeThe game passed for ${HAMID.name}.`,
    );
  }

  // Then the bidding of the same hand starts anew: the pad is empty,
  // the first person calls again and holds 12 other cards. The dealer is
  // the same, and was never asked.
  await expect(pass(bahram)).toBeVisible({ timeout: 10_000 });
  await expect(stage(bahram)).toHaveCount(0);
  expect(await padRows(shahin)).toEqual([
    BAHRAM.name,
    NEDA.name,
    HAMID.name,
    "You",
  ]);
  await expect(tag(bahram)).toHaveCount(0);
  await expect(pass(shahin)).toHaveCount(0);
  await expect(shahin.locator(".my-seat")).toContainText("You · Dealer");
  await expect(handCards(bahram)).toHaveCount(12);
  expect(
    await handCards(bahram).evaluateAll((all) =>
      all.map((card) => card.getAttribute("aria-label")),
    ),
  ).not.toEqual(cards);

  // Bahram has the whole 20 seconds of his turn: the server held the
  // timer while the page showed the moment. So his call is open for 12
  // seconds before the countdown shows. Without the hold it would be
  // 8.5 seconds.
  expect(await openBeforeCountdown).toBeGreaterThan(11_000);
  await expect(pass(bahram)).toBeVisible();
  await leaveAll([hamid, neda, shahin, bahram]);
});

test("after three redeals of one hand the game bids 90 for the person before the dealer, and the dealer is asked", async () => {
  test.setTimeout(3 * 60_000);
  await fourPeopleStart("Shelem, dealt again three times");

  // The three before the dealer pass, three times over. Each time the
  // cloth says so, and the same dealer deals again.
  for (let redeal = 1; redeal <= 3; redeal++) {
    await passInTurn([bahram, neda, hamid]);
    await expect(stage(shahin)).toHaveText(
      "All three passedThe same dealer deals the cards again.",
    );
    await expect(pass(shahin)).toHaveCount(0);
  }
  // The fourth time two pass, and Hamid does nothing. He may still pass
  // by hand. But when his time runs out, the game does not pass for him
  // once more: it makes the lowest bid.
  await passInTurn([bahram, neda]);
  await expect(pass(hamid)).toBeVisible();
  await expect(pass(hamid)).not.toHaveAttribute("aria-disabled", "true");
  await expect(lateSlip(hamid)).toHaveText(
    "You ran out of timeThe game bid 90 for you.",
    { timeout: 30_000 },
  );
  for (const page of [bahram, neda, shahin]) {
    await expect(lateSlip(page)).toHaveText(
      `${HAMID.name} ran out of timeThe game bid 90 for ${HAMID.name}.`,
    );
  }
  // Now the dealer is asked, as after any bid: a pass, or a higher bid.
  await expect(stage(shahin)).toHaveCount(0);
  await expect(pass(shahin)).toBeVisible();
  await expect(pass(shahin)).not.toHaveAttribute("aria-disabled", "true");
  await expect(shahin.getByRole("button", { name: "Bid 95" })).toBeVisible();
  expect(await padRows(shahin)).toEqual([
    `${BAHRAM.name}Pass`,
    `${NEDA.name}Pass`,
    `${HAMID.name}90`,
    "You",
  ]);
  // The dealer passes. Hamid is the declarer and holds 16 cards.
  expect(await callIfAsked(shahin, "pass")).toBe(true);
  await expect(hamid.locator(".my-seat .hakem-tag")).toHaveText("Bid 90");
  for (const page of [bahram, neda, shahin]) {
    await expect(tag(page)).toHaveText("Bid 90");
  }
  await expect(pickCards(hamid)).toHaveCount(16);
  await leaveAll([hamid, neda, shahin, bahram]);
});

test("a player who leaves a match with bots gives the seat to a bot, and takes it back", async () => {
  test.setTimeout(90_000);
  const table = { game: "Shelem", name: "Shelem to leave" } as const;
  await openTable(bahram, table);
  await sitDown(neda, table.name);
  await start(bahram);
  await expect(handCards(neda)).toHaveCount(12);
  const cards = await handCards(neda).evaluateAll((all) =>
    all.map((card) => card.getAttribute("aria-label")),
  );

  // Neda leaves in the bidding. A bot plays on in her seat, for her.
  await leaveTable(neda, "A bot takes your seat");
  await expect(
    cloth(bahram).getByText(`for ${NEDA.name}`, { exact: true }),
  ).toBeVisible();
  await expect(
    cloth(bahram).getByText(`${NEDA.name} left the table`),
  ).toBeVisible();
  // The bidding keeps her name on her row.
  await expect(
    cloth(bahram).getByRole("rowheader", { name: NEDA.name, exact: true }),
  ).toBeVisible();

  // She comes back by the address of the table. She reads that a bot
  // plays in her seat, and sees no card of a hand. Then she takes her
  // seat back with the button.
  await neda.goto(bahram.url());
  await expect(cloth(neda).getByText("A bot plays in your seat")).toBeVisible();
  // The cloth is drawn from the seat that was hers: the bot is at the
  // bottom, "for you", and her partner sits across.
  await expect(neda.locator(".my-seat")).toContainText("for you");
  await expect(cloth(neda).locator(".seat--n")).toContainText("Partner");
  await expect(
    cloth(neda).locator(".seat", { hasText: BAHRAM.name }),
  ).not.toContainText("Partner");
  await expect(
    cloth(neda).locator(".playing-card:not(.trick__card)"),
  ).toHaveCount(0);
  await cloth(neda).getByRole("button", { name: "Take my seat back" }).click();
  // Bahram sees her in her seat again at once.
  await expect(
    cloth(bahram).locator(".seat__name", { hasText: NEDA.name }),
  ).toBeVisible();
  // The cards are hers again at once: the same hand, less what the bot
  // played.
  await expect(handCards(neda).first()).toBeVisible();
  const now = await handCards(neda).evaluateAll((all) =>
    all.map((card) => card.getAttribute("aria-label")),
  );
  // The first call is with Bahram, who does not call in this story. So
  // the bot called nothing and played nothing for her.
  expect(now.sort()).toEqual([...cards].sort());
  await expect(
    cloth(bahram).getByText(`for ${NEDA.name}`, { exact: true }),
  ).toHaveCount(0);
  await leaveAll([neda, bahram]);
});

test("a player who leaves a match with no bots ends the match for everyone", async () => {
  test.setTimeout(90_000);
  const table = { game: "Shelem", name: "Shelem, people only" } as const;
  await openTable(bahram, table, { bots: false });
  for (const page of [neda, hamid, shahin]) await sitDown(page, table.name);
  await expect(cloth(bahram).getByText("Everyone is here")).toBeVisible();
  await start(bahram);
  for (const page of [bahram, neda, hamid, shahin]) {
    await expect(handCards(page)).toHaveCount(12);
  }

  // Hamid leaves. The question says what it means, and the match is over
  // for the three who stay: who left, and no card can be played.
  await leaveTable(hamid, "The match ends for everyone");
  for (const page of [bahram, neda, shahin]) {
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
  await result(bahram)
    .getByRole("button", { name: "Stay and wait for a player" })
    .click();
  await expect(cloth(bahram).getByText("Before the game")).toBeVisible();
  await expect(cloth(bahram).getByText("1 seat is free")).toBeVisible();
  await leaveAll([neda, shahin, bahram]);
});

test("a person bids Shelem, then Blind Shelem, loses both, and the match ends by the gap", async () => {
  test.setTimeout(5 * 60_000);
  const table = { game: "Shelem", name: "Shelem all or nothing" } as const;
  await openTable(bahram, table);
  await sitDown(neda, table.name);
  await start(bahram);
  const players = [
    { page: bahram, calling: "bid" },
    { page: neda, calling: "pass" },
  ] as const;
  const special = (name: "Shelem" | "Blind Shelem") =>
    bahram.getByRole("button", { name, exact: true });
  /** Neda passes and the bots call, until Bahram may call. */
  const untilBahramCalls = () =>
    playShelemUntil(
      [{ page: neda, calling: "pass" }],
      () => special("Shelem").isVisible(),
      callIfAsked,
    );
  const points = async (page: Page) =>
    (await result(page).locator(".result__numbers u").allTextContents()).map(
      (text) => Number(text.replace("−", "-").replace("+", "")),
    );

  // Hand 1: Bahram bids Shelem. Nothing in points is higher, so he is the
  // declarer once the others have passed. His tag says "Shelem".
  await untilBahramCalls();
  await special("Shelem").click();
  await playShelemUntil(
    [{ page: neda, calling: "pass" }],
    () => pickCards(bahram).first().isVisible(),
    callIfAsked,
  );
  await expect(bahram.locator(".my-seat .hakem-tag")).toHaveText("Shelem");
  await expect(tag(neda)).toHaveText("Shelem");
  // He takes the 4 cards, as with a bid in points.
  await expect(pickCards(bahram)).toHaveCount(16);
  await chooseFour(bahram);
  const putDown = bahram.getByRole("button", { name: "Put these 4 down" });
  await putDown.click();
  await expect(putDown).toBeHidden();
  await playShelemUntil(players, () => result(bahram).isVisible());
  // A Shelem wins or loses 330, whatever the points made.
  await expect(
    result(bahram).getByText("You bid Shelem · Trump: Hearts"),
  ).toBeVisible();
  await expect(
    result(neda).getByText(`${BAHRAM.name} bid Shelem · Trump: Hearts`),
  ).toBeVisible();
  // With these cards his team wins 100 of the 165 points, not all of
  // them: the Shelem is lost.
  await expect(result(bahram).getByRole("heading")).toHaveText(
    "Your team did not make the bid",
  );
  expect((await points(bahram))[0]).toBe(-330);
  await expect(result(neda).getByRole("heading")).toHaveText(
    "They did not make their bid",
  );
  expect((await points(neda))[1]).toBe(-330);

  // Hand 2 and hand 3: he bids Blind Shelem. He does not take the 4
  // cards: he holds 12 cards and leads at once. It wins or loses 660.
  const blindShelemHand = async () => {
    await expect(result(bahram)).toBeHidden({ timeout: 10_000 });
    await untilBahramCalls();
    await special("Blind Shelem").click();
    await expect(bahram.locator(".my-seat .hakem-tag")).toHaveText(
      "Blind Shelem",
    );
    await expect(cloth(bahram).getByText("No trump yet")).toBeVisible();
    await expect(handCards(bahram)).toHaveCount(12);
    await expect(pickCards(bahram)).toHaveCount(0);
    await expect(turnLine(bahram)).toContainText("Your lead");
    await playShelemUntil(players, () => result(bahram).isVisible());
  };
  // Hand 2 is lost: 990 below zero, against 155.
  await blindShelemHand();
  await expect(
    result(bahram).getByText("You bid Blind Shelem · Trump: Spades"),
  ).toBeVisible();
  await expect(result(bahram).getByRole("heading")).toHaveText(
    "Your team did not make the bid",
  );
  expect((await points(bahram))[0]).toBe(-660);
  // Hand 3 is lost too, and with it the match: the other team leads by
  // 1165 points or more. Both people read it from their own side.
  await blindShelemHand();
  await expect(result(bahram).getByText("Match over · 3 hands")).toBeVisible();
  await expect(result(bahram).getByRole("heading")).toHaveText(
    "They won the match",
  );
  await expect(result(bahram).locator(".result__numbers b")).toHaveText([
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
  const sheet = bahram.locator(".score-box .score-sheet__hands tbody");
  await expect(sheet.getByText("Blind Shelem").first()).toBeVisible();
  await expect(sheet.locator("tr").last()).toContainText("Shelem");
});
