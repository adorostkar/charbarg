import { expect, test, type Page } from "@playwright/test";
import { adminPage, lobby, newMember, type Person } from "./people.ts";
import {
  chooseTrump,
  cloth,
  handCards,
  playUntil,
  result,
  takeTurn,
  turnLine,
} from "./table.ts";

/*
 * Live play on the real server: two people in two browsers, two bots,
 * and a third person who watches. Everything goes through the controls
 * of the pages, at the pace of a person.
 */
test.describe.configure({ mode: "serial" });

const OMID: Person = {
  email: "omid@e2e.test",
  name: "Omid",
  password: "omid-password-1",
};
const LEILA: Person = {
  email: "leila@e2e.test",
  name: "Leila",
  password: "leila-password-1",
};
const TABLE = "Play table";

let admin: Page;
let omid: Page;
let leila: Page;

test.beforeAll(async ({ browser }) => {
  admin = await adminPage(browser);
  omid = await newMember(browser, admin, OMID);
  leila = await newMember(browser, admin, LEILA);
});

test("a table of each game opens from the form, as the server asks for it", async () => {
  test.setTimeout(60_000);
  // Leila opens one table of each game the site hosts, with the choices
  // the form starts with, and leaves it again.
  await leila.getByRole("button", { name: "New table" }).click();
  const tiles = leila
    .getByRole("dialog", { name: "New table" })
    .getByRole("group", { name: "Game" })
    .getByRole("button");
  const games = await tiles.allTextContents();
  expect(games.length).toBeGreaterThanOrEqual(5);
  await leila.keyboard.press("Escape");

  for (const game of games) {
    await leila.getByRole("button", { name: "New table" }).click();
    const form = leila.getByRole("dialog", { name: "New table" });
    await form
      .getByRole("group", { name: "Game" })
      .getByRole("button", { name: game, exact: true })
      .click();
    await form.getByLabel("Table name").fill(`A table of ${game}`);
    await form.getByRole("button", { name: "Open the table" }).click();
    await expect(leila, game).toHaveURL(/\/tables\/[^/]+$/);
    await expect(
      leila.getByRole("heading", { name: `A table of ${game}` }),
    ).toBeVisible();

    // Leave it. A table with its own screen asks first.
    await leila
      .getByRole("button", { name: "Leave the table" })
      .first()
      .click();
    const question = leila.getByRole("dialog", { name: "Leave the table?" });
    if (await question.isVisible()) {
      await question.getByRole("button", { name: "Leave the table" }).click();
    }
    await expect(lobby(leila), game).toBeVisible();
  }
});

test("two people sit at a table, bots take the other seats, and the game starts", async () => {
  test.setTimeout(90_000);
  // Omid opens a table where bots may sit.
  await omid.getByRole("button", { name: "New table" }).click();
  const form = omid.getByRole("dialog", { name: "New table" });
  await form.getByLabel("Table name").fill(TABLE);
  await form.getByRole("button", { name: "Bots may fill them" }).click();
  await form.getByRole("button", { name: "Open the table" }).click();
  await expect(cloth(omid).getByText("Before the game")).toBeVisible();
  await expect(cloth(omid).getByText("3 seats are free")).toBeVisible();

  // Leila sits down from the lobby. Both see each other at once.
  const row = leila.locator("article", { hasText: TABLE });
  await row.getByRole("button", { name: "Sit down" }).click();
  await expect(
    cloth(leila).getByText(OMID.name, { exact: true }),
  ).toBeVisible();
  await expect(
    cloth(omid).getByText(LEILA.name, { exact: true }),
  ).toBeVisible();
  // Only the host has the start button. Leila reads who starts.
  await expect(
    leila.getByRole("button", { name: "Start the game" }),
  ).toHaveCount(0);
  await expect(
    cloth(leila).getByText(
      `${OMID.name} is the host and starts the game. Bots can take the empty seats.`,
    ),
  ).toBeVisible();

  // The admin comes to watch, by the address of the table. (The lobby
  // offers a seat at a table that waits, not a place to watch.)
  await admin.goto(omid.url());
  await expect(
    cloth(admin).getByText(OMID.name, { exact: true }),
  ).toBeVisible();
  await expect(omid.getByText("1 watching")).toBeVisible();

  // Omid starts. Bots take the two empty seats, and the first Hakem is found.
  await omid.getByRole("button", { name: "Start the game" }).click();
  for (const page of [omid, leila, admin]) {
    await expect(cloth(page).getByText("Bot 1", { exact: true })).toBeVisible();
    await expect(cloth(page).getByText("Bot 2", { exact: true })).toBeVisible();
  }
  await expect(cloth(leila).getByText("Finding the first Hakem")).toBeVisible();
  // The search ends with the Hakem named, on every page. It turns up to
  // 49 cards, one at a time.
  for (const page of [omid, leila, admin]) {
    await expect(cloth(page).locator(".hakem-tag")).toBeVisible({
      timeout: 40_000,
    });
  }
});

