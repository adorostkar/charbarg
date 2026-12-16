import { expect, test, type Page } from "@playwright/test";
import {
  cardCode,
  count,
  deck,
  handNames,
  leaveTable,
  openCharbargTable,
  playBySecondTap,
  playUntil,
  sitDownAt,
  tableCards,
  takeTurn,
} from "./charbargTable.ts";
import { adminPage, lobby, newMember, type Person } from "./people.ts";
import { cloth, handCards, turnLine, waitForATurn } from "./table.ts";

/*
 * Charbarg on the real server: two people in two browsers play against
 * each other, and a third person watches. Everything goes through the
 * controls of the pages, at the pace of a person.
 */
test.describe.configure({ mode: "serial" });

const GOLNAR: Person = {
  email: "golnar@e2e.test",
  name: "Golnar",
  password: "golnar-password-1",
};
const KAVEH: Person = {
  email: "kaveh@e2e.test",
  name: "Kaveh",
  password: "kaveh-password-1",
};
const TABLE = "Charbarg for two";

let admin: Page;
let golnar: Page;
let kaveh: Page;
/** Every message the server sent to the page of the person who watches. */
const sentToWatcher: string[] = [];

/** The points in the middle of the score line: mine first. */
const points = async (page: Page) =>
  (await page.locator(".score-line .match-points b").allTextContents()).map(
    Number,
  );

/**
 * The person who watches never gets a card that a player still holds:
 * not on the page, and not in any message of the server.
 */
async function expectHandsHidden(watcher: Page, players: readonly Page[]) {
  for (const player of players) {
    for (const name of await handNames(player)) {
      await expect(watcher.locator(`[aria-label="${name}"]`)).toHaveCount(0);
      const code = `"${cardCode(name)}"`;
      expect(sentToWatcher.filter((text) => text.includes(code))).toEqual([]);
    }
  }
}

test.beforeAll(async ({ browser }) => {
  admin = await adminPage(browser);
  admin.on("websocket", (socket) => {
    socket.on("framereceived", (frame) => {
      if (typeof frame.payload === "string") sentToWatcher.push(frame.payload);
    });
  });
  golnar = await newMember(browser, admin, GOLNAR);
  kaveh = await newMember(browser, admin, KAVEH);
});

test("two people sit at a table for two, and the match starts", async () => {
  test.setTimeout(60_000);
  await openCharbargTable(golnar, TABLE, 2, true);
  await expect(cloth(golnar).getByText("1 seat is free")).toBeVisible();
  await expect(
    cloth(golnar).getByText("Charbarg needs 2 players."),
  ).toBeVisible();
  await expect(cloth(golnar).getByText(/^Match to 62 points/)).toBeVisible();

  // Kaveh sits down from the lobby. Both see each other at once.
  await sitDownAt(kaveh, TABLE);
  await expect(
    cloth(kaveh).getByText(GOLNAR.name, { exact: true }),
  ).toBeVisible();
  await expect(
    cloth(golnar).getByText(KAVEH.name, { exact: true }),
  ).toBeVisible();
  await expect(cloth(golnar).getByText("Everyone is here")).toBeVisible();

  // The admin comes to watch, by the address of the table.
  await admin.goto(golnar.url());
  await expect(
    cloth(admin).getByText(GOLNAR.name, { exact: true }),
  ).toBeVisible();
  await expect(golnar.getByText("1 watching")).toBeVisible();

  // Golnar starts. Each player gets four cards, four lie on the table,
  // and 40 are left in the deck.
  await golnar.getByRole("button", { name: "Start the game" }).click();
  for (const page of [golnar, kaveh]) {
    await expect(handCards(page)).toHaveCount(4);
    await expect(tableCards(page)).toHaveCount(4);
    await expect(deck(page)).toHaveAccessibleName("40 cards left in the deck");
    // Nobody is a partner at a table for two, and one of the two deals.
    await expect(cloth(page).getByText("Partner")).toHaveCount(0);
    await expect(cloth(page).getByText("Dealer")).toHaveCount(1);
  }
  // Both see the same cards on the table, and not the same hand.
  expect(await tableCards(kaveh).allTextContents()).toEqual(
    await tableCards(golnar).allTextContents(),
  );
  expect(await handNames(kaveh)).not.toEqual(await handNames(golnar));
  // Exactly one of them must play, when the cards are dealt.
  await waitForATurn([golnar, kaveh]);
  const turns = await Promise.all(
    [golnar, kaveh].map((page) => turnLine(page).innerText()),
  );
  expect(turns.filter((text) => text.startsWith("Your turn"))).toHaveLength(1);

  // The person who watches sees the table and holds no cards.
  await expect(tableCards(admin)).toHaveCount(4);
  await expect(handCards(admin)).toHaveCount(0);
  await expectHandsHidden(admin, [golnar, kaveh]);
});

