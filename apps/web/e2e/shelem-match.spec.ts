import { expect, test } from "@playwright/test";
import { adminPage, newMember, type Person } from "./people.ts";
import { playShelemUntil } from "./shelem.ts";
import { cloth, result } from "./table.ts";

/*
 * A whole match of Shelem on the real server: two people in two browsers
 * against each other, with a bot as the partner of each. They play with
 * the controls of the pages until one team wins.
 *
 * A match goes to 1165 points, so it has many hands and takes long. It
 * is not part of `npm run e2e`. Run it with `npm run e2e:shelem-match`.
 */
const KAVEH: Person = {
  email: "shelem-kaveh@e2e.test",
  name: "Kaveh",
  password: "kaveh-password-1",
};
const PARI: Person = {
  email: "shelem-pari@e2e.test",
  name: "Pari",
  password: "pari-password-1",
};

test("two people play a whole match of Shelem against each other, and can start another", async ({
  browser,
}) => {
  test.setTimeout(60 * 60_000);
  const admin = await adminPage(browser);
  const kaveh = await newMember(browser, admin, KAVEH);
  const pari = await newMember(browser, admin, PARI);

  // Kaveh opens a table with bots. Pari takes the next seat: the two
  // are on different teams.
  await kaveh.getByRole("button", { name: "New table" }).click();
  const form = kaveh.getByRole("dialog", { name: "New table" });
  await form.getByRole("button", { name: "Shelem" }).click();
  await form.getByLabel("Table name").fill("Whole Shelem match");
  await form.getByRole("button", { name: "Bots may fill them" }).click();
  await form.getByRole("button", { name: "Open the table" }).click();
  await pari
    .locator("article", { hasText: "Whole Shelem match" })
    .getByRole("button", { name: "Sit down" })
    .click();
  await expect(
    cloth(kaveh).getByText(PARI.name, { exact: true }),
  ).toBeVisible();
  await kaveh.getByRole("button", { name: "Start the game" }).click();

  // They play hand after hand until the end of the match shows. Kaveh
  // bids in every hand, so a person is the declarer in most hands and
  // puts the 4 cards down. Pari passes when she may. The test server
  // deals the same cards in every run: Kaveh is the declarer in all 9
  // hands of this match, and fails 6 of them.
  const matchOver = (text: string) =>
    result(kaveh).getByRole("heading", { name: text });
  let hands = 0;
  let inResult = false;
  await playShelemUntil(
    [
      { page: kaveh, calling: "bid" },
      { page: pari, calling: "pass" },
    ],
    async () => {
      // Count the results of hands as they pass.
      const shown = await result(kaveh)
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

  // The team of Pari wins, 720 to 780 below zero. Both see the end,
  // each from their own side, with the same score.
  await expect(matchOver("They won the match")).toBeVisible();
  await expect(
    result(pari).getByRole("heading", { name: "Your team won the match" }),
  ).toBeVisible();
  const score = async (page: typeof kaveh) =>
    await result(page).locator(".result__numbers b").allTextContents();
  const [we, they] = await score(kaveh);
  expect([we, they]).toEqual(["−780", "720"]);
  expect(await score(pari)).toEqual([they, we]);
  // A team wins above 1165 points, or with a lead of 1165.
  const points = [we!, they!].map((text) => Number(text.replace("−", "-")));
  expect(
    Math.max(...points) > 1165 || Math.abs(points[0]! - points[1]!) >= 1165,
  ).toBe(true);
  // The score sheet has a row for each hand of the match. The last hand
  // has no result of its own, so one hand more was played than shown.
  const label = await result(kaveh)
    .getByText(/^Match over · \d+ hands$/)
    .textContent();
  const played = Number(/\d+/.exec(label!)![0]);
  expect(played).toBe(9);
  expect(hands).toBeGreaterThanOrEqual(played - 1);
  await expect(
    kaveh.locator(".score-box .score-sheet__hands tbody tr"),
  ).toHaveCount(played);

  // Another match: back to the table before a game. The bots are gone.
  await kaveh.getByRole("button", { name: "Play another match" }).click();
  await expect(cloth(kaveh).getByText("Before the game")).toBeVisible();
  await expect(
    cloth(kaveh).getByText(PARI.name, { exact: true }),
  ).toBeVisible();
  await expect(cloth(kaveh).getByText("2 seats are free")).toBeVisible();
});
