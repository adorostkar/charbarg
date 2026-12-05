import { expect, test, type Page } from "@playwright/test";
import {
  deck,
  openCharbargTable,
  sitDownAt,
  takeTurn,
} from "./charbargTable.ts";
import { adminPage, newMember, type Person } from "./people.ts";
import { cloth, handCards, result, turnLine } from "./table.ts";

/*
 * "Per shodam" on the real server: a player whose side has 62 points or
 * more for sure stops the hand with the card they play.
 *
 * A side needs close to 62 points for it, so both stories play four
 * whole hands first. They take some minutes and are not part of
 * `npm run e2e`. Run them with `npm run e2e:charbarg-match`.
 *
 * The server of the checks deals the same cards in every run (see
 * `start-server.ts`), the bots choose the same, and the people of a
 * story always play the same card of their hand. So each match goes the
 * same way every time, and the stories know the points. If the rules,
 * the bots or the way a story plays change on purpose, the numbers
 * change with them.
 */
const person = (name: string): Person => ({
  email: `cbps-${name.toLowerCase()}@e2e.test`,
  name,
  password: `${name.toLowerCase()}-password-1`,
});
const ELHAM = person("Elham");
const FARZAD = person("Farzad");
const AZADEH = person("Azadeh");

/** The layer with the count after "per shodam", by its heading. */
const stopLayer = (page: Page, heading: string) =>
  result(page).filter({ has: page.getByRole("heading", { name: heading }) });
/** The numbers of a row of that count, one for each side. */
const cells = (page: Page, row: RegExp) =>
  result(page).getByRole("row", { name: row }).getByRole("cell");
/** The match points on the score line, mine first. */
const matchPoints = async (page: Page) =>
  (await page.locator(".score-line .match-points b").allTextContents()).map(
    Number,
  );
/** The rows of the hands on the score sheet, newest first. */
const sheetRows = (page: Page) =>
  page.locator(".score-box .score-sheet__hands tbody tr");

