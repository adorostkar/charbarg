import { expect, test, type Page } from "@playwright/test";
import {
  adminPage,
  claimName,
  newMember,
  newPerson,
  type Person,
} from "./people.ts";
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
import { linkFromMail } from "./server.ts";

/*
 * More poker on the real server, each story at a table of its own: a
 * hand in Persian, a turn timer that runs out in a betting round and in
 * the draw, and a guest who sits down and plays a hand.
 *
 * The test server deals the same cards every time (TEST_DEAL_SEED), so
 * each story knows its cards. At a Hold'em table of two the host has
 * the button and the small blind, and the other player wins the first
 * hand with two pair when it is checked down.
 */
test.describe.configure({ mode: "serial" });

const NAHID: Person = {
  email: "poker-nahid@e2e.test",
  name: "Nahid",
  password: "nahid-password-1",
};
const SEPEHR: Person = {
  email: "poker-sepehr@e2e.test",
  name: "Sepehr",
  password: "sepehr-password-1",
};
const GUEST = { email: "poker-guest@e2e.test", name: "Dara" };

let admin: Page;
let nahid: Page;
let sepehr: Page;

test.beforeAll(async ({ browser }) => {
  admin = await adminPage(browser);
  nahid = await newMember(browser, admin, NAHID);
  sepehr = await newMember(browser, admin, SEPEHR);
});

/** Both leave their table and are back in the lobby. */
async function bothLeave() {
  for (const page of [nahid, sepehr]) {
    await leaveTable(page);
    await expect(page.getByRole("heading", { name: "Tables" })).toBeVisible();
  }
}

