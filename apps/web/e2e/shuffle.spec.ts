import { expect, test, type Page } from "@playwright/test";
import {
  adminPage,
  lobby,
  newMember,
  newPerson,
  type Person,
} from "./people.ts";
import { linkFromMail } from "./server.ts";
import { chooseTrump, cloth, handCards, playUntil, result } from "./table.ts";

/*
 * A Hokm table with less shuffle, on the real server: the host chooses
 * it in the form, the others read it in the terms of the table before
 * they sit down, and the game deals and plays with it.
 *
 * Then a Shelem table with rules of its own: the terms name them too.
 */
test.describe.configure({ mode: "serial" });

const MAHNAZ: Person = {
  email: "mahnaz@e2e.test",
  name: "Mahnaz",
  password: "mahnaz-password-1",
};
const JAVAD: Person = {
  email: "javad@e2e.test",
  name: "Javad",
  password: "javad-password-1",
};
const GUEST = "a-guest-of-mahnaz@e2e.test";
const TABLE = "Light Hokm";
/** The terms on the score sheet, before a hand and in play. */
const SHEET = "Match to 7 points · Stake €10 · Light shuffle";

let mahnaz: Page;
let javad: Page;
/** The level of shuffle in every `game` message the server sent to Javad. */
const levelsToJavad: unknown[] = [];

/**
 * The score sheet of the side column says the terms of the match. (The
 * panel behind the handle has the sheet too; it is closed.)
 */
const sheetTerms = (page: Page) =>
  page.locator(".score-sheet__sub:visible").filter({ hasText: SHEET });

test.beforeAll(async ({ browser }) => {
  const admin = await adminPage(browser);
  mahnaz = await newMember(browser, admin, MAHNAZ);
  javad = await newMember(browser, admin, JAVAD);
  javad.on("websocket", (socket) => {
    socket.on("framereceived", (frame) => {
      if (typeof frame.payload !== "string") return;
      const message = JSON.parse(frame.payload) as {
        type: string;
        view?: { shuffle?: unknown };
      };
      if (message.type === "game") levelsToJavad.push(message.view?.shuffle);
    });
  });
});

