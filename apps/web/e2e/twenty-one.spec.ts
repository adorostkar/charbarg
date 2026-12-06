import { expect, test, type Page } from "@playwright/test";
import { adminPage, lobby, newMember, type Person } from "./people.ts";
import { cloth } from "./table.ts";
import {
  cardNames,
  chipsOf,
  dealerCards,
  holeCard,
  myChips,
  myHands,
  myNet,
  myRow,
  nowLine,
  openTwentyOneTable,
  otherSeats,
  playUntil,
  roundNumber,
  roundOver,
  takeTurn,
} from "./twentyOneTable.ts";

/*
 * 21 on the real server: one person plays alone against the dealer, a
 * second person sits down in the middle of a round and joins at the
 * next one, and a third person watches. Everything goes through the
 * controls of the pages, at the pace of a person.
 */
test.describe.configure({ mode: "serial" });

const YASAMAN: Person = {
  email: "yasaman@e2e.test",
  name: "Yasaman",
  password: "yasaman-password-1",
};
const KIAN: Person = {
  email: "kian@e2e.test",
  name: "Kian",
  password: "kian-password-1",
};
const TABLE = "Late-night 21";

let admin: Page;
let yasaman: Page;
let kian: Page;
/** Every `game` message the server sent to the person who watches. */
const sentToWatcher: {
  view: { dealer: { cards: string[]; holeHidden: boolean } };
}[] = [];
/** Every message to the watcher, as text. */
const textToWatcher: string[] = [];

/** The round is over: its number, to tell it from the next one. */
const overRound = async (page: Page) =>
  (await roundOver(page)) ? roundNumber(page) : null;

test.beforeAll(async ({ browser }) => {
  admin = await adminPage(browser);
  admin.on("websocket", (socket) => {
    socket.on("framereceived", (frame) => {
      if (typeof frame.payload !== "string") return;
      textToWatcher.push(frame.payload);
      const message = JSON.parse(frame.payload) as { type: string };
      if (message.type === "game") sentToWatcher.push(message as never);
    });
  });
  yasaman = await newMember(browser, admin, YASAMAN);
  kian = await newMember(browser, admin, KIAN);
});

test("one person opens a 21 table and plays a round alone against the dealer", async () => {
  test.setTimeout(90_000);
  await openTwentyOneTable(yasaman, TABLE);
  // The table before the first round: five seats, no stake, no bots.
  await expect(yasaman.getByText("21 · Open to all · No stake")).toBeVisible();
  await expect(otherSeats(yasaman)).toHaveCount(4);
  await expect(otherSeats(yasaman).getByText("Empty")).toHaveCount(4);
  await expect(
    cloth(yasaman).getByText("Each player against the dealer"),
  ).toBeVisible();
  expect(await roundNumber(yasaman)).toBe(1);
  expect(await myChips(yasaman)).toBe(1000);

  // One person is enough: she starts, and is asked for her bet.
  await yasaman.getByRole("button", { name: "Start the game" }).click();
  await expect(nowLine(yasaman)).toContainText("Place your bet");
  // The bet starts at the lowest of the table: the page picks no
  // amount for her. The stepper moves it in steps of ten.
  await expect(yasaman.getByRole("button", { name: "Bet 10" })).toBeVisible();
  await yasaman.getByRole("button", { name: "More" }).click();
  await expect(yasaman.getByRole("button", { name: "Bet 20" })).toBeVisible();
  await yasaman.getByRole("button", { name: "Less" }).click();
  expect(await takeTurn(yasaman, 100)).toBe("bet");
  // The bet is on the table, and the cards are dealt.
  await expect(myHands(yasaman)).toHaveCount(1);
  await expect(myHands(yasaman).locator(".playing-card").nth(1)).toBeVisible();
  await expect(dealerCards(yasaman).first()).toBeVisible();

  // She plays the round to its end.
  await playUntil([yasaman], [100], () => roundOver(yasaman));
  // The dealer shows every card, and her hand has its outcome.
  await expect(holeCard(yasaman)).toHaveCount(0);
  expect(await dealerCards(yasaman).count()).toBeGreaterThanOrEqual(2);
  await expect(myHands(yasaman).locator(".t21-out")).toHaveText(
    /^(Blackjack|Win|Push|Lose|Bust) /,
  );
  // Her chips are what she had, with what the round gave her.
  const net = await myNet(yasaman);
  expect([150, 100, 0, -100]).toContain(net);
  expect(await myChips(yasaman)).toBe(1000 + net);
  // The round is on the score sheet, with its bet and its result.
  const mine = yasaman.locator(".score-box table").nth(1);
  await expect(mine.getByRole("row").nth(1)).toHaveText(
    new RegExp(
      `^11100\\s*${net > 0 ? "\\+" : net < 0 ? "−" : ""}${Math.abs(net)}$`,
    ),
  );

  // The next round starts by itself.
  await expect(nowLine(yasaman)).toContainText("Place your bet", {
    timeout: 10_000,
  });
  expect(await roundNumber(yasaman)).toBe(2);
});