test("in Persian: a person plays a hand of Hold'em and reads the result", async () => {
  test.setTimeout(120_000);
  await openPokerTable(nahid, {
    name: "Persian evening",
    variant: "No-Limit Hold’em",
    seats: 2,
    buyIn: 50,
    bots: false,
  });
  await sitDownAt(sepehr, "Persian evening");

  // Nahid switches the page to Persian with the language button. The
  // page turns right to left. The cloth does not mirror.
  await nahid.getByRole("button", { name: "فارسی" }).first().click();
  await expect(nahid.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(cloth(nahid)).toHaveAttribute("dir", "ltr");
  await expect(cloth(nahid).getByText("پیش از بازی")).toBeVisible();
  await expect(
    cloth(nahid).getByText(/^هولدم نولیمیت · بلایند ۱ \/ ۲ · ورودی ۵۰ /),
  ).toBeVisible();
  await cloth(nahid).getByRole("button", { name: "شروع دست اول" }).click();

  // The score line and her own row are in Persian, with Persian digits.
  // The cards keep their Latin ranks.
  await expect(scoreLine(nahid)).toContainText("هولدم");
  await expect(scoreLine(nahid)).toContainText("بلایند ۱ / ۲");
  await expect(scoreLine(nahid)).toContainText("دست ۱");
  const mine = cloth(nahid).getByRole("group", { name: "برگ‌های شما" });
  await expect(mine.locator(".playing-card")).toHaveCount(2);
  const ranks = await mine.locator(".playing-card b").allInnerTexts();
  expect(ranks.every((rank) => /^(10|[2-9AKQJ])$/.test(rank))).toBe(true);
  await expect(cloth(nahid).locator(".pk-pot")).toContainText("پات ۳");

  /** Nahid presses a Persian button, and the server takes the step. */
  const pressFa = async (name: string) => {
    const target = cloth(nahid).getByRole("button", { name, exact: true });
    await expect(target).toBeVisible({ timeout: 15_000 });
    const pressed = await target.elementHandle();
    await target.click();
    await pressed?.waitForElementState("hidden");
  };
  // Nahid has the button: with two players she is the small blind and
  // acts first. She calls, and Sepehr checks, in English.
  await expect(now(nahid)).toContainText("نوبت شماست");
  await expect(now(nahid)).toContainText("۱ برای کال");
  await pressFa("کال ۱");
  await expect(now(nahid)).toContainText("۱ کال کردید");
  await press(sepehr, "Check");
  // On the flop, the turn and the river Sepehr is first. Both check.
  for (const cards of [3, 4, 5]) {
    await expect(
      cloth(nahid).locator(".pk-board .playing-card[role=img]"),
    ).toHaveCount(cards);
    await press(sepehr, "Check");
    await expect(now(nahid)).toContainText("هنوز کسی بت نکرده");
    await pressFa("چک");
    if (cards < 5) await expect(now(nahid)).toContainText("چک کردید");
  }

  // The showdown: Sepehr wins the pot of 4 with two pair. Nahid lost and
  // did not show. The count to the next hand and the sheet are Persian.
  await expect(cloth(nahid).getByText("رو کردن برگ‌ها")).toBeVisible();
  await expect(cloth(nahid).locator(".pk-showdown li")).toHaveText(
    `پات ۴${SEPEHR.name} · دو جفت`,
  );
  await expect(cloth(nahid).getByText(/· رو نکرد$/)).toBeVisible();
  await expect(now(nahid)).toContainText("دست بعد");
  const sheet = nahid.locator(".score-box .pk-sheet");
  await expect(sheet.getByText("برد و باخت")).toBeVisible();
  await expect(sheet.getByText("دست‌های آخر")).toBeVisible();
  const row = sheet.locator("tbody tr").first();
  await expect(row).toContainText(NAHID.name);
  await expect(row).toContainText("۴۸");
  await expect(row).toContainText("−۲");
  await expect(sheet.locator("table").nth(1).locator("tbody tr")).toHaveText(
    `۱${SEPEHR.name}۴دو جفت`,
  );
  // Sepehr, at the same table, reads it all in English, and sees his own
  // cards face up.
  expect(await potLines(sepehr)).toEqual([`Pot 4 | ${SEPEHR.name} · Two pair`]);
  expect(await myCards(sepehr)).toEqual(cardNames("AS 4D"));

  // She leaves, in Persian.
  await nahid.getByRole("button", { name: "ترک میز" }).first().click();
  const question = nahid.getByRole("dialog");
  await expect(
    question.getByText("ژتون‌هایتان را با خودتان می‌برید"),
  ).toBeVisible();
  await expect(
    question.getByText(/با ۵۰ نشستید و با [۰-۹]+ بلند می‌شوید\./),
  ).toBeVisible();
  await question.getByRole("button", { name: "ترک میز" }).click();
  await expect(nahid.getByRole("heading", { name: "میزها" })).toBeVisible();
  // Back to English for the next stories.
  await nahid.getByRole("button", { name: "English" }).first().click();
  await leaveTable(sepehr);
  await expect(sepehr.getByRole("heading", { name: "Tables" })).toBeVisible();
});

test("a turn timer runs out: the game checks for a person who can check, and folds for one who cannot", async () => {
  test.setTimeout(150_000);
  await openPokerTable(nahid, {
    name: "Timed evening",
    variant: "No-Limit Hold’em",
    seats: 2,
    buyIn: 50,
    bots: false,
    timer: true,
  });
  await expect(cloth(nahid).getByText(/20 seconds a turn/)).toBeVisible();
  await sitDownAt(sepehr, "Timed evening");
  await button(nahid, "Start the first hand").click();

  // Nahid has the button and the small blind: she acts first and
  // calls. Now Sepehr, the big blind, may check or raise, and does nothing.
  await press(nahid, "Call 1");
  await expect(button(sepehr, "Check")).toBeVisible();
  // No number counts down at first. In the last seconds it does.
  const seconds = cloth(sepehr).locator(".pk-now__seconds");
  await expect(seconds).toHaveCount(0);
  await expect(seconds).toHaveText(/^[1-8]$/, { timeout: 20_000 });
  // The time runs out: the game checks for him, and a slip says so to
  // both. The flop comes.
  const slip = (page: Page) => cloth(page).locator(".slip");
  await expect(slip(sepehr)).toHaveText(
    "You ran out of timeThe game checked for you.",
    { timeout: 15_000 },
  );
  await expect(slip(nahid)).toHaveText(
    `${SEPEHR.name} ran out of timeThe game checked for ${SEPEHR.name}.`,
  );
  expect(await boardCards(nahid)).toEqual(cardNames("KS 3H 3D"));
  expect(await boardCards(sepehr)).toEqual(cardNames("KS 3H 3D"));
  // On the flop the big blind acts first, so it is his turn again, with
  // the whole time.
  await expect(now(nahid)).toContainText(`${SEPEHR.name}’s turn`);
  await expect(button(sepehr, "Check")).toBeVisible();
  await expect(seconds).toHaveCount(0);

  // This time he bets, and Nahid does nothing: a bet cannot be checked,
  // so the game folds for her, and the slip says that.
  await press(sepehr, "Bet 2");
  await expect(button(nahid, "Call 2")).toBeVisible();
  await expect(slip(nahid)).toHaveText(
    "You ran out of timeThe game folded for you.",
    { timeout: 30_000 },
  );
  await expect(slip(sepehr)).toHaveText(
    `${NAHID.name} ran out of timeThe game folded for ${NAHID.name}.`,
  );
  await expect(seat(sepehr, NAHID.name)).toContainText("Folded");
  // The hand is over with no showdown, and the bet won the pot.
  await expect(cloth(sepehr).locator(".pk-pot")).toContainText(
    `${SEPEHR.name} wins 4`,
  );
  await expect
    .poll(() => handRows(sepehr))
    .toEqual([["1", SEPEHR.name, "4", "no showdown"]]);
  expect(await sheetLines(sepehr)).toEqual([
    sheetLine(SEPEHR.name, 50, 52, 2),
    sheetLine(NAHID.name, 50, 48, -2),
  ]);
  await bothLeave();
});

test("a turn timer runs out in the draw: the game keeps the cards", async () => {
  test.setTimeout(120_000);
  await openPokerTable(nahid, {
    name: "Timed draw",
    variant: "Five-Card Draw",
    seats: 2,
    buyIn: 50,
    bots: false,
    timer: true,
  });
  await sitDownAt(sepehr, "Timed draw");
  await button(nahid, "Start the first hand").click();

  // The first betting round: Nahid calls the big blind, Sepehr checks.
  await press(nahid, "Call 1");
  await press(sepehr, "Check");
  // The draw: Sepehr is first, marks a card to change, and then does
  // nothing. The time runs out: the game changes no card for him.
  await expect(now(sepehr)).toContainText("Change cards");
  const held = cardNames("AS 4D KS 3D 4S");
  expect(await myCards(sepehr)).toEqual(held);
  await cloth(sepehr).getByRole("button", { name: "A Spades" }).click();
  await expect(button(sepehr, "Change 1 card")).toBeVisible();
  const slip = (page: Page) => cloth(page).locator(".slip");
  await expect(slip(sepehr)).toHaveText(
    "You ran out of timeThe game kept all 5 cards for you.",
    { timeout: 30_000 },
  );
  await expect(slip(nahid)).toHaveText(
    `${SEPEHR.name} ran out of timeThe game kept all 5 cards for ${SEPEHR.name}.`,
  );
  await expect(seat(nahid, SEPEHR.name)).toContainText("Kept all 5");
  expect(await myCards(sepehr)).toEqual(held);
  await expect(button(sepehr, "Change 1 card")).toBeHidden();

  // Nahid keeps her cards too. Both check, and Sepehr wins with his pair.
  await press(nahid, "Keep all 5");
  await press(sepehr, "Check");
  await press(nahid, "Check");
  for (const page of [nahid, sepehr]) {
    await expect(showdown(page)).toBeVisible();
    expect(await potLines(page)).toEqual([`Pot 4 | ${SEPEHR.name} · Pair`]);
  }
  expect(await shownCards(nahid, SEPEHR.name)).toEqual(held);
  await bothLeave();
});

test("a guest comes in by a table invite, sits down, and plays a hand", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  await openPokerTable(nahid, {
    name: "Guest evening",
    variant: "No-Limit Hold’em",
    seats: 3,
    buyIn: 50,
    bots: false,
  });
  // Nahid invites a person with no account, from the table.
  await button(nahid, "Invite someone").click();
  const invite = nahid.getByRole("dialog", { name: "Invite a friend" });
  await invite.getByRole("button", { name: "By email" }).click();
  await invite.getByLabel("Email address").fill(GUEST.email);
  await invite.getByRole("button", { name: "Send invite" }).click();
  await expect(invite.getByText(`Invite sent to ${GUEST.email}`)).toBeVisible();
  await invite.getByRole("button", { name: "Close" }).click();

  // The guest follows the link in the mail. They watch first.
  const guest = await newPerson(browser);
  const link = await linkFromMail(GUEST.email);
  expect(link).toContain("/guest/");
  await guest.goto(link);
  await guest.getByLabel("Your name").fill(claimName(GUEST.name));
  await guest.getByRole("button", { name: "Sit down at the table" }).click();
  await expect(guest).toHaveURL(/\/tables\/[^/]+$/);
  await expect(cloth(guest).getByText("You are watching")).toBeVisible();
  // A guest has only this table: no way to the lobby.
  await expect(guest.getByRole("link", { name: "Lobby" })).toHaveCount(0);

  // They take a seat with the buy-in, and the host starts.
  await button(guest, /^Sit down · /).click();
  await expect(seat(nahid, GUEST.name)).toContainText("50");
  await expect(now(guest)).toContainText("Waiting for the host");
  await button(nahid, "Start the first hand").click();
  await expect.poll(async () => (await myCards(guest)).length).toBe(2);
  await expect.poll(async () => (await myCards(nahid)).length).toBe(2);

  // They check the hand down. The guest wins it with two pair, and is
  // on the sheet by name.
  await expect.poll(() => myCards(guest)).toEqual(cardNames("AS 4D"));
  await playUntil(
    [
      { page: nahid, plan: "call" },
      { page: guest, plan: "call" },
    ],
    () => showdown(guest).isVisible(),
  );
  expect(await potLines(nahid)).toEqual([`Pot 4 | ${GUEST.name} · Two pair`]);
  expect(await shownCards(nahid, GUEST.name)).toEqual(cardNames("AS 4D"));
  await expect
    .poll(() => handRows(guest))
    .toEqual([["1", GUEST.name, "4", "Two pair"]]);
  expect(await sheetLines(guest)).toEqual([
    sheetLine(GUEST.name, 50, 52, 2),
    sheetLine(NAHID.name, 50, 48, -2),
  ]);

  // The leave question tells a guest how to come back.
  await guest.getByRole("button", { name: "Leave the table" }).first().click();
  const question = guest.getByRole("dialog", { name: "Leave the table?" });
  await expect(
    question.getByText(
      `You are a guest here. To play again, ask ${NAHID.name} for a new invite.`,
    ),
  ).toBeVisible();
  await question.getByRole("button", { name: "Stay at the table" }).click();
  await leaveTable(nahid);
});