test("they play a whole hand, with chat, a reaction, a page that comes back, and a watcher who never sees a hand", async () => {
  test.setTimeout(6 * 60_000);
  const players = [golnar, kaveh];

  // A card is chosen first. The page says what it does, and one tap
  // plays nothing. A tap beside the cards puts the card back.
  const first = (await turnLine(golnar).innerText()).startsWith("Your turn")
    ? golnar
    : kaveh;
  const card = first.locator(".hand button").first();
  await card.click();
  await expect(card).toHaveAttribute("aria-pressed", "true");
  await expect(turnLine(first)).toContainText(/captures|can capture/);
  await expect(handCards(first)).toHaveCount(4);
  await turnLine(first).click();
  await expect(card).toHaveAttribute("aria-pressed", "false");
  // A second tap on a chosen card plays it, when the card leaves
  // nothing to choose: it takes cards in one way, or none.
  const tapped = await playBySecondTap(first);
  console.log(`SECOND TAP: ${tapped}`);
  expect(tapped).not.toBeNull();
  await expect(handCards(first)).toHaveCount(3);

  // The first round: both play their four cards. Then four new cards
  // come from the deck.
  await playUntil(
    players,
    async () =>
      (await deck(golnar).getAttribute("aria-label")) ===
      "32 cards left in the deck",
  );
  // The one who plays first may have played a card of the new round.
  for (const page of players) {
    expect(await handCards(page).count()).toBeGreaterThanOrEqual(3);
  }
  await expectHandsHidden(admin, players);

  // Chat: a player writes, everyone reads. The watcher cannot write.
  await golnar.getByPlaceholder("Write a message").fill("Keep your clubs");
  await golnar.getByRole("button", { name: "Send" }).click();
  for (const page of [golnar, kaveh, admin]) {
    await expect(page.getByText("Keep your clubs")).toBeVisible();
  }
  await expect(admin.getByPlaceholder("Write a message")).toHaveCount(0);
  // A reaction lands as a stamp on the other pages.
  await kaveh.getByRole("button", { name: "Wow" }).click();
  await expect(golnar.locator(".stamp")).toHaveText(`${KAVEH.name}Wow`);

  // Kaveh loses his page in the middle of the hand. Golnar sees that he
  // is away. He comes back to the same hand, with the same cards.
  await playUntil(players, async () => (await handCards(kaveh).count()) === 2);
  const held = await handNames(kaveh);
  const address = kaveh.url();
  await kaveh.goto("about:blank");
  await expect(cloth(golnar).getByText("Reconnecting")).toBeVisible();
  await kaveh.goto(address);
  await expect(cloth(golnar).getByText("Reconnecting")).toHaveCount(0);
  await expect(handCards(kaveh).first()).toBeVisible();
  // Golnar may have played in the meantime. Kaveh could not.
  expect(await handNames(kaveh)).toEqual(held);
  await expect(deck(kaveh)).toHaveAccessibleName("32 cards left in the deck");
  await expect(kaveh.getByText("Keep your clubs")).toBeVisible();
  await expectHandsHidden(admin, players);

  // The watcher did get the steps of the game, without those cards.
  expect(sentToWatcher.some((text) => text.includes('"cardPlayed"'))).toBe(
    true,
  );

  // They play the hand to its end: the count shows on every page.
  await playUntil(players, () => count(golnar).isVisible());
  for (const page of [golnar, kaveh, admin]) {
    await expect(count(page).getByText("Hand 1")).toBeVisible();
  }
  await expect(count(golnar).getByText(/Next hand in \d second/)).toBeVisible();
  // Each player reads the count from their own side.
  const heads = (page: Page) =>
    count(page).getByRole("columnheader").allTextContents();
  expect(await heads(golnar)).toEqual(["You", KAVEH.name]);
  expect(await heads(kaveh)).toEqual(["You", GOLNAR.name]);
  expect(await heads(admin)).toEqual([GOLNAR.name, KAVEH.name]);
  const totals = async (page: Page) =>
    (await count(page).locator(".cb-count__total td").allTextContents()).map(
      Number,
    );
  const [mine, theirs] = await totals(golnar);
  expect(await totals(kaveh)).toEqual([theirs, mine]);
  expect(await totals(admin)).toEqual([mine, theirs]);
  // A hand has 20 points, and 5 more for each sur.
  expect((mine! + theirs! - 20) % 5).toBe(0);
  expect(mine! + theirs!).toBeGreaterThanOrEqual(20);

  // Then the next hand is dealt, and the points of the first hand are
  // the match points.
  await expect(count(golnar)).toBeHidden({ timeout: 10_000 });
  for (const page of players) {
    await expect(deck(page)).toHaveAccessibleName("40 cards left in the deck");
    await expect(handCards(page)).toHaveCount(4);
  }
  expect(await points(golnar)).toEqual([mine, theirs]);
  expect(await points(kaveh)).toEqual([theirs, mine]);
  // The hand is on the score sheet.
  await expect(
    golnar.locator(".score-box").getByRole("row", { name: /^1 / }),
  ).toBeVisible();
  // The watcher still holds no cards, and the table asks nothing of them.
  await expect(handCards(admin)).toHaveCount(0);
  expect(await takeTurn(admin)).toBe(false);
});