test("a second person sits down in a round and joins at the next one, and a watcher sees no hidden card", async () => {
  test.setTimeout(4 * 60_000);
  // Yasaman bets and plays until it is her turn in a round. (A round
  // can be over at once: a Blackjack needs no turn.)
  const hit = yasaman.getByRole("button", { name: "Hit", exact: true });
  for (;;) {
    if (await hit.isVisible()) break;
    const bet = yasaman.getByRole("button", { name: /^Bet \d+$/ });
    const noInsurance = yasaman.getByRole("button", { name: "No insurance" });
    if (await bet.isVisible()) await takeTurn(yasaman, 50);
    else if (await noInsurance.isVisible()) {
      await noInsurance.click();
      // The button goes when the server took the answer.
      await expect(noInsurance).toBeHidden();
    } else await yasaman.waitForTimeout(200);
  }
  const round = await roundNumber(yasaman);
  const cards = await cardNames(myHands(yasaman).locator(".playing-card"));
  expect(cards).toHaveLength(2);

  // Kian sits down from the lobby while the round is in play.
  const row = kian.locator("article", { hasText: TABLE });
  await expect(row.getByText("In play")).toBeVisible();
  await row.getByRole("button", { name: "Sit down" }).click();
  // He sees the round, holds no cards, and is asked nothing.
  await expect(nowLine(kian)).toHaveText(
    /You play from the next round\s*This round goes on without you\./,
  );
  await expect(myHands(kian)).toHaveCount(0);
  expect(await myChips(kian)).toBe(1000);
  expect(await takeTurn(kian, 10)).toBeNull();
  const hers = otherSeats(kian).filter({ hasText: YASAMAN.name });
  expect(await cardNames(hers.locator(".playing-card"))).toEqual(cards);
  // Yasaman sees him at the table, waiting for the next round.
  await expect(
    otherSeats(yasaman).filter({ hasText: KIAN.name }),
  ).toContainText("Plays from the next round");
  // He can write, as a person at the table.
  await kian.getByPlaceholder("Write a message").fill("Deal me in");
  await kian.getByRole("button", { name: "Send" }).click();
  await expect(yasaman.getByText("Deal me in")).toBeVisible();

  // The admin comes to watch, by the address of the table.
  await admin.goto(yasaman.url());
  await expect(cloth(admin).getByText("You are watching")).toBeVisible();
  await expect(myRow(admin)).toHaveCount(0);
  await expect(admin.getByPlaceholder("Write a message")).toHaveCount(0);
  expect(await takeTurn(admin, 10)).toBeNull();
  // The dealer has one card face up and one face down, on every page.
  for (const page of [yasaman, kian, admin]) {
    await expect(dealerCards(page)).toHaveCount(1);
    await expect(holeCard(page)).toBeVisible();
  }

  // Yasaman loses her page in the middle of her turn. She comes back to
  // the same round, the same cards and the same turn.
  const address = yasaman.url();
  await yasaman.goto("about:blank");
  await expect(
    otherSeats(kian).filter({ hasText: YASAMAN.name }),
  ).toContainText("Reconnecting");
  await yasaman.goto(address);
  await expect(hit).toBeVisible();
  expect(await roundNumber(yasaman)).toBe(round);
  expect(await cardNames(myHands(yasaman).locator(".playing-card"))).toEqual(
    cards,
  );
  await expect(yasaman.getByText("Deal me in")).toBeVisible();

  // She takes a card, and everyone sees it.
  await hit.click();
  await expect(myHands(yasaman).locator(".playing-card")).toHaveCount(3);
  await expect(hers.locator(".playing-card")).toHaveCount(3);
  // She plays the round to its end. Kian had no part in it.
  await playUntil([yasaman], [50], () => roundOver(yasaman));
  expect(await cardNames(dealerCards(kian))).toEqual(
    await cardNames(dealerCards(yasaman)),
  );
  await expect(myRow(kian).getByText(/^This round:/)).toHaveCount(0);
  expect(await myChips(kian)).toBe(1000);

  // The next round: both are asked for a bet, at the same time.
  for (const page of [yasaman, kian]) {
    await expect(nowLine(page)).toContainText("Place your bet", {
      timeout: 10_000,
    });
    expect(await roundNumber(page)).toBe(round + 1);
  }

  // They play three rounds together. After each one, both pages agree
  // on the chips of both players.
  const players = [yasaman, kian];
  const names = [YASAMAN.name, KIAN.name];
  let chips = [await myChips(yasaman), await myChips(kian)];
  for (let played = 0; played < 3; played++) {
    const number = round + 1 + played;
    await playUntil(
      players,
      [50, 100],
      async () =>
        (await overRound(yasaman)) === number &&
        (await overRound(kian)) === number,
    );
    for (const [index, page] of players.entries()) {
      const other = players[1 - index]!;
      const now = await myChips(page);
      // A player who ran out of chips gets 1000 free ones.
      const refilled = await nowLine(page)
        .getByText("You ran out of chips")
        .isVisible();
      if (!refilled) expect(now).toBe(chips[index]! + (await myNet(page)));
      expect(await chipsOf(other, names[index]!)).toBe(now);
      chips[index] = now;
    }
    // The watcher sees the same chips, and the same cards of the dealer.
    expect(await chipsOf(admin, YASAMAN.name)).toBe(chips[0]);
    expect(await chipsOf(admin, KIAN.name)).toBe(chips[1]);
    expect(await cardNames(dealerCards(admin))).toEqual(
      await cardNames(dealerCards(yasaman)),
    );
    await expect(nowLine(yasaman)).toContainText("Place your bet", {
      timeout: 10_000,
    });
    // After the first of them, Kian loses his page before he bets. He
    // comes back and is asked again.
    if (played === 0) {
      const at = kian.url();
      await kian.goto("about:blank");
      await kian.goto(at);
      await expect(nowLine(kian)).toContainText("Place your bet");
      expect(await myChips(kian)).toBe(chips[1]);
    }
  }
  chips = [await myChips(yasaman), await myChips(kian)];

  // Both score sheets list both players with their chips.
  for (const page of players) {
    const sheet = page.locator(".score-box table").first();
    await expect(sheet.getByRole("row", { name: YASAMAN.name })).toContainText(
      String(chips[0]),
    );
    await expect(sheet.getByRole("row", { name: KIAN.name })).toContainText(
      String(chips[1]),
    );
  }

  // The watcher never got a card of the dealer that lay face down, and
  // nothing of the shoe.
  expect(sentToWatcher.length).toBeGreaterThan(10);
  for (const { view } of sentToWatcher) {
    if (view.dealer.holeHidden) expect(view.dealer.cards).toHaveLength(1);
  }
  expect(sentToWatcher.some(({ view }) => view.dealer.holeHidden)).toBe(true);
  expect(
    textToWatcher.filter((text) => /"(shoe|rng|seed)"/.test(text)),
  ).toEqual([]);
});