test("they play a hand, with chat, a reaction, a new connection, and a watcher who never gets a hand", async () => {
  test.setTimeout(150_000);
  const players = [omid, leila];

  // The Hakem names the trump: a person with the controls, a bot by
  // itself. Everyone at the table, and the person who watches, sees the
  // suit large in the middle of the cloth, with who chose it.
  const scene = (page: Page) => cloth(page).locator(".trump-scene");
  await playUntil(players, () => scene(omid).isVisible(), chooseTrump);
  for (const page of [omid, leila, admin]) {
    await expect(scene(page)).toContainText(/ is trump.+ chose it$/);
  }
  console.log(`TRUMP SCENE: ${await scene(leila).textContent()}`);
  // During the scene a player holds the first five cards, and nobody
  // can play one. The other eight are dealt after it.
  await expect(handCards(leila)).toHaveCount(5);
  await expect(leila.locator('.hand [aria-disabled="false"]')).toHaveCount(0);
  // Then the suit goes to its corner, and the scene is over.
  for (const page of [omid, leila, admin]) {
    await expect(scene(page)).toBeHidden();
    await expect(
      cloth(page).getByRole("img", { name: /^Trump:/ }),
    ).toBeVisible();
  }

  // Up to the first trick: the Hakem chooses the trump. Nobody plays a
  // card yet, so each player ends the deal with a whole hand.
  await playUntil(
    players,
    () =>
      cloth(omid)
        .getByRole("img", { name: /^Trump:/ })
        .isVisible(),
    chooseTrump,
  );
  for (const page of players) await expect(handCards(page)).toHaveCount(13);
  // The watcher sees the trump too, and holds no cards.
  await expect(
    cloth(admin).getByRole("img", { name: /^Trump:/ }),
  ).toBeVisible();
  await expect(handCards(admin)).toHaveCount(0);
  await expect(cloth(admin).getByText("You are watching")).toBeVisible();
  // On a site with voice the line also says that the watcher hears the
  // table, and that only players can talk.
  await expect(
    cloth(admin).getByText(
      /^All seats are taken\. (You hear the table\. )?Only players can (talk, )?react and write\.$/,
    ),
  ).toBeVisible();

  // Chat: a player writes, everyone reads. The watcher cannot write.
  await omid.getByPlaceholder("Write a message").fill("Good luck, Leila");
  await omid.getByRole("button", { name: "Send" }).click();
  for (const page of [omid, leila, admin]) {
    await expect(page.getByText("Good luck, Leila")).toBeVisible();
  }
  await expect(admin.getByPlaceholder("Write a message")).toHaveCount(0);
  await expect(admin.getByText("Only players can write here.")).toBeVisible();

  // A reaction lands as a stamp on the other pages.
  await leila.getByRole("button", { name: "Wow" }).click();
  await expect(omid.locator(".stamp")).toHaveText(`${LEILA.name}Wow`);

  // They play until two tricks are over.
  // The score line counts them: a filled diamond for each trick.
  const tricks = (page: Page) =>
    page.locator(".score-line .trick-pip.is-on").count();
  await playUntil(players, async () => (await tricks(omid)) >= 2);
  // Each side has seven diamonds, and a screen reader hears the count.
  await expect(omid.locator(".score-line .trick-pip")).toHaveCount(14);
  const said = await omid
    .locator(".score-line__team")
    .evaluateAll((sides) => sides.map((side) => side.ariaLabel ?? ""));
  console.log(`TRICKS: ${said.join(" | ")}`);
  expect(said[0]).toMatch(/^We: [0-6] of 7 tricks$/);
  expect(said[1]).toMatch(/^They: [0-6] of 7 tricks$/);
  const count = (label: string) => Number(/: (\d)/.exec(label)![1]);
  expect(count(said[0]!) + count(said[1]!)).toBe(await tricks(omid));

  // Leila loses her page in the middle of the hand. Omid sees that she is
  // away. She comes back to the same hand and plays on.
  const cardsBefore = await handCards(leila).count();
  const address = leila.url();
  await leila.goto("about:blank");
  await expect(cloth(omid).getByText("Reconnecting")).toBeVisible();
  // The slip counts down the seconds her seat is kept, from the server.
  await expect(
    cloth(omid).getByText(/The seat is kept for 1[01]\d more seconds\./),
  ).toBeVisible();
  await leila.goto(address);
  await expect(cloth(omid).getByText("Reconnecting")).toHaveCount(0);
  expect(await handCards(leila).count()).toBeLessThanOrEqual(cardsBefore);
  await expect(handCards(leila).first()).toBeVisible();
  await expect(leila.getByText("Good luck, Leila")).toBeVisible();

  // The hand is played to its end: both see the result, from their side.
  await playUntil(players, () => result(omid).isVisible());
  await expect(result(omid).getByText("Hand 1")).toBeVisible();
  await expect(result(leila).getByText("Hand 1")).toBeVisible();
  const omidWon = await result(omid)
    .getByRole("heading", { name: "Your team wins the hand" })
    .isVisible();
  await expect(
    result(leila).getByRole("heading", {
      name: omidWon ? "They win the hand" : "Your team wins the hand",
    }),
  ).toBeVisible();
  await expect(result(omid).getByText(/Next hand in \d second/)).toBeVisible();

  // Then the next hand starts: new cards, and the Hakem chooses the trump.
  // A bot that is the Hakem chooses at once, so the trump may be there.
  // The bots play on meanwhile, and each of their steps holds the result
  // a little longer: the first cards of the new hand, the scene of the
  // trump, the last cards.
  await expect(result(omid)).toBeHidden({ timeout: 15_000 });
  await playUntil(players, () =>
    cloth(leila)
      .getByRole("img", { name: /^Trump:/ })
      .isVisible(),
  );
  // The last eight cards are dealt after the scene of the trump.
  for (const page of players) {
    await expect.poll(() => handCards(page).count()).toBeGreaterThanOrEqual(12);
  }
  await expect(turnLine(omid)).not.toBeEmpty();
  // The watcher still holds no cards, and the table asks nothing of them.
  await expect(handCards(admin)).toHaveCount(0);
  expect(await takeTurn(admin)).toBe(false);
});

