import { expect, test, type Page } from "@playwright/test";
import { adminPage, newMember, newPerson, type Person } from "./people.ts";
import {
  button,
  cloth,
  handNumber,
  lastHands,
  leaveTable,
  myCards,
  now,
  openPokerTable,
  playUntil,
  scoreLine,
  seat,
  sheetLines,
  showdown,
  sitDownAt,
  takeTurn,
} from "./pokerTable.ts";
import { linkFromMail } from "./server.ts";

/*
 * More poker on the real server, each story at a table of its own: a
 * hand in Persian, a turn timer that runs out, and a guest who sits down
 * and plays a hand.
 */
test.describe.configure({ mode: "serial" });

const NASRIN: Person = {
  email: "poker-nasrin@e2e.test",
  name: "Nasrin",
  password: "nasrin-password-1",
};
const SAMAN: Person = {
  email: "poker-saman@e2e.test",
  name: "Saman",
  password: "saman-password-1",
};
const GUEST = { email: "poker-guest@e2e.test", name: "Dara" };

let admin: Page;
let nasrin: Page;
let saman: Page;

const isAsked = (page: Page) => button(page, "Fold").isVisible();

test.beforeAll(async ({ browser }) => {
  admin = await adminPage(browser);
  nasrin = await newMember(browser, admin, NASRIN);
  saman = await newMember(browser, admin, SAMAN);
});

/** Both leave their table and are back in the lobby. */
async function bothLeave() {
  for (const page of [nasrin, saman]) {
    await leaveTable(page);
    await expect(page.getByRole("heading", { name: "Tables" })).toBeVisible();
  }
}

