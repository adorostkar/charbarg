import { expect, test, type Page } from "@playwright/test";
import { adminPage, lobby, newMember, type Person } from "./people.ts";
import {
  button,
  cloth,
  now,
  openPokerTable,
  sitDownAt,
  takeTurn,
} from "./pokerTable.ts";

/*
 * Poker adds to who owes whom, on the real server: two people play for
 * a buy-in until one of them has all the chips, both leave, and the
 * table closes. Only then is it counted. Both see the same amount on
 * the Debts page, with opposite signs, and the line opens the slip of
 * the table.
 */
const SHADI: Person = {
  email: "poker-shadi@e2e.test",
  name: "Shadi",
  password: "shadi-password-1",
};
const FARID: Person = {
  email: "poker-farid@e2e.test",
  name: "Farid",
  password: "farid-password-1",
};
const TABLE = "Hold’em for the accounts";
/**
 * The sign of the site currency. The story of the admin settings, which
 * runs before this one, changes the euro to the dollar.
 */
const MONEY = "[€$]";
const BUY_IN = 20;

const account = (page: Page, name: string) =>
  page.locator(".account", { hasText: name });

/** Leave the table by the question, which must say `words`. */
async function leave(page: Page, words: string): Promise<void> {
  await page.getByRole("button", { name: "Leave the table" }).first().click();
  const question = page.getByRole("dialog", { name: "Leave the table?" });
  await expect(question.getByText(words)).toBeVisible();
  await question.getByRole("button", { name: "Leave the table" }).click();
  await expect(lobby(page)).toBeVisible();
}

test("a poker table is counted into who owes whom when it closes, and its line opens the slip of the table", async ({
  browser,
}) => {
  test.setTimeout(3 * 60_000);
  const admin = await adminPage(browser);
  const shadi = await newMember(browser, admin, SHADI);
  const farid = await newMember(browser, admin, FARID);

  await openPokerTable(shadi, {
    name: TABLE,
    variant: "No-Limit Hold’em",
    seats: 2,
    buyIn: BUY_IN,
    bots: false,
  });
  await sitDownAt(farid, TABLE);
  await expect(now(shadi)).toContainText("You can start");
  await button(shadi, "Start the first hand").click();

  // Both put all their chips in, hand after hand, until one has none.
  const out = (page: Page) =>
    cloth(page).getByText("You are out of chips").isVisible();
  while (!(await out(shadi)) && !(await out(farid))) {
    const acted = [
      await takeTurn(shadi, "shove", { rebuy: false }),
      await takeTurn(farid, "shove", { rebuy: false }),
    ];
    if (!acted.includes(true)) await shadi.waitForTimeout(150);
  }
  const shadiLost = await out(shadi);
  const [winner, loser] = shadiLost ? [farid, shadi] : [shadi, farid];
  const [WINNER, LOSER] = shadiLost ? [FARID, SHADI] : [SHADI, FARID];

  // Nothing is owed while the table is open, however the chips stand.
  await loser.goto("/debts");
  await expect(loser.getByText("Nothing is owed")).toBeVisible();
  await loser.goBack();
  await expect(cloth(loser)).toBeVisible();

  // The one who lost leaves first: the result waits for the table to
  // close. The other one is the last person, so the table closes.
  await leave(
    loser,
    "This result stays in the score sheet. When the table closes, it is counted into who owes whom.",
  );
  await leave(
    winner,
    "You are the last person here. When you leave, the table closes and who owes whom is worked out.",
  );

  // Both see the same amount, with opposite signs.
  const summary = (page: Page) => page.locator(".stats-summary");
  await winner.goto("/debts");
  await expect(summary(winner)).toHaveText(
    new RegExp(
      `^${MONEY}20is owed to you${MONEY}0is what you owe\\+${MONEY}20in total$`,
    ),
  );
  await expect(account(winner, LOSER.name)).toContainText("1 game");
  await expect(account(winner, LOSER.name)).toContainText(
    new RegExp(`owes you${MONEY}20`),
  );
  await loser.goto("/debts");
  await expect(summary(loser)).toHaveText(
    new RegExp(
      `^${MONEY}0is owed to you${MONEY}20is what you owe−${MONEY}20in total$`,
    ),
  );
  await expect(account(loser, WINNER.name)).toContainText(
    new RegExp(`you owe${MONEY}20`),
  );

  // Behind the amount is the table, as one line with its own words.
  for (const [page, other, sign] of [
    [winner, LOSER, "\\+"],
    [loser, WINNER, "−"],
  ] as const) {
    await account(page, other.name).getByRole("button").first().click();
    const line = account(page, other.name).getByRole("button", {
      name: new RegExp(`^${TABLE}`),
    });
    await expect(line).toHaveText(
      new RegExp(`^${TABLE}Today · Poker table${sign}${MONEY}20$`),
    );

    // The line opens the slip of the table: the one who won the most
    // first, what each bought in for and left with, and who owes whom.
    await line.click();
    const slip = page.getByRole("dialog", { name: "Poker table" });
    await expect(slip.getByText("Table closed · Today")).toBeVisible();
    const rows = slip.locator("tbody tr");
    const mine = (person: Person) =>
      person === other ? person.name : `${person.name} \\(you\\)`;
    await expect(rows).toHaveText([
      new RegExp(`^${mine(WINNER)}${MONEY}20${MONEY}40\\+${MONEY}20$`),
      new RegExp(`^${mine(LOSER)}${MONEY}20${MONEY}0−${MONEY}20$`),
    ]);
    await expect(slip.locator(".ledger__lines li")).toHaveText([
      new RegExp(
        page === winner
          ? `^${LOSER.name} owes you${MONEY}20$`
          : `^You owe ${WINNER.name}${MONEY}20$`,
      ),
    ]);
    // No bot played, so nothing is said about bots.
    await expect(slip.getByText(/^Bots played/)).toHaveCount(0);
    await slip.getByRole("button", { name: "Close" }).click();
    await expect(slip).toHaveCount(0);
  }

  // The lobby box says the same.
  await winner.goto("/");
  await expect(
    winner.locator(".lobby__side").getByText(`${LOSER.name} owes you`),
  ).toBeVisible();
});