test("leaving a match for two says what it means for a player alone, and the seat can be taken back", async () => {
  await kaveh.getByRole("button", { name: "Leave the table" }).click();
  const question = kaveh.getByRole("dialog", { name: "Leave the table?" });
  await expect(question.getByText("A bot takes your seat")).toBeVisible();
  await expect(
    question.getByText(/if you win, each other player owes you/),
  ).toBeVisible();
  await question.getByRole("button", { name: "Leave the table" }).click();
  await expect(lobby(kaveh)).toBeVisible();
  // Golnar sees a bot in his seat, playing for him.
  await expect(
    cloth(golnar).getByText(`for ${KAVEH.name}`, { exact: true }),
  ).toBeVisible();

  // Kaveh opens the table again. He watches it from the seat that was
  // his: the bot is at the bottom, "for you", and Golnar sits across.
  await kaveh.goto(golnar.url());
  await expect(
    cloth(kaveh).getByText("A bot plays in your seat"),
  ).toBeVisible();
  await expect(kaveh.locator(".my-seat")).toContainText("for you");
  await expect(cloth(kaveh).locator(".seat--n")).toContainText(GOLNAR.name);
  // His side is still "You" on the score line, and he sees no card of
  // the hand the bot holds.
  await expect(
    kaveh.locator(".score-line").getByText("You", { exact: true }),
  ).toBeVisible();
  await expect(handCards(kaveh)).toHaveCount(0);
  // He takes the seat back, and holds the cards again.
  await kaveh.getByRole("button", { name: "Take my seat back" }).click();
  await expect(handCards(kaveh).first()).toBeVisible();
  await expect(kaveh.locator(".my-seat")).not.toContainText("for you");
  await expect(
    cloth(golnar).getByText(`for ${KAVEH.name}`, { exact: true }),
  ).toHaveCount(0);

  for (const page of [kaveh, golnar]) {
    await leaveTable(page);
    await expect(lobby(page)).toBeVisible();
  }
});