test("a person says per shodam: the hand stops, the points are counted, and she wins the match", async ({
  browser,
}) => {
  test.setTimeout(15 * 60_000);
  const admin = await adminPage(browser);
  const elham = await newMember(browser, admin, ELHAM);
  const farzad = await newMember(browser, admin, FARZAD);
  await admin.context().close();

  // A table for two people, with no bots. Elham has the first seat.
  await openCharbargTable(elham, "Charbarg, per shodam", 2, false);
  await sitDownAt(farzad, "Charbarg, per shodam");
  await expect(
    cloth(elham).getByText(FARZAD.name, { exact: true }),
  ).toBeVisible();
  await elham.getByRole("button", { name: "Start the game" }).click();

  // Both always play the first card of their hand. Elham says "per
  // shodam" as soon as the page offers it for that card.
  const said = stopLayer(elham, "You said per shodam");
  /** The hint on her turn, each time it changed. */
  const hints: string[] = [];
  while (!(await said.isVisible())) {
    let acted = false;
    const line = await turnLine(elham).innerText();
    if (line.startsWith("Your turn") && hints.at(-1) !== line) {
      hints.push(line);
    }
    acted = (await takeTurn(elham, { sayPerShodam: true })) || acted;
    // Farzad is never offered it: his side is far from 62 points.
    await expect(
      farzad.getByRole("button", { name: "Say per shodam", exact: true }),
    ).toHaveCount(0);
    acted = (await takeTurn(farzad)) || acted;
    if (!acted) await elham.waitForTimeout(200);
  }

  // Four hands were played to the end: 53 to 27. In the fifth her side
  // had 62 points for sure, and the page told her so on her turn.
  expect(hints.some((line) => /You may say per shodam/.test(line))).toBe(true);

  // The count, for both: who said it, what each has for sure, and the
  // match points with that added.
  const heard = stopLayer(farzad, `${ELHAM.name} said per shodam`);
  await expect(heard).toBeVisible();
  for (const page of [elham, farzad]) {
    await expect(result(page).getByText("Hand 5")).toBeVisible();
    await expect(
      result(page).getByText(/Only the cards won so far count\.$/),
    ).toBeVisible();
  }
  await expect(cells(elham, /^Points/)).toHaveText(["+13", "+7"]);
  await expect(cells(farzad, /^Points/)).toHaveText(["+7", "+13"]);
  await expect(
    said.getByRole("img", { name: `Points: You 66, ${FARZAD.name} 34` }),
  ).toBeVisible();
  await expect(
    heard.getByRole("img", { name: `Points: You 34, ${ELHAM.name} 66` }),
  ).toBeVisible();
  await expect(said.getByText("You won the match")).toBeVisible();
  await expect(heard.getByText(`${ELHAM.name} won the match`)).toBeVisible();

  // The cards that were not played stay where they are: in the deck, in
  // the hands and on the table. They count for nobody.
  for (const page of [elham, farzad]) {
    await expect(deck(page)).toHaveAccessibleName("8 cards left in the deck");
    await expect(handCards(page)).toHaveCount(2);
  }

  // After the count, the end of the match.
  for (const [page, title] of [
    [elham, "You won the match"],
    [farzad, `${ELHAM.name} won the match`],
  ] as const) {
    await expect(
      result(page).getByRole("heading", { name: title }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(result(page).getByText("Match over · 5 hands")).toBeVisible();
    // The end says why the match is over in the middle of a hand.
    await expect(
      result(page).getByText(
        page === elham
          ? "You said per shodam: the last hand was stopped and counted."
          : `${ELHAM.name} said per shodam: the last hand was stopped and counted.`,
      ),
    ).toBeVisible();
    await expect(deck(page)).toHaveAccessibleName("8 cards left in the deck");
  }
  expect(await matchPoints(elham)).toEqual([66, 34]);
  expect(await matchPoints(farzad)).toEqual([34, 66]);
  // The table has a stake: the loser owes it to her.
  await expect(
    result(elham).getByText(`${FARZAD.name} owes you`),
  ).toBeVisible();
  await expect(result(farzad).getByText(`You owe ${ELHAM.name}`)).toBeVisible();

  // The score sheet marks the hand that was stopped, and says who
  // stopped it. The four hands before it are as they were.
  await expect(sheetRows(elham)).toHaveCount(5);
  await expect(sheetRows(elham)).toHaveText([
    // The other player holds a sur: 5 of his 7 points.
    /^5\s*per shodam\s*\+13\s*\+7\s*1 sur\s*66 – 34$/,
    /^4\s*\+13.*53 – 27$/,
    /^3\s*\+14.*40 – 20$/,
    /^2\s*\+14.*26 – 14$/,
    /^1\s*\+12.*12 – 8$/,
  ]);
  await expect(
    elham
      .locator(".score-box")
      .getByText(
        "You said per shodam in hand 5. The hand stopped there and was counted.",
      ),
  ).toBeVisible();
  await expect(
    farzad
      .locator(".score-box")
      .getByText(
        `${ELHAM.name} said per shodam in hand 5. The hand stopped there and was counted.`,
      ),
  ).toBeVisible();
});

test("a bot says per shodam and wins the match", async ({ browser }) => {
  test.setTimeout(15 * 60_000);
  const admin = await adminPage(browser);
  const azadeh = await newMember(browser, admin, AZADEH);
  await admin.context().close();

  // A table for two with a bot. Azadeh always plays the last card of her
  // hand, and never says "per shodam".
  await openCharbargTable(azadeh, "Charbarg, a bot stops", 2, true);
  await azadeh.getByRole("button", { name: "Start the game" }).click();
  await expect(
    cloth(azadeh).locator(".seat").getByText("Bot", { exact: true }),
  ).toBeVisible();

  const said = stopLayer(azadeh, "Bot said per shodam");
  while (!(await said.isVisible())) {
    if (!(await takeTurn(azadeh, { last: true }))) {
      await azadeh.waitForTimeout(200);
    }
  }

  // After four hands the bot has 60 points. Its second card of the fifth
  // hand takes an ace: 62 for sure, and it says it at once. Nothing on
  // the page looks broken: the count says who stopped the hand and why
  // the match is over.
  await expect(result(azadeh).getByText("Hand 5")).toBeVisible();
  await expect(cells(azadeh, /^Points/)).toHaveText(["+0", "+2"]);
  await expect(
    said.getByRole("img", { name: "Points: You 30, Bot 62" }),
  ).toBeVisible();
  await expect(said.getByText("Bot won the match")).toBeVisible();
  // Almost the whole deck is left.
  await expect(deck(azadeh)).toHaveAccessibleName("40 cards left in the deck");

  await expect(
    result(azadeh).getByRole("heading", { name: "Bot won the match" }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(result(azadeh).getByText("Match over · 5 hands")).toBeVisible();
  await expect(
    result(azadeh).getByText(
      "Bot said per shodam: the last hand was stopped and counted.",
    ),
  ).toBeVisible();
  expect(await matchPoints(azadeh)).toEqual([30, 62]);
  await expect(sheetRows(azadeh)).toHaveText([
    /^5\s*per shodam\s*\+0\s*\+2\s*30 – 62$/,
    /^4.*30 – 60$/,
    /^3.*27 – 43$/,
    /^2.*22 – 28$/,
    /^1.*11 – 9$/,
  ]);
  await expect(
    azadeh
      .locator(".score-box")
      .getByText(
        "Bot said per shodam in hand 5. The hand stopped there and was counted.",
      ),
  ).toBeVisible();
});