test("a player who leaves a match with bots gives the seat to a bot, and takes it back", async () => {
  await leila.getByRole("button", { name: "Leave the table" }).click();
  const question = leila.getByRole("dialog", { name: "Leave the table?" });
  await expect(question.getByText("A bot takes your seat")).toBeVisible();
  await question.getByRole("button", { name: "Leave the table" }).click();
  await expect(lobby(leila)).toBeVisible();
  // Omid sees a bot in her seat, playing for her, and a slip that says so.
  await expect(
    cloth(omid).getByText(`for ${LEILA.name}`, { exact: true }),
  ).toBeVisible();
  await expect(
    cloth(omid).getByText(`${LEILA.name} left the table`),
  ).toBeVisible();

  // The table is still her table in the lobby: a bot plays in her seat.
  // She takes the seat back, and plays on with her own cards.
  await expect(
    leila.getByText(
      "A bot plays in your seat. The result still counts for you.",
    ),
  ).toBeVisible();
  await leila.getByRole("button", { name: "Take my seat back" }).click();
  await expect(leila.getByText("You have your seat back.")).toBeVisible();
  await expect(handCards(leila).first()).toBeVisible();
  await expect(
    cloth(omid).getByText(`for ${LEILA.name}`, { exact: true }),
  ).toHaveCount(0);
});