test("in Persian: a person plays a hand of Hold'em and reads the result", async () => {
  test.setTimeout(120_000);
  await openPokerTable(nasrin, {
    name: "Persian evening",
    variant: "No-Limit Hold’em",
    seats: 2,
    buyIn: 50,
    bots: false,
  });
  await sitDownAt(saman, "Persian evening");

  // Nasrin switches the page to Persian with the language button. The
  // page turns right to left. The cloth does not mirror.
  await nasrin.getByRole("button", { name: "فارسی" }).first().click();
  await expect(nasrin.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(cloth(nasrin)).toHaveAttribute("dir", "ltr");
  await expect(cloth(nasrin).getByText("پیش از بازی")).toBeVisible();
  await expect(
    cloth(nasrin).getByText(/^هولدم نولیمیت · بلایند ۱ \/ ۲ · ورودی ۵۰ /),
  ).toBeVisible();
  await cloth(nasrin).getByRole("button", { name: "شروع دست اول" }).click();

  // The score line and her own row are in Persian, with Persian digits.
  // The cards keep their Latin ranks.
  await expect(scoreLine(nasrin)).toContainText("هولدم");
  await expect(scoreLine(nasrin)).toContainText("بلایند ۱ / ۲");
  await expect(scoreLine(nasrin)).toContainText("دست ۱");
  const mine = cloth(nasrin).getByRole("group", { name: "برگ‌های شما" });
  await expect(mine.locator(".playing-card")).toHaveCount(2);
  const ranks = await mine.locator(".playing-card b").allInnerTexts();
  expect(ranks.every((rank) => /^(10|[2-9AKQJ])$/.test(rank))).toBe(true);
  await expect(cloth(nasrin).locator(".pk-pot")).toContainText(/پات [۰-۹]+/);

  // They check and call to the end. Nasrin plays with the Persian buttons.
  const end = () => cloth(nasrin).getByText("رو کردن برگ‌ها").isVisible();
  let said = "";
  while (!(await end())) {
    const fold = cloth(nasrin).getByRole("button", { name: "فولد" });
    if (await fold.isVisible()) {
      const line = await now(nasrin).innerText();
      expect(line).toContain("نوبت شماست");
      const check = cloth(nasrin).getByRole("button", { name: "چک" });
      const call = cloth(nasrin).getByRole("button", { name: /^کال [۰-۹]+$/ });
      const target = (await check.isVisible()) ? check : call;
      said = (await check.isVisible()) ? "چک کردید" : "کال کردید";
      const pressed = await target.elementHandle();
      await target.click();
      await pressed?.waitForElementState("hidden");
    } else if (await takeTurn(saman, "call")) {
      // Saman checked or called, in English.
    } else {
      await nasrin.waitForTimeout(150);
    }
  }
  expect(said).not.toBe("");

  // The showdown, the count to the next hand and the sheet are Persian.
  await expect(cloth(nasrin).locator(".pk-showdown")).toContainText(
    /پات [۰-۹]+/,
  );
  await expect(now(nasrin)).toContainText(/دست بعد|چیپ شما تمام شد/);
  const sheet = nasrin.locator(".score-box .pk-sheet");
  await expect(sheet.getByText("برد و باخت")).toBeVisible();
  await expect(sheet.getByText("دست‌های آخر")).toBeVisible();
  await expect(sheet.locator("tbody tr").first()).toContainText(/[۰-۹]/);
  // Saman, at the same table, reads it all in English.
  await expect(showdown(saman)).toContainText("Pot");

  // She leaves, in Persian.
  await nasrin.getByRole("button", { name: "بلند شدن از میز" }).first().click();
  const question = nasrin.getByRole("dialog");
  await expect(
    question.getByText("چیپ‌هایتان را با خودتان می‌برید"),
  ).toBeVisible();
  await expect(
    question.getByText(/با ۵۰ نشستید و با [۰-۹]+ بلند می‌شوید\./),
  ).toBeVisible();
  await question.getByRole("button", { name: "بلند شدن از میز" }).click();
  await expect(nasrin.getByRole("heading", { name: "میزها" })).toBeVisible();
  // Back to English for the next stories.
  await nasrin.getByRole("button", { name: "English" }).first().click();
  await leaveTable(saman);
  await expect(saman.getByRole("heading", { name: "Tables" })).toBeVisible();
});

test("a turn timer runs out: the game checks for a person who can check, and folds for one who cannot", async () => {
  test.setTimeout(150_000);
  await openPokerTable(nasrin, {
    name: "Timed evening",
    variant: "No-Limit Hold’em",
    seats: 2,
    buyIn: 50,
    bots: false,
    timer: true,
  });
  await expect(cloth(nasrin).getByText(/20 seconds a turn/)).toBeVisible();
  await sitDownAt(saman, "Timed evening");
  await button(nasrin, "Start the first hand").click();

  // The small blind acts first and calls. Now the big blind may check
  // or raise, and does nothing.
  await expect
    .poll(async () => (await isAsked(nasrin)) || (await isAsked(saman)))
    .toBe(true);
  const [first, idle] = (await isAsked(nasrin))
    ? [nasrin, saman]
    : [saman, nasrin];
  const idleName = idle === nasrin ? NASRIN.name : SAMAN.name;
  const firstName = first === nasrin ? NASRIN.name : SAMAN.name;
  await button(first, "Call 1").click();
  await expect(button(idle, "Check")).toBeVisible();
  // No number counts down at first. In the last seconds it does.
  const seconds = cloth(idle).locator(".pk-now__seconds");
  await expect(seconds).toHaveCount(0);
  await expect(seconds).toHaveText(/^[1-8]$/, { timeout: 20_000 });
  // The time runs out: the game checks for them, and the flop comes for
  // both. On the flop the big blind acts first, so it is their turn
  // again, with the whole time.
  const board = (page: Page) =>
    cloth(page).locator(".pk-board .playing-card[role=img]");
  await expect(board(first)).toHaveCount(3, { timeout: 15_000 });
  await expect(board(idle)).toHaveCount(3);
  await expect(now(first)).toContainText(`${idleName}’s turn`);
  await expect(button(idle, "Check")).toBeVisible();
  await expect(seconds).toHaveCount(0);

  // This time they bet, and the other person does nothing: a bet cannot
  // be checked, so the game folds for them.
  await button(idle, "Bet 2").click();
  await expect(button(first, "Call 2")).toBeVisible();
  await expect(now(first)).toContainText(/You folded|Next hand/, {
    timeout: 30_000,
  });
  await expect(seat(idle, firstName)).toContainText("Folded");
  // The hand is over with no showdown, and the bet won the pot.
  await expect(cloth(idle).locator(".pk-pot")).toContainText(
    `${idleName} wins 4`,
  );
  await expect(lastHands(idle).first()).toContainText("no showdown");
  const lines = await sheetLines(idle);
  expect(lines.reduce((sum, line) => sum + line.net, 0)).toBe(0);
  expect(lines.find((line) => line.name === idleName)?.chips).toBe(52);
  await bothLeave();
});

test("a guest comes in by a table invite, sits down, and plays a hand", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  await openPokerTable(nasrin, {
    name: "Guest evening",
    variant: "No-Limit Hold’em",
    seats: 3,
    buyIn: 50,
    bots: false,
  });
  // Nasrin invites a person with no account, from the table.
  await button(nasrin, "Invite someone").click();
  const invite = nasrin.getByRole("dialog", { name: "Invite a friend" });
  await invite.getByLabel("Email address").fill(GUEST.email);
  await invite.getByRole("button", { name: "Send invite" }).click();
  await expect(invite.getByText(`Invite sent to ${GUEST.email}`)).toBeVisible();
  await invite.getByRole("button", { name: "Close" }).click();

  // The guest follows the link in the mail. They watch first.
  const guest = await newPerson(browser);
  const link = await linkFromMail(GUEST.email);
  expect(link).toContain("/guest/");
  await guest.goto(link);
  await guest.getByLabel("Your name").fill(GUEST.name);
  await guest.getByRole("button", { name: "Sit down at the table" }).click();
  await expect(guest).toHaveURL(/\/tables\/[^/]+$/);
  await expect(cloth(guest).getByText("You are watching")).toBeVisible();
  // A guest has only this table: no way to the lobby.
  await expect(guest.getByRole("link", { name: "Lobby" })).toHaveCount(0);

  // They take a seat with the buy-in, and the host starts.
  await button(guest, /^Sit down · /).click();
  await expect(seat(nasrin, GUEST.name)).toContainText("50");
  await expect(now(guest)).toContainText("Waiting for the host");
  await button(nasrin, "Start the first hand").click();
  await expect.poll(async () => (await myCards(guest)).length).toBe(2);
  await expect.poll(async () => (await myCards(nasrin)).length).toBe(2);

  // They play the hand to its end. The guest is on the sheet by name.
  await playUntil(
    [
      { page: nasrin, style: "call" },
      { page: guest, style: "call" },
    ],
    async () => (await lastHands(nasrin).count()) >= 1,
  );
  expect(await handNumber(guest)).toBeGreaterThanOrEqual(1);
  const lines = await sheetLines(guest);
  expect(lines.map((line) => line.name).sort()).toEqual(
    [GUEST.name, NASRIN.name].sort(),
  );
  expect(lines.reduce((sum, line) => sum + line.net, 0)).toBe(0);

  // The leave question tells a guest how to come back.
  await guest.getByRole("button", { name: "Leave the table" }).first().click();
  const question = guest.getByRole("dialog", { name: "Leave the table?" });
  await expect(
    question.getByText(
      `You are a guest here. To play again, ask ${NASRIN.name} for a new invite.`,
    ),
  ).toBeVisible();
  await question.getByRole("button", { name: "Stay at the table" }).click();
  await leaveTable(nasrin);
});
