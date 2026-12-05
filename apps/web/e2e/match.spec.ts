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

test("two people play a whole match against each other, and can start another", async ({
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

  // Another match: back to the table before a game. The bots are gone.
  await babak.getByRole("button", { name: "Play another match" }).click();
  await expect(cloth(babak).getByText("Before the game")).toBeVisible();
  await expect(
    cloth(babak).getByText(MINA.name, { exact: true }),
  ).toBeVisible();
  await expect(cloth(babak).getByText("2 seats are free")).toBeVisible();
});