test("four tabs of one table: the oldest says it is open elsewhere, stays quiet, and takes it back with one button", async () => {
  // The server keeps three sockets of one person at one table. Omid
  // opens the table of the story before in three more tabs.
  const address = omid.url();
  const elsewhere = (page: Page) =>
    page.getByRole("heading", { name: "This table is open in another tab" });
  const atTable = (page: Page) =>
    expect(cloth(page).getByText("Partner", { exact: true })).toBeVisible();
  const tabs = [omid];
  for (let more = 0; more < 2; more += 1) {
    const tab = await omid.context().newPage();
    await tab.goto(address);
    await atTable(tab);
    tabs.push(tab);
  }
  // Three tabs are fine: nobody is closed.
  for (const tab of tabs) await expect(elsewhere(tab)).toHaveCount(0);

  // The fourth tab closes the oldest one, and only that one.
  const fourth = await omid.context().newPage();
  await fourth.goto(address);
  await atTable(fourth);
  tabs.push(fourth);
  await expect(elsewhere(omid)).toBeVisible();
  await expect(
    omid.getByText(/Only 3 can be open at the same time/),
  ).toBeVisible();

  // It stays quiet. If it connected again by itself, it would close
  // the next tab, that one the next, and so on in turns.
  // Only the sockets of the table count: on a site with voice a tab
  // also has a socket to the voice service.
  let sockets = 0;
  for (const tab of tabs) {
    tab.on("websocket", (socket) => {
      if (socket.url().includes("/api/tables/")) sockets += 1;
    });
  }
  await omid.waitForTimeout(3000);
  // Playwright tells about a socket a moment after the page made it.
  // After three seconds, a socket of a page that tried again is known.
  expect(sockets).toBe(0);
  for (const tab of tabs.slice(1)) {
    await expect(elsewhere(tab)).toHaveCount(0);
    await expect(tab.getByText("Connection lost")).toHaveCount(0);
  }

  // The button takes the table back here. Now the second tab is the
  // oldest of the others, and it stops.
  await omid.getByRole("button", { name: "Use this page" }).click();
  await expect(elsewhere(omid)).toHaveCount(0);
  await atTable(omid);
  await expect(elsewhere(tabs[1]!)).toBeVisible();
  await expect(elsewhere(tabs[2]!)).toHaveCount(0);
  await expect(elsewhere(tabs[3]!)).toHaveCount(0);
  // One socket more: the one of the button, and no other.
  await expect.poll(() => sockets).toBe(1);
  await omid.waitForTimeout(1000);
  expect(sockets).toBe(1);

  for (const tab of tabs.slice(1)) await tab.close();
});

test("the last person who leaves a match that counts for another: the bots finish it, and it counts for both", async () => {
  test.setTimeout(120_000);
  // Nobody watches, so the bots play with no waits once the people are gone.
  await admin.goto("/");
  // Leila leaves first: a bot plays for her, and the match still counts
  // for her.
  await leila.getByRole("button", { name: "Leave the table" }).click();
  await leila
    .getByRole("dialog", { name: "Leave the table?" })
    .getByRole("button", { name: "Leave the table" })
    .click();
  await expect(lobby(leila)).toBeVisible();
  await expect(
    cloth(omid).getByText(`for ${LEILA.name}`, { exact: true }),
  ).toBeVisible();

  // Omid is the last person now. The question does not say that a bot
  // just sits in, or that the table closes with nothing lost.
  await omid.getByRole("button", { name: "Leave the table" }).click();
  const question = omid.getByRole("dialog", { name: "Leave the table?" });
  await expect(question.getByText("Bots finish the match")).toBeVisible();
  await expect(
    question.getByText(/The result still counts for you/),
  ).toBeVisible();
  await question.getByRole("button", { name: "Leave the table" }).click();
  await expect(lobby(omid)).toBeVisible();

  // The bots play the match to its end, and the table closes. It is
  // gone from the lobby of both, with the block "A bot plays for you".
  for (const page of [omid, leila]) {
    await expect(page.getByRole("heading", { name: TABLE })).toHaveCount(0, {
      timeout: 60_000,
    });
    await expect(
      page.getByText(
        "A bot plays in your seat. The result still counts for you.",
      ),
    ).toHaveCount(0);
  }

  // The match is in the games of both: it counted. They sat on
  // different teams, so one won and the other lost.
  const outcome = async (page: Page) => {
    await page.goto("/stats");
    const game = page.locator(".recent li", { hasText: TABLE });
    await expect(game).toBeVisible();
    return /Won/.test((await game.textContent()) ?? "") ? "won" : "lost";
  };
  expect([await outcome(omid), await outcome(leila)].sort()).toEqual([
    "lost",
    "won",
  ]);
});
