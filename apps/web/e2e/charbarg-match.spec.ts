import { expect, test, type Page } from "@playwright/test";
import {
  count,
  openCharbargTable,
  playUntil,
  sitDownAt,
} from "./charbargTable.ts";
import { adminPage, newMember, type Person } from "./people.ts";
import { cloth, result } from "./table.ts";

/*
 * A whole match of Charbarg on the real server: two people in two
 * browsers against each other, at a table of four, with a bot as the
 * partner of each. They play with the controls of the pages until one
 * team has 62 points.
 *
 * It takes some minutes: a capture stays on the table for a moment and
 * the count of a hand for five seconds, as they do for people. So it is
 * not part of `npm run e2e`. Run it with `npm run e2e:charbarg-match`.
 */
const MARYAM: Person = {
  email: "maryam@e2e.test",
  name: "Maryam",
  password: "maryam-password-1",
};
const SOROUSH: Person = {
  email: "soroush@e2e.test",
  name: "Soroush",
  password: "soroush-password-1",
};
const TABLE = "Whole Charbarg match";
/**
 * The match points after each hand, Maryam's team first. The server of
 * the checks deals the same cards in every run (see `start-server.ts`).
 */
const MATCH = [
  [17, 3],
  [43, 7],
  [47, 28],
  [55, 45],
  [66, 54],
];

test("two people play a whole match of Charbarg against each other, and can start another", async ({
  browser,
}) => {
  test.setTimeout(25 * 60_000);
  const admin = await adminPage(browser);
  const maryam = await newMember(browser, admin, MARYAM);
  const soroush = await newMember(browser, admin, SOROUSH);

  // Maryam opens a table of four with bots. Soroush takes the next seat:
  // the two are on different teams.
  await openCharbargTable(maryam, TABLE, 4, true);
  await sitDownAt(soroush, TABLE);
  await expect(
    cloth(maryam).getByText(SOROUSH.name, { exact: true }),
  ).toBeVisible();
  await maryam.getByRole("button", { name: "Start the game" }).click();
  for (const page of [maryam, soroush]) {
    // Two bots take the free seats. With more than one bot at a table
    // they have numbers.
    for (const bot of ["Bot 1", "Bot 2"]) {
      await expect(
        cloth(page).locator(".seat").getByText(bot, { exact: true }),
      ).toHaveCount(1);
    }
    // The score line has two teams.
    await expect(page.locator(".score-line")).toContainText("We");
    await expect(page.locator(".score-line")).toContainText("They");
  }
  await expect(cloth(maryam).locator(".seat--e")).toContainText(SOROUSH.name);

  // They play hand after hand until the end of the match shows.
  const matchOver = (page: Page) =>
    result(page).getByRole("heading", { name: /won the match$/ });
  let hands = 0;
  let inCount = false;
  /** The match points on the score line after each hand, mine first. */
  const scores: number[][] = [];
  await playUntil([maryam, soroush], async () => {
    // Count the hands as their counts pass.
    const shown = await count(maryam).isVisible();
    if (shown && !inCount) {
      hands += 1;
      scores.push(
        (
          await maryam.locator(".score-line .match-points b").allTextContents()
        ).map(Number),
      );
    }
    inCount = shown;
    return matchOver(maryam).isVisible();
  });

  // Both see the end, each from their own side, with the same points.
  const maryamWon = await result(maryam)
    .getByRole("heading", { name: "Your team won the match" })
    .isVisible();
  await expect(
    result(soroush).getByRole("heading", {
      name: maryamWon ? "They won the match" : "Your team won the match",
    }),
  ).toBeVisible();
  const points = async (page: Page) =>
    (await result(page).locator(".result__numbers b").allTextContents()).map(
      Number,
    );
  const [we, they] = await points(maryam);
  expect(await points(soroush)).toEqual([they, we]);
  // The winner has 62 points or more, and more than the other team.
  expect(Math.max(we!, they!)).toBeGreaterThanOrEqual(62);
  expect(we! > they!).toBe(maryamWon);
  // The points only went up from hand to hand, to the final score.
  expect(scores.at(-1)).toEqual([we, they]);
  for (const [index, score] of scores.entries()) {
    const before = scores[index - 1] ?? [0, 0];
    expect(score[0]!).toBeGreaterThanOrEqual(before[0]!);
    expect(score[1]!).toBeGreaterThanOrEqual(before[1]!);
  }
  // A hand gives 20 points, and 5 more for each sur: a match needs more
  // than one hand.
  expect(hands).toBeGreaterThanOrEqual(2);
  // The cards are the same in every run, the bots choose the same, and
  // the two people always play the first card of their hand. So the
  // match goes the same way every time: Maryam's team wins 66 to 54 in
  // five hands. If the rules, the bots or the way a story plays change
  // on purpose, these numbers change with them.
  expect(scores).toEqual(MATCH);
  expect(maryamWon).toBe(true);
  await expect(
    result(maryam).getByText(`Match over · ${hands} hands`),
  ).toBeVisible();
  // Every hand is on the score sheet.
  await expect(
    maryam.locator(".score-box .score-sheet__hands tbody tr"),
  ).toHaveCount(hands);

  // The table has a stake, so the end says who owes whom, as the
  // server counted it: the two people settle with each other, and the
  // bots owe nothing and are owed nothing.
  await expect(result(maryam).locator(".slip li")).toHaveCount(1);
  await expect(
    result(maryam).getByText(
      maryamWon ? `${SOROUSH.name} owes you` : `You owe ${SOROUSH.name}`,
    ),
  ).toBeVisible();
  await expect(
    result(soroush).getByText(
      maryamWon ? `You owe ${MARYAM.name}` : `${MARYAM.name} owes you`,
    ),
  ).toBeVisible();

  // Another match: back to the table before a game. The bots are gone.
  await maryam.getByRole("button", { name: "Play another match" }).click();
  await expect(cloth(maryam).getByText("Before the game")).toBeVisible();
  await expect(
    cloth(maryam).getByText(SOROUSH.name, { exact: true }),
  ).toBeVisible();
  await expect(cloth(maryam).getByText("2 seats are free")).toBeVisible();
});