test("three players: two people and a bot, each alone", async () => {
  test.setTimeout(2 * 60_000);
  const name = "Charbarg for three";
  await openCharbargTable(golnar, name, 3, true);
  await expect(cloth(golnar).getByText("2 seats are free")).toBeVisible();
  await sitDownAt(kaveh, name);
  await expect(
    cloth(golnar).getByText(KAVEH.name, { exact: true }),
  ).toBeVisible();
  await golnar.getByRole("button", { name: "Start the game" }).click();

  // A bot takes the third seat. Nobody sits at the top of the cloth.
  for (const page of [golnar, kaveh]) {
    await expect(
      cloth(page).locator(".seat").getByText("Bot", { exact: true }),
    ).toHaveCount(1);
    await expect(cloth(page).locator(".seat")).toHaveCount(2);
    await expect(cloth(page).locator(".seat--n")).toHaveCount(0);
    await expect(deck(page)).toHaveAccessibleName("36 cards left in the deck");
    await expect(page.locator(".score-line .cb-line__side")).toHaveCount(3);
  }
  // Kaveh took the seat after Golnar: he sits on her right, and she
  // sits on his left.
  await expect(cloth(golnar).locator(".seat--e")).toContainText(KAVEH.name);
  await expect(cloth(kaveh).locator(".seat--w")).toContainText(GOLNAR.name);

  // They play the first round of four cards, with the bot.
  await playUntil(
    [golnar, kaveh],
    async () =>
      (await deck(golnar).getAttribute("aria-label")) ===
      "24 cards left in the deck",
  );
  for (const page of [golnar, kaveh]) {
    expect(await handCards(page).count()).toBeGreaterThanOrEqual(3);
  }

  // Both leave. With no person left, the table closes.
  for (const page of [kaveh, golnar]) {
    await leaveTable(page);
    await expect(lobby(page)).toBeVisible();
  }
});

test("a turn timer runs out: the game plays a card, and both players read which", async () => {
  test.setTimeout(2 * 60_000);
  const name = "Charbarg with a timer";
  await openCharbargTable(golnar, name, 2, true, true);
  await expect(cloth(golnar).getByText(/20 seconds a turn/)).toBeVisible();
  await sitDownAt(kaveh, name);
  await expect(
    cloth(golnar).getByText(KAVEH.name, { exact: true }),
  ).toBeVisible();
  await golnar.getByRole("button", { name: "Start the game" }).click();
  for (const page of [golnar, kaveh]) {
    await expect(handCards(page)).toHaveCount(4);
  }

  // One of them must play, and does nothing. The seconds count down.
  await waitForATurn([golnar, kaveh]);
  const golnarFirst = (await turnLine(golnar).innerText()).startsWith(
    "Your turn",
  );
  const [late, other] = golnarFirst ? [golnar, kaveh] : [kaveh, golnar];
  const lateName = golnarFirst ? GOLNAR.name : KAVEH.name;
  await expect(turnLine(late)).toContainText("Your turn");

  // After 20 seconds the game plays a card for that person. The slip
  // says so, with the card, on both pages.
  const card = "(10|[2-9AKQJ])";
  await expect(cloth(late).locator(".slip")).toHaveText(
    new RegExp(`^You ran out of time\\s*The game played ${card} for you\\.$`),
    { timeout: 40_000 },
  );
  await expect(cloth(other).locator(".slip")).toHaveText(
    new RegExp(
      `^${lateName} ran out of time\\s*The game played ${card} for ${lateName}\\.$`,
    ),
  );
  // The card is gone from the hand, and the turn went on.
  await expect(handCards(late)).toHaveCount(3);
  await expect(turnLine(other)).toContainText("Your turn");
  // The card on the slip is one the person held.
  const played = await cloth(late)
    .locator(".slip .card-name")
    .getAttribute("aria-label");
  expect(await handNames(late)).not.toContain(played);

  for (const page of [kaveh, golnar]) {
    await leaveTable(page);
    await expect(lobby(page)).toBeVisible();
  }
});

