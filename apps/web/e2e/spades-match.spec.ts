import { expect, test } from "@playwright/test";
import { adminPage, newMember, type Person } from "./people.ts";
import { playSpadesUntil } from "./spades.ts";
import { cloth, result } from "./table.ts";

/*
 * A whole match of Spades on the real server: two people in two browsers
 * against each other, with a bot as the partner of each. They play with
 * the controls of the pages until one team wins.
 *
 * A match goes to 500 points, so it has many hands and takes long. It is
 * not part of `npm run e2e`. Run it with `npm run e2e:spades-match`.
 */
const DARIUSH: Person = {
  email: "spades-dariush@e2e.test",
  name: "Dariush",
  password: "dariush-password-1",
};
const GOLNAR: Person = {
  email: "spades-golnar@e2e.test",
  name: "Golnar",
  password: "golnar-password-1",
};

test("two people play a whole match of Spades against each other, and can start another", async ({
  browser,
}) => {
  test.setTimeout(60 * 60_000);
  const admin = await adminPage(browser);
  const dariush = await newMember(browser, admin, DARIUSH);
  const golnar = await newMember(browser, admin, GOLNAR);

  // Dariush opens a table with bots. Golnar takes the next seat: the two
  // are on different teams.
  await dariush.getByRole("button", { name: "New table" }).click();
  const form = dariush.getByRole("dialog", { name: "New table" });
  await form.getByRole("button", { name: "Spades" }).click();
  await form.getByLabel("Table name").fill("Whole Spades match");
  await form.getByRole("button", { name: "Bots may fill them" }).click();
  await form.getByRole("button", { name: "Open the table" }).click();
  await golnar
    .locator("article", { hasText: "Whole Spades match" })
    .getByRole("button", { name: "Sit down" })
    .click();
  await expect(cloth(dariush).getByText(GOLNAR.name)).toBeVisible();
  await dariush.getByRole("button", { name: "Start the game" }).click();

  // They play hand after hand until the end of the match shows. Both bid
  // the number their controls start at. When a team is far behind, its
  // cards come face down: Dariush looks at them, Golnar bids Blind Nil.
  const matchOver = (text: string) =>
    result(dariush).getByRole("heading", { name: text });
  let hands = 0;
  let inResult = false;
  const taken = await playSpadesUntil(
    [{ page: dariush }, { page: golnar, bidding: { blindNil: true } }],
    async () => {
      // Count the results of hands as they pass.
      const shown = await result(dariush)
        .getByText(/^Hand \d+$/)
        .isVisible();
      if (shown && !inResult) hands += 1;
      inResult = shown;
      return (
        (await matchOver("Your team won the match").isVisible()) ||
        (await matchOver("They won the match").isVisible())
      );
    },
  );

  // How often the table offered Blind Nil depends on the cards. The run
  // says it, so a person can see if this match had one.
  test.info().annotations.push({
    type: "steps",
    description: JSON.stringify(taken),
  });
  console.log(`Spades match: ${JSON.stringify(taken)}`);

  // Both see the end, each from their own side, with the same score.
  const dariushWon = await matchOver("Your team won the match").isVisible();
  await expect(
    result(golnar).getByRole("heading", {
      name: dariushWon ? "They won the match" : "Your team won the match",
    }),
  ).toBeVisible();
  const score = async (page: typeof dariush) =>
    await result(page).locator(".result__numbers b").allTextContents();
  const [we, they] = await score(dariush);
  expect(await score(golnar)).toEqual([they, we]);
  // The match ends when a team has 500 points or more, or 200 below zero.
  const points = [we!, they!].map((text) => Number(text.replace("−", "-")));
  expect(Math.max(...points) >= 500 || Math.min(...points) <= -200).toBe(true);
  expect(dariushWon).toBe(points[0]! > points[1]!);
  // The score sheet has a row for each hand of the match. The last hand
  // has no result of its own, so one hand more was played than shown.
  const label = await result(dariush)
    .getByText(/^Match over · \d+ hands$/)
    .textContent();
  const played = Number(/\d+/.exec(label!)![0]);
  expect(played).toBeGreaterThanOrEqual(2);
  expect(hands).toBeGreaterThanOrEqual(played - 1);
  await expect(
    dariush.locator(".score-box .score-sheet__hands tbody tr"),
  ).toHaveCount(played);

  // Another match: back to the table before a game. The bots are gone.
  await dariush.getByRole("button", { name: "Play another match" }).click();
  await expect(cloth(dariush).getByText("Before the game")).toBeVisible();
  await expect(cloth(dariush).getByText(GOLNAR.name)).toBeVisible();
  await expect(cloth(dariush).getByText("2 seats are free")).toBeVisible();
});