test("the table in Persian, and leaving with the chips", async () => {
  test.setTimeout(60_000);
  // Kian switches the site to Persian at the table. He is asked for a
  // bet in Persian, with Persian digits.
  await kian.getByRole("button", { name: "فارسی" }).click();
  await expect(kian.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(nowLine(kian)).toContainText("شرطتان را بگذارید");
  await expect(kian.getByRole("button", { name: "شرط ۱۰" })).toBeVisible();
  await expect(kian.locator(".score-line")).toContainText("شرط از ۱۰ تا ۵۰۰");
  // The cloth does not mirror.
  await expect(cloth(kian)).toHaveAttribute("dir", "ltr");
  await kian.getByRole("button", { name: "English" }).click();
  await expect(nowLine(kian)).toContainText("Place your bet");

  // Kian leaves before he bets. The question says what he leaves with.
  const chips = await myChips(kian);
  await kian.getByRole("button", { name: "Leave the table" }).click();
  const question = kian.getByRole("dialog", { name: "Leave the table?" });
  await expect(
    question.getByText(
      `You leave with ${chips} chips. 21 is played for fun: nothing is added to who owes whom.`,
    ),
  ).toBeVisible();
  await question.getByRole("button", { name: "Leave the table" }).click();
  await expect(lobby(kian)).toBeVisible();
  // He looks at the table again. He left by his own choice: the page
  // does not say that he was away too long.
  await kian.goto(yasaman.url());
  await expect(cloth(kian).getByText("You are watching")).toBeVisible();
  await expect(kian.getByText("You were away too long")).toHaveCount(0);

  // The round began with him, so his place in it stays to its end: the
  // game sits out for him. The seat of the table is free at once.
  // The stamp on his star says that he left.
  await expect(
    otherSeats(yasaman).filter({ hasText: KIAN.name }).locator(".left-stamp"),
  ).toHaveText("Left");
  // The round goes on with Yasaman alone.
  await playUntil([yasaman], [50], () => roundOver(yasaman));
  // The sheet keeps what he left with.
  await expect(
    yasaman
      .locator(".score-box table")
      .first()
      .getByRole("row", { name: new RegExp(`^${KIAN.name} · left`) }),
  ).toContainText(String(chips));
  // In the next round his seat is empty again.
  await expect(nowLine(yasaman)).toContainText("Place your bet", {
    timeout: 10_000,
  });
  await expect(otherSeats(yasaman).getByText("Empty")).toHaveCount(4);

  // Yasaman leaves too. With no person left, the table closes.
  await yasaman
    .getByRole("button", { name: "Leave the table" })
    .first()
    .click();
  await yasaman
    .getByRole("dialog", { name: "Leave the table?" })
    .getByRole("button", { name: "Leave the table" })
    .click();
  await expect(lobby(yasaman)).toBeVisible();
});

test("a turn timer runs out: the game stands for the person, and the slip says so", async () => {
  test.setTimeout(3 * 60_000);
  await openTwentyOneTable(yasaman, "21 with a timer", true);
  await yasaman.getByRole("button", { name: "Start the game" }).click();
  const slip = cloth(yasaman).locator(".slip");
  const stand = yasaman.getByRole("button", { name: "Stand", exact: true });

  // She bets, and then does nothing when it is her turn. (A round can
  // end with no turn for her, with a blackjack: then she bets again.)
  const place = yasaman.getByRole("button", { name: /^Bet \d+$/ });
  const noInsurance = yasaman.getByRole("button", { name: "No insurance" });
  await expect(async () => {
    for (const button of [place, noInsurance]) {
      if (await button.isVisible()) {
        await button.click();
        await expect(button).toBeHidden();
      }
    }
    await expect(stand).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 90_000 });
  const round = await roundNumber(yasaman);
  const cards = await myHands(yasaman).locator(".playing-card").count();

  // After 20 seconds the game stands for her: she gets no more cards.
  await expect(slip).toHaveText(
    /^You ran out of time\s*The game stood for you\.$/,
    { timeout: 40_000 },
  );
  await expect(stand).toBeHidden();
  expect(await roundNumber(yasaman)).toBe(round);
  expect(await myHands(yasaman).locator(".playing-card").count()).toBe(cards);

  // In the next round she places no bet in time: she sits out.
  await expect(nowLine(yasaman)).toContainText("Place your bet", {
    timeout: 15_000,
  });
  await expect(slip).toHaveText(
    /^You ran out of time\s*You sit out this round\.$/,
    { timeout: 40_000 },
  );

  await yasaman
    .getByRole("button", { name: "Leave the table" })
    .first()
    .click();
  await yasaman
    .getByRole("dialog", { name: "Leave the table?" })
    .getByRole("button", { name: "Leave the table" })
    .click();
  await expect(lobby(yasaman)).toBeVisible();
});

test.describe("the sample pages", () => {
  test("a round is played with the controls of the page", async ({ page }) => {
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(message.text());
    });
    await page.goto("/sample/twenty-one/table?lang=en");
    expect(await takeTurn(page, 100)).toBe("bet");
    await expect(nowLine(page)).toContainText("You bet 100");
    await playUntil([page], [100], () => roundOver(page));
    await expect(myRow(page).getByText(/^This round:/)).toBeVisible();
    expect(problems).toEqual([]);
  });

  // The table makes its cards and seats smaller in a short window. A
  // browser reports "ResizeObserver loop completed with undelivered
  // notifications" when that is done in the wrong moment: as an error
  // event of the window here, and as an error of the page in Safari.
  for (const [name, width, height] of [
    ["a phone with the bars of its browser", 390, 684],
    ["a small laptop", 1280, 720],
  ] as const) {
    test(`the table fits ${name} and a window that changes its size, with no report of a loop`, async ({
      page,
    }) => {
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(error.message));
      await page.addInitScript(() => {
        const errors: string[] = [];
        Object.assign(window, { errorEvents: errors });
        window.addEventListener("error", (event) => errors.push(event.message));
      });
      await page.setViewportSize({ width, height });
      for (const moment of ["split", "play", "insurance", "full-play"]) {
        await page.goto(`/sample/twenty-one/moments/${moment}?lang=en`);
        await expect(page.locator(".t21-dealer")).toBeVisible();
        // The window gets shorter and taller again, as when the bars of
        // a phone browser come and go.
        await page.setViewportSize({ width, height: height - 60 });
        await page.waitForTimeout(250);
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(250);
        // The seats of the others lie between the dealer and my row.
        const boxes = await page.evaluate(() => {
          const box = (name: string) =>
            document.querySelector(name)!.getBoundingClientRect();
          return {
            dealer: box(".t21-dealer").bottom,
            seats: box(".t21-seats"),
            me: box(".t21-me").top,
          };
        });
        expect(boxes.seats.top, moment).toBeGreaterThanOrEqual(
          boxes.dealer - 1,
        );
        expect(boxes.seats.bottom, moment).toBeLessThanOrEqual(boxes.me + 1);
        const events = await page.evaluate(
          () => (window as unknown as { errorEvents: string[] }).errorEvents,
        );
        expect([...problems, ...events], moment).toEqual([]);
      }
    });
  }

  test("the phone preview shows the 21 table in the phone layout, in Persian", async ({
    page,
  }) => {
    await page.goto("/phone/sample/twenty-one/moments/split?lang=fa");
    await expect(page.locator(".layout")).toHaveClass(/is-phone/);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator(".cloth")).toHaveAttribute("dir", "ltr");
    await expect(myHands(page)).toHaveCount(4);
    await expect(nowLine(page)).toContainText("دست ۳ از ۴");
  });
});