test("in Persian: a person plays a hand against a bot and reads the count", async () => {
  test.setTimeout(3 * 60_000);
  // Golnar switches the site to Persian. The page turns right to left.
  await golnar.goto("/?lang=fa");
  await expect(golnar.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(golnar.getByRole("heading", { name: "میزها" })).toBeVisible();

  // She opens a Charbarg table for two with the form, in Persian.
  await golnar.getByRole("button", { name: "میز جدید" }).click();
  const form = golnar.getByRole("dialog", { name: "میز جدید" });
  await form.getByRole("button", { name: "چهاربرگ", exact: true }).click();
  await form
    .getByRole("group", { name: "تعداد بازیکن‌ها" })
    .getByRole("button", { name: "۲", exact: true })
    .click();
  await form.getByLabel("نام میز").fill("چهاربرگِ گلنار");
  await form.getByRole("button", { name: "ربات هم می‌تواند بنشیند" }).click();
  await form.getByRole("button", { name: "باز کردن میز" }).click();
  await expect(cloth(golnar).getByText("پیش از بازی")).toBeVisible();
  await expect(
    cloth(golnar).getByText("چهاربرگ ۲ بازیکن می‌خواهد."),
  ).toBeVisible();
  // The stake is in the currency of the site, which another story may
  // have changed: only the number is checked.
  await expect(
    golnar.locator(".score-box").getByText(/^بازی تا ۶۲ امتیاز · شرط ۱۰ /),
  ).toBeVisible();

  // She starts, and a bot takes the other seat. The deck and the turn
  // line are in Persian, with Persian digits.
  await golnar.getByRole("button", { name: "شروع بازی" }).click();
  await expect(
    cloth(golnar).locator(".seat").getByText("ربات", { exact: true }),
  ).toBeVisible();
  await expect(
    cloth(golnar).getByRole("img", { name: "۴۰ برگ در دسته مانده" }),
  ).toBeVisible();
  // The cloth and the cards do not mirror, and ranks stay Latin.
  await expect(cloth(golnar)).toHaveAttribute("dir", "ltr");
  expect(
    (await handNames(golnar)).every((name) => /^[0-9AKQJ]+ /.test(name)),
  ).toBe(true);

  // Her first card: the line says in Persian what the card does.
  await expect(turnLine(golnar)).toContainText("نوبت شماست", {
    timeout: 10_000,
  });
  await golnar.locator(".hand button").first().click();
  await expect(turnLine(golnar)).toContainText(/برمی‌دارد|برنمی‌دارد/);
  await expect(golnar.locator(".cb-ctl__row button")).toHaveText(
    /برگ را بردار|بگذار روی زمین|کدام را برمی‌دارید/,
  );

  // She plays the hand against the bot, to the count.
  const counted = golnar
    .locator(".result")
    .filter({ has: golnar.getByRole("heading", { name: "شمارش" }) });
  await playUntil([golnar], () => counted.isVisible());
  await expect(counted.getByText("دور ۱")).toBeVisible();
  await expect(counted.getByRole("columnheader")).toHaveText(["شما", "ربات"]);
  await expect(
    counted.getByRole("row", { name: /^بیشترین گشنیز/ }),
  ).toContainText("۷");
  await expect(counted.getByText(/دور بعد تا .+ ثانیهٔ دیگر/)).toBeVisible();
  // The points have Persian digits and the sign in front.
  await expect(counted.locator(".cb-count__total td").first()).toHaveText(
    /^\+[۰-۹]+$/,
  );

  // She leaves the table, in Persian.
  await expect(counted).toBeHidden({ timeout: 10_000 });
  await golnar.getByRole("button", { name: "ترک میز" }).click();
  await golnar
    .getByRole("dialog", { name: "میز را ترک می‌کنید؟" })
    .getByRole("button", { name: "ترک میز" })
    .click();
  await expect(golnar.getByRole("heading", { name: "میزها" })).toBeVisible();
});

test.describe("the sample pages", () => {
  test("a card that captures in two ways is played with the controls of the page", async ({
    page,
  }) => {
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(message.text());
    });
    await page.goto("/sample/charbarg/four?lang=en");
    await expect(turnLine(page)).toHaveText(/Your turn\s*Tap a card/);
    await page.getByRole("button", { name: "4 Clubs" }).click();
    await page
      .getByRole("group", { name: "Choose what to take" })
      .getByRole("button", { name: "5 Diamonds, 2 Clubs" })
      .click();
    await page.getByRole("button", { name: "Take 2 cards" }).click();
    await expect(turnLine(page)).toContainText("You took 2 cards");
    await expect(handCards(page)).toHaveCount(3);
    // The capture is held for a moment. Then the three cards are gone.
    await expect(tableCards(page)).toHaveCount(3);
    expect(problems).toEqual([]);
  });

  test("the phone preview shows the Charbarg table in the phone layout", async ({
    page,
  }) => {
    await page.goto("/phone/sample/charbarg/moments/choose?lang=fa");
    await expect(page.locator(".layout")).toHaveClass(/is-phone/);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    // The cloth and the cards do not mirror in Persian.
    await expect(page.locator(".cloth")).toHaveAttribute("dir", "ltr");
    // The four is chosen in this picture. It captures in two ways, and
    // the page chooses none: the main button waits.
    await expect(
      page.getByRole("button", { name: "کدام را برمی‌دارید؟" }),
    ).toHaveAttribute("aria-disabled", "true");
  });
});
