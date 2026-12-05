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
const NASRIN: Person = {
  email: "nasrin@e2e.test",
  name: "Nasrin",
  password: "nasrin-password-1",
};
const SAMAN: Person = {
  email: "saman@e2e.test",
  name: "Saman",
  password: "saman-password-1",
};
const TABLE = "Whole Charbarg match";
/**
 * The match points after each hand, Nasrin's team first. The server of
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
  const nasrin = await newMember(browser, admin, NASRIN);
  const saman = await newMember(browser, admin, SAMAN);

  // Nasrin opens a table of four with bots. Saman takes the next seat:
  // the two are on different teams.
  await openCharbargTable(nasrin, TABLE, 4, true);
  await sitDownAt(saman, TABLE);
  await expect(
    cloth(nasrin).getByText(SAMAN.name, { exact: true }),
  ).toBeVisible();
  await nasrin.getByRole("button", { name: "Start the game" }).click();
  for (const page of [nasrin, saman]) {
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
  await expect(cloth(nasrin).locator(".seat--e")).toContainText(SAMAN.name);

  // They play hand after hand until the end of the match shows.
  const matchOver = (page: Page) =>
    result(page).getByRole("heading", { name: /won the match$/ });
  let hands = 0;
  let inCount = false;
  /** The match points on the score line after each hand, mine first. */
  const scores: number[][] = [];
  await playUntil([nasrin, saman], async () => {
    // Count the hands as their counts pass.
    const shown = await count(nasrin).isVisible();
    if (shown && !inCount) {
      hands += 1;
      scores.push(
        (
          await nasrin.locator(".score-line .match-points b").allTextContents()
        ).map(Number),
      );
    }
    inCount = shown;
    return matchOver(nasrin).isVisible();
  });

  // Both see the end, each from their own side, with the same points.
  const nasrinWon = await result(nasrin)
    .getByRole("heading", { name: "Your team won the match" })
    .isVisible();
  await expect(
    result(saman).getByRole("heading", {
      name: nasrinWon ? "They won the match" : "Your team won the match",
    }),
  ).toBeVisible();
  const points = async (page: Page) =>
    (await result(page).locator(".result__numbers b").allTextContents()).map(
      Number,
    );
  const [we, they] = await points(nasrin);
  expect(await points(saman)).toEqual([they, we]);
  // The winner has 62 points or more, and more than the other team.
  expect(Math.max(we!, they!)).toBeGreaterThanOrEqual(62);
  expect(we! > they!).toBe(nasrinWon);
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
  // match goes the same way every time: Nasrin's team wins 66 to 54 in
  // five hands. If the rules, the bots or the way a story plays change
  // on purpose, these numbers change with them.
  expect(scores).toEqual(MATCH);
  expect(nasrinWon).toBe(true);
  await expect(
    result(nasrin).getByText(`Match over · ${hands} hands`),
  ).toBeVisible();
  // Every hand is on the score sheet.
  await expect(
    nasrin.locator(".score-box .score-sheet__hands tbody tr"),
  ).toHaveCount(hands);

  // The table has a stake, so the end says who owes whom, as the
  // server counted it: the two people settle with each other, and the
  // bots owe nothing and are owed nothing.
  await expect(result(nasrin).locator(".slip li")).toHaveCount(1);
  await expect(
    result(nasrin).getByText(
      nasrinWon ? `${SAMAN.name} owes you` : `You owe ${SAMAN.name}`,
    ),
  ).toBeVisible();
  await expect(
    result(saman).getByText(
      nasrinWon ? `You owe ${NASRIN.name}` : `${NASRIN.name} owes you`,
    ),
  ).toBeVisible();

  // Another match: back to the table before a game. The bots are gone.
  await nasrin.getByRole("button", { name: "Play another match" }).click();
  await expect(cloth(nasrin).getByText("Before the game")).toBeVisible();
  await expect(
    cloth(nasrin).getByText(SAMAN.name, { exact: true }),
  ).toBeVisible();
  await expect(cloth(nasrin).getByText("2 seats are free")).toBeVisible();
});
