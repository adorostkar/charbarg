import { expect, test } from "@playwright/test";
import { adminPage, newMember, type Person } from "./people.ts";
import { cloth, playUntil, result } from "./table.ts";

/*
 * A whole match of Hokm on the real server: two people in two browsers
 * against each other, with a bot as the partner of each. They play with
 * the controls of the pages until one team has seven points.
 *
 * It takes some minutes: a trick stays on the table for a moment, as it
 * does for people. So it is not part of `npm run e2e`. Run it with
 * `npm run e2e:match`.
 */
const BABAK: Person = {
  email: "babak@e2e.test",
  name: "Babak",
  password: "babak-password-1",
};
const MINA: Person = {
  email: "mina@e2e.test",
  name: "Mina",
  password: "mina-password-1",
};

test("two people play a whole match for a stake, see who owes whom and the stats, and can start another", async ({
  browser,
}) => {
  test.setTimeout(15 * 60_000);
  const admin = await adminPage(browser);
  const babak = await newMember(browser, admin, BABAK);
  const mina = await newMember(browser, admin, MINA);

  // Babak opens a table with bots. Mina takes the next seat: the two
  // are on different teams.
  await babak.getByRole("button", { name: "New table" }).click();
  const form = babak.getByRole("dialog", { name: "New table" });
  await form.getByLabel("Table name").fill("Whole match");
  await form.getByRole("button", { name: "Bots may fill them" }).click();
  await form.getByRole("button", { name: "Open the table" }).click();
  await mina
    .locator("article", { hasText: "Whole match" })
    .getByRole("button", { name: "Sit down" })
    .click();
  await expect(
    cloth(babak).getByText(MINA.name, { exact: true }),
  ).toBeVisible();
  await babak.getByRole("button", { name: "Start the game" }).click();

  // They play hand after hand until the end of the match shows.
  const matchOver = (text: string) =>
    result(babak).getByRole("heading", { name: text });
  let hands = 0;
  let inResult = false;
  await playUntil([babak, mina], async () => {
    // Count the results of hands as they pass.
    const shown = await result(babak)
      .getByText(/^Hand \d+$/)
      .isVisible();
    if (shown && !inResult) hands += 1;
    inResult = shown;
    return (
      (await matchOver("Your team won the match").isVisible()) ||
      (await matchOver("They won the match").isVisible())
    );
  });

  // Both see the end, each from their own side, with the same points.
  const babakWon = await matchOver("Your team won the match").isVisible();
  await expect(
    result(mina).getByRole("heading", {
      name: babakWon ? "They won the match" : "Your team won the match",
    }),
  ).toBeVisible();
  const points = async (page: typeof babak) =>
    (await result(page).locator(".result__numbers b").allTextContents()).map(
      Number,
    );
  const [we, they] = await points(babak);
  expect(Math.max(we!, they!)).toBeGreaterThanOrEqual(7);
  expect(await points(mina)).toEqual([they, we]);
  // The match had at least three hands: a hand gives three points at most.
  expect(hands).toBeGreaterThanOrEqual(2);
  await expect(
    result(babak).getByText(/^Match over · \d+ hands$/),
  ).toBeVisible();

  // The stake is 10 a player. The two sit in the first two seats, so the
  // one who lost owes the stake to the one who won: the slip says so to
  // each of them, from their own side.
  const [winner, loser] = babakWon ? [babak, mina] : [mina, babak];
  const [WINNER, LOSER] = babakWon ? [BABAK, MINA] : [MINA, BABAK];
  await expect(
    result(winner).getByText(`${LOSER.name} owes you`),
  ).toBeVisible();
  await expect(result(loser).getByText(`You owe ${WINNER.name}`)).toBeVisible();

  // Another match: back to the table before a game. The bots are gone.
  await babak.getByRole("button", { name: "Play another match" }).click();
  await expect(cloth(babak).getByText("Before the game")).toBeVisible();
  await expect(
    cloth(babak).getByText(MINA.name, { exact: true }),
  ).toBeVisible();
  await expect(cloth(babak).getByText("2 seats are free")).toBeVisible();

  // Who owes whom: both see the same amount, with opposite signs.
  const summary = (page: typeof babak) => page.locator(".stats-summary");
  const account = (page: typeof babak, name: string) =>
    page.locator(".account", { hasText: name });
  await winner.goto("/debts");
  await expect(summary(winner)).toHaveText(
    "€10is owed to you€0is what you owe+€10in total",
  );
  await expect(account(winner, LOSER.name)).toContainText("owes you€10");
  await loser.goto("/debts");
  await expect(summary(loser)).toHaveText(
    "€0is owed to you€10is what you owe−€10in total",
  );
  await expect(account(loser, WINNER.name)).toContainText("you owe€10");

  // Behind the amount is the match. Only the one who is owed can mark
  // it as paid.
  await account(loser, WINNER.name).getByRole("button").first().click();
  await expect(account(loser, WINNER.name)).toContainText("Whole match");
  await expect(account(loser, WINNER.name)).toContainText("Today · Lost");
  await expect(
    loser.getByText(`Only ${WINNER.name} can mark this as paid.`),
  ).toBeVisible();
  await expect(loser.getByRole("button", { name: "Mark as paid" })).toHaveCount(
    0,
  );

  // The winner marks a part as paid: 4 of the 10. The rest stays open.
  await account(winner, LOSER.name).getByRole("button").first().click();
  await expect(account(winner, LOSER.name)).toContainText("Today · Won");
  await winner.getByRole("button", { name: "Mark as paid" }).click();
  const pay = winner.getByRole("dialog", { name: "Mark as paid" });
  await expect(pay.getByLabel("Amount (€)")).toHaveValue("10");
  await pay.getByLabel("Amount (€)").fill("4");
  await pay.getByRole("button", { name: "Mark as paid" }).click();
  await expect(winner.getByText("Marked as paid.")).toBeVisible();
  await expect(summary(winner)).toHaveText(
    "€6is owed to you€0is what you owe+€6in total",
  );
  await expect(account(winner, LOSER.name)).toContainText(
    `${LOSER.name} paid you`,
  );
  await expect(account(winner, LOSER.name)).toContainText(
    "Today · marked by you",
  );

  // The loser sees the new amount, and the payment with who marked it.
  await loser.reload();
  await expect(summary(loser)).toHaveText(
    "€0is owed to you€6is what you owe−€6in total",
  );
  await account(loser, WINNER.name).getByRole("button").first().click();
  await expect(account(loser, WINNER.name)).toContainText(
    `You paid ${WINNER.name}`,
  );
  await expect(account(loser, WINNER.name)).toContainText(
    `Today · marked by ${WINNER.name}`,
  );
  // The box in the lobby says the same.
  await loser.goto("/");
  await expect(loser.getByText(`You owe ${WINNER.name}`)).toBeVisible();

  // The stats: the match counts for both, with the score and the money.
  // A payment changes who owes whom, not what a game gave.
  const high = Math.max(we!, they!);
  const low = Math.min(we!, they!);
  const recent = (page: typeof babak) =>
    page.locator(".recent li", { hasText: "Whole match" });
  const myRow = (page: typeof babak) => page.locator("tr.is-self");
  await winner.goto("/stats");
  await expect(summary(winner)).toHaveText(
    "1matches played1won (100%)+€10won and lost, in total",
  );
  await expect(recent(winner)).toContainText(`Today · Won ${high} – ${low}`);
  // The partner of each was a bot, from the start.
  await expect(recent(winner)).toContainText(/With Bot \d, against /);
  await expect(recent(winner)).toContainText(LOSER.name);
  await expect(recent(winner)).toContainText("+€10");
  // Other stories leave players on the board too, so the places are
  // not fixed: the one who won is above the one who lost.
  const place = async (page: typeof babak) =>
    Number(await myRow(page).locator("td").first().textContent());
  await expect(myRow(winner)).toContainText("+€10");
  const winnerPlace = await place(winner);
  await expect(
    winner.locator(".stats-table tr", { hasText: LOSER.name }),
  ).toContainText("−€10");

  await loser.goto("/stats");
  await expect(summary(loser)).toHaveText(
    "1matches played0won (0%)−€10won and lost, in total",
  );
  await expect(recent(loser)).toContainText(`Today · Lost ${low} – ${high}`);
  await expect(recent(loser)).toContainText("−€10");
  await expect(myRow(loser)).toContainText("−€10");
  expect(await place(loser)).toBeGreaterThan(winnerPlace);
  // The leaderboard of one game is another answer of the server.
  await loser.getByRole("button", { name: "Hokm" }).click();
  await expect(myRow(loser)).toContainText("−€10");
  // Nobody of this match played Charbarg.
  await loser.getByRole("button", { name: "Charbarg" }).click();
  await expect(myRow(loser)).toHaveCount(0);
  await expect(
    loser
      .getByText("You are not on the board yet.", { exact: false })
      .or(loser.getByText("Nobody has finished a match of Charbarg yet.")),
  ).toBeVisible();
});
