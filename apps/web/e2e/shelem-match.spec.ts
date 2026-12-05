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
const KAMRAN: Person = {
  email: "shelem-kamran@e2e.test",
  name: "Kamran",
  password: "kamran-password-1",
};
const PARISA: Person = {
  email: "shelem-parisa@e2e.test",
  name: "Parisa",
  password: "parisa-password-1",
};

test("two people play a whole match of Shelem against each other, and can start another", async ({
  browser,
}) => {
  test.setTimeout(60 * 60_000);
  const admin = await adminPage(browser);
  const kamran = await newMember(browser, admin, KAMRAN);
  const parisa = await newMember(browser, admin, PARISA);

  // Kamran opens a table with bots. Parisa takes the next seat: the two
  // are on different teams.
  await kamran.getByRole("button", { name: "New table" }).click();
  const form = kamran.getByRole("dialog", { name: "New table" });
  await form.getByRole("button", { name: "Shelem" }).click();
  await form.getByLabel("Table name").fill("Whole Shelem match");
  await form.getByRole("button", { name: "Bots may fill them" }).click();
  await form.getByRole("button", { name: "Open the table" }).click();
  await parisa
    .locator("article", { hasText: "Whole Shelem match" })
    .getByRole("button", { name: "Sit down" })
    .click();
  await expect(
    cloth(kamran).getByText(PARISA.name, { exact: true }),
  ).toBeVisible();
  await kamran.getByRole("button", { name: "Start the game" }).click();

  // They play hand after hand until the end of the match shows. Kamran
  // bids in every hand, so a person is the declarer in most hands and
  // puts the 4 cards down. Parisa passes when she may. The test server
  // deals the same cards in every run: Kamran is the declarer in all 9
  // hands of this match, and fails 6 of them.
  const matchOver = (text: string) =>
    result(kamran).getByRole("heading", { name: text });
  let hands = 0;
  let inResult = false;
  await playShelemUntil(
    [
      { page: kamran, calling: "bid" },
      { page: parisa, calling: "pass" },
    ],
    async () => {
      // Count the results of hands as they pass.
      const shown = await result(kamran)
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

  // The team of Parisa wins, 720 to 780 below zero. Both see the end,
  // each from their own side, with the same score.
  await expect(matchOver("They won the match")).toBeVisible();
  await expect(
    result(parisa).getByRole("heading", { name: "Your team won the match" }),
  ).toBeVisible();
  const score = async (page: typeof kamran) =>
    await result(page).locator(".result__numbers b").allTextContents();
  const [we, they] = await score(kamran);
  expect([we, they]).toEqual(["−780", "720"]);
  expect(await score(parisa)).toEqual([they, we]);
  // A team wins above 1165 points, or with a lead of 1165.
  const points = [we!, they!].map((text) => Number(text.replace("−", "-")));
  expect(
    Math.max(...points) > 1165 || Math.abs(points[0]! - points[1]!) >= 1165,
  ).toBe(true);
  // The score sheet has a row for each hand of the match. The last hand
  // has no result of its own, so one hand more was played than shown.
  const label = await result(kamran)
    .getByText(/^Match over · \d+ hands$/)
    .textContent();
  const played = Number(/\d+/.exec(label!)![0]);
  expect(played).toBe(9);
  expect(hands).toBeGreaterThanOrEqual(played - 1);
  await expect(
    kamran.locator(".score-box .score-sheet__hands tbody tr"),
  ).toHaveCount(played);

  // Another match: back to the table before a game. The bots are gone.
  await kamran.getByRole("button", { name: "Play another match" }).click();
  await expect(cloth(kamran).getByText("Before the game")).toBeVisible();
  await expect(
    cloth(kamran).getByText(PARISA.name, { exact: true }),
  ).toBeVisible();
  await expect(cloth(kamran).getByText("2 seats are free")).toBeVisible();
});