test("a table opened with a light shuffle says so to everyone who may sit down", async ({
  browser,
}) => {
  test.setTimeout(60_000);
  // Mahnaz opens a Hokm table. The form starts with the full shuffle;
  // she takes the light one.
  await mahnaz.getByRole("button", { name: "New table" }).click();
  const form = mahnaz.getByRole("dialog", { name: "New table" });
  const shuffle = form.getByRole("group", { name: "Shuffle" });
  await expect(
    shuffle.getByRole("button", { name: "Full shuffle" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    shuffle.getByText(
      "Less shuffle gives longer suits, so the Hakem’s side wins a hand more often. Every seat gets the same chance.",
    ),
  ).toBeVisible();
  await shuffle.getByRole("button", { name: "Light shuffle" }).click();
  await form.getByLabel("Table name").fill(TABLE);
  await form.getByRole("button", { name: "Open the table" }).click();

  // Her table before the game names the level, on the cloth and on the
  // score sheet.
  await expect(cloth(mahnaz).getByText("Before the game")).toBeVisible();
  await expect(cloth(mahnaz).getByText("Light shuffle")).toBeVisible();
  await expect(sheetTerms(mahnaz)).toBeVisible();

  // Javad reads it in the row of the lobby, before he sits down.
  const row = javad.locator("article", { hasText: TABLE });
  await expect(row.getByText("Light shuffle")).toBeVisible();
  // A table with the full shuffle says nothing about it: this is the
  // only row of his lobby with the word.
  await expect(javad.getByText(/shuffle/i)).toHaveCount(1);

  // A guest reads it on the page of the guest link, before joining.
  await mahnaz.getByRole("button", { name: "Invite someone" }).first().click();
  const invite = mahnaz.getByRole("dialog", { name: "Invite a friend" });
  await invite.getByRole("button", { name: "By email" }).click();
  await invite.getByLabel("Email address").fill(GUEST);
  await invite.getByRole("button", { name: "Send invite" }).click();
  await expect(invite.getByText(`Invite sent to ${GUEST}`)).toBeVisible();
  await invite.getByRole("button", { name: "Close" }).click();
  const guest = await newPerson(browser);
  await guest.goto(await linkFromMail(GUEST));
  await expect(
    guest.getByText(`${MAHNAZ.name} invited you to a game of Hokm`),
  ).toBeVisible();
  await expect(
    guest.getByText("Match to 7 points · Stake €10 a player · Light shuffle"),
  ).toBeVisible();
  await guest.context().close();

  // Javad sits down, and reads it at the table too.
  await row.getByRole("button", { name: "Sit down" }).click();
  await expect(cloth(javad).getByText("Light shuffle")).toBeVisible();
  await expect(sheetTerms(javad)).toBeVisible();
});

test("the game starts and a hand is played with the light shuffle", async () => {
  test.setTimeout(180_000);
  const players = [mahnaz, javad];
  // Bots take the two empty seats, and the first Hakem is found.
  await mahnaz.getByRole("button", { name: "Start the game" }).click();
  for (const page of players) {
    await expect(cloth(page).locator(".hakem-tag")).toBeVisible({
      timeout: 40_000,
    });
  }
  // The Hakem chooses the trump, and everyone holds a whole hand.
  await playUntil(
    players,
    () =>
      cloth(mahnaz)
        .getByRole("img", { name: /^Trump:/ })
        .isVisible(),
    chooseTrump,
  );
  for (const page of players) await expect(handCards(page)).toHaveCount(13);
  // The level stays on the score sheet while the hand is played.
  for (const page of players) await expect(sheetTerms(page)).toBeVisible();

  // The hand is played to its end.
  await playUntil(players, () => result(mahnaz).isVisible());
  await expect(result(mahnaz).getByText("Hand 1")).toBeVisible();
  await expect(result(javad).getByText("Hand 1")).toBeVisible();
  await expect(sheetTerms(mahnaz)).toBeVisible();

  // The game itself got the level from the table: every view of the
  // match says so. (A hand does not show how it was shuffled.)
  expect(levelsToJavad.length).toBeGreaterThan(10);
  expect(new Set(levelsToJavad)).toEqual(new Set(["light"]));

  // Both leave, so the table closes.
  for (const page of players) {
    await page.getByRole("button", { name: "Leave the table" }).first().click();
    await page
      .getByRole("dialog", { name: "Leave the table?" })
      .getByRole("button", { name: "Leave the table" })
      .click();
    await expect(lobby(page)).toBeVisible();
  }
});

test("a Shelem table with rules of its own names them, and its shuffle, to a person before they sit down", async () => {
  test.setTimeout(60_000);
  const TERMS = [
    "Made bid: only the bid",
    "Failed bid: double at most",
    "Barely shuffled",
  ];
  // Mahnaz opens a Shelem table: a made bid scores only the bid, a
  // failed bid costs double at most, and the cards are barely shuffled.
  await mahnaz.getByRole("button", { name: "New table" }).click();
  const form = mahnaz.getByRole("dialog", { name: "New table" });
  await form
    .getByRole("group", { name: "Game" })
    .getByRole("button", { name: "Shelem", exact: true })
    .click();
  await form.getByRole("button", { name: "Only the bid" }).click();
  await form.getByRole("button", { name: "Double at most" }).click();
  // Shelem has the third level of shuffle. Hokm has not.
  await form.getByRole("button", { name: "Barely shuffled" }).click();
  await form.getByLabel("Table name").fill("Strict Shelem");
  await form.getByRole("button", { name: "Open the table" }).click();
  await expect(cloth(mahnaz).getByText("Before the game")).toBeVisible();
  await expect(cloth(mahnaz).getByText(TERMS.join(" · "))).toBeVisible();

  // Javad reads the three terms in the row of the lobby, after the stake.
  const row = javad.locator("article", { hasText: "Strict Shelem" });
  await expect(row.locator(".terms__in > span")).toContainText([
    "Stake €10",
    ...TERMS,
  ]);
  // He sits down: the table and its score sheet say the same.
  await row.getByRole("button", { name: "Sit down" }).click();
  await expect(cloth(javad).getByText(TERMS.join(" · "))).toBeVisible();
  await expect(
    javad.locator(".score-sheet__sub:visible").filter({
      hasText: `Match to 1165 points · Stake €10 · ${TERMS.join(" · ")}`,
    }),
  ).toBeVisible();

  // Both leave, so the table closes.
  for (const page of [javad, mahnaz]) {
    await page.getByRole("button", { name: "Leave the table" }).first().click();
    await page
      .getByRole("dialog", { name: "Leave the table?" })
      .getByRole("button", { name: "Leave the table" })
      .click();
    await expect(lobby(page)).toBeVisible();
  }
});
