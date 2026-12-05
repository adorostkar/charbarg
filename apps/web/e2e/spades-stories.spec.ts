import { expect, test, type Page } from "@playwright/test";
import { adminPage, newMember, type Person } from "./people.ts";
import { playSpadesUntil } from "./spades.ts";
import { cloth, handCards, result } from "./table.ts";
import { leaveAll, leaveTable, openTable, sitDown } from "./tables.ts";

/*
 * Short stories of Spades on the real server, each at a table of its
 * own: a turn timer that runs out, a player who leaves, and a match that
 * a team loses at 200 points below zero, with a bid of Blind Nil in it. Everything goes through the
 * controls of the pages.
 */
test.describe.configure({ mode: "serial" });

const BEHROUZ: Person = {
  email: "spades-behrouz@e2e.test",
  name: "Behrouz",
  password: "behrouz-password-1",
};
const YASAMAN: Person = {
  email: "spades-yasaman@e2e.test",
  name: "Yasaman",
  password: "yasaman-password-1",
};
const KIAN: Person = {
  email: "spades-kian@e2e.test",
  name: "Kian",
  password: "kian-password-1",
};

let admin: Page;
let behrouz: Page;
let yasaman: Page;
let kian: Page;

const spadeMark = (page: Page) =>
  cloth(page).getByRole("img", { name: /^Spades are/ });
/** The small line under my name: "You · Bid 3", "You · Won 1 of 3". */
const myLine = (page: Page) => page.locator(".my-seat .seat__sub");
/** The slip that says the time of a player ran out, and what the game did. */
const lateSlip = (page: Page) =>
  cloth(page).locator(".slip", { hasText: "ran out of time" });
const start = (page: Page) =>
  page.getByRole("button", { name: "Start the game" }).click();
const cardNames = (page: Page) =>
  handCards(page).evaluateAll((all) =>
    all.map((card) => card.getAttribute("aria-label")),
  );

test.beforeAll(async ({ browser }) => {
  admin = await adminPage(browser);
  behrouz = await newMember(browser, admin, BEHROUZ);
  yasaman = await newMember(browser, admin, YASAMAN);
  kian = await newMember(browser, admin, KIAN);
});

test("a turn timer runs out: the game bids and plays a card for the person", async () => {
  test.setTimeout(4 * 60_000);
  const table = { game: "Spades", name: "Spades with a timer" } as const;
  await openTable(behrouz, table, { timer: true });
  await sitDown(yasaman, table.name);
  await start(behrouz);
  await expect(handCards(yasaman)).toHaveCount(13);

  // Behrouz bids when it is his turn. Yasaman does nothing. When her time
  // runs out, the game bids a number of tricks for her: her seat says so
  // on both pages. In the last seconds the countdown shows on her page.
  // If she bids last, the play starts in the same step: her line reads
  // "Won 0 of 3" at once, and never "Bid 3".
  let counted = false;
  let line = "";
  await playSpadesUntil([{ page: behrouz }], async () => {
    counted ||= await yasaman.locator(".my-seat.is-count").isVisible();
    line = (await myLine(yasaman).textContent()) ?? "";
    return /(Bid|of) \d+$/.test(line);
  });
  expect(counted).toBe(true);
  expect(line).toMatch(/^You · (Bid|Won 0 of) \d+$/);
  await expect(yasaman.getByRole("button", { name: /^Bid \d+$/ })).toHaveCount(
    0,
  );
  const bid = /\d+$/.exec(line)![0];
  // A slip says so on both pages: to her, and by her name to him.
  await expect(lateSlip(yasaman)).toHaveText(
    `You ran out of timeThe game bid ${bid} for you.`,
  );
  await expect(lateSlip(behrouz)).toHaveText(
    `${YASAMAN.name} ran out of timeThe game bid ${bid} for ${YASAMAN.name}.`,
  );
  // Her seat on his page says the same bid, also once the play started.
  await expect(
    cloth(behrouz).locator(".seat", { hasText: YASAMAN.name }),
  ).toContainText(new RegExp(`(Bid|of) ${bid}$`));

  // The play starts. Yasaman plays no card. When her time runs out in
  // her turn, the game plays one for her: it lies on the table.
  await playSpadesUntil(
    [{ page: behrouz }],
    async () => (await handCards(yasaman).count()) < 13,
  );
  await expect(spadeMark(yasaman)).toBeVisible();
  await expect(handCards(yasaman)).toHaveCount(12);
  await expect(lateSlip(yasaman)).toHaveText(
    /^You ran out of timeThe game played .+ for you\.$/,
  );
  await expect(lateSlip(behrouz)).toHaveText(
    new RegExp(
      `^${YASAMAN.name} ran out of timeThe game played .+ for ${YASAMAN.name}\\.$`,
    ),
  );
  await leaveAll([yasaman, behrouz]);
});

test("a player who leaves a match with bots gives the seat to a bot, and takes it back", async () => {
  test.setTimeout(90_000);
  const table = { game: "Spades", name: "Spades to leave" } as const;
  await openTable(behrouz, table);
  await sitDown(yasaman, table.name);
  await start(behrouz);
  await expect(handCards(yasaman)).toHaveCount(13);
  const cards = await cardNames(yasaman);

  // Yasaman leaves in the bidding. A bot plays on in her seat, for her.
  await leaveTable(yasaman, "A bot takes your seat");
  await expect(
    cloth(behrouz).getByText(`for ${YASAMAN.name}`, { exact: true }),
  ).toBeVisible();
  await expect(
    cloth(behrouz).getByText(`${YASAMAN.name} left the table`),
  ).toBeVisible();
  // The pad with the bids keeps her name on her row.
  await expect(
    cloth(behrouz).getByRole("rowheader", {
      name: YASAMAN.name,
      exact: true,
    }),
  ).toBeVisible();

  // She takes the seat back from the lobby: the table is her table
  // there, with a button for it. The cards are hers again at once: the
  // same 13 cards, as no card is played in the bidding.
  await yasaman.goto("/");
  await expect(
    yasaman.getByRole("heading", { name: table.name }),
  ).toBeVisible();
  await yasaman.getByRole("button", { name: "Take my seat back" }).click();
  await expect(cloth(yasaman)).toBeVisible();
  await expect(handCards(yasaman)).toHaveCount(13);
  expect((await cardNames(yasaman)).sort()).toEqual([...cards].sort());
  await expect(
    cloth(behrouz).getByText(`for ${YASAMAN.name}`, { exact: true }),
  ).toHaveCount(0);
  await expect(
    cloth(behrouz).locator(".seat__name", { hasText: YASAMAN.name }),
  ).toBeVisible();
  await leaveAll([yasaman, behrouz]);
});

test("a player who leaves a match with no bots ends the match for everyone", async () => {
  test.setTimeout(90_000);
  const table = { game: "Spades", name: "Spades, people only" } as const;
  await openTable(behrouz, table, { bots: false });
  for (const page of [yasaman, kian, admin]) await sitDown(page, table.name);
  await expect(cloth(behrouz).getByText("Everyone is here")).toBeVisible();
  await start(behrouz);
  for (const page of [behrouz, yasaman, kian, admin]) {
    await expect(handCards(page)).toHaveCount(13);
  }

  // Kian leaves. The question says what it means, and the match is over
  // for the three who stay: who left, and nobody can bid.
  await leaveTable(kian, "The match ends for everyone");
  for (const page of [behrouz, yasaman, admin]) {
    await expect(result(page).getByText("Match ended")).toBeVisible();
    await expect(
      result(page).getByRole("heading", {
        name: `${KIAN.name} left the table`,
      }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /^Bid \d+$/ })).toHaveCount(
      0,
    );
  }
  // Staying leads back to the table before a game, with a free seat.
  await result(behrouz)
    .getByRole("button", { name: "Stay and wait for a player" })
    .click();
  await expect(cloth(behrouz).getByText("Before the game")).toBeVisible();
  await expect(cloth(behrouz).getByText("1 seat is free")).toBeVisible();
  await leaveAll([yasaman, admin, behrouz]);
});

test("a team that bids 13 in every hand, and Blind Nil once, loses the match at 200 below zero", async () => {
  test.setTimeout(6 * 60_000);
  const table = { game: "Spades", name: "Spades, far too high" } as const;
  await openTable(behrouz, table);
  await sitDown(yasaman, table.name);
  await start(behrouz);
  // Behrouz bids 13 tricks in every hand but one. With the bid of his
  // partner the team cannot make it, so it loses 130 points or more each
  // time.
  // Yasaman bids what her controls start at.
  const players = [
    { page: behrouz, bidding: { tricks: 13 } },
    { page: yasaman },
  ] as const;
  const matchOver = () =>
    result(behrouz)
      .getByRole("heading", { name: /won the match$/ })
      .isVisible();
  /** The two cells of a row of the result of a hand: mine first. */
  const row = (page: Page, name: string) =>
    result(page)
      .getByRole("row", { name: new RegExp(`^${name}`) })
      .getByRole("cell")
      .allTextContents();
  const number = (text: string) =>
    Number(text.replace("−", "-").replace("+", ""));

  // Hand 1, to its result.
  await playSpadesUntil(players, () => result(behrouz).isVisible());
  await expect(
    result(behrouz).getByRole("heading", {
      name: "Your team did not make its bid",
    }),
  ).toBeVisible();
  const [bid] = await row(behrouz, "Bid");
  expect(number(bid!.split(" + ")[0]!)).toBeGreaterThanOrEqual(13);
  const [lost] = await row(behrouz, "Points");
  // A partner who bid Nil and made it wins 100 of them back.
  expect(number(lost!)).toBeLessThanOrEqual(-30);

  // From hand 2 on: a team that is 100 points or more behind gets its
  // cards face down, and may bid Blind Nil. The first time, he bids
  // Blind Nil. After that he looks at his cards and bids 13 again.
  const blindNil = behrouz.getByRole("button", {
    name: "Blind Nil",
    exact: true,
  });
  const matchScore = async () =>
    (
      await behrouz.locator(".score-line .match-points b").allTextContents()
    ).map(number);
  let faceDown = 0;
  let looks = 0;
  let blindNils = 0;
  while (!(await matchOver())) {
    await expect(result(behrouz)).toBeHidden({ timeout: 10_000 });
    // The next hand is dealt: the bids, or his choice if he bids first.
    await expect(
      cloth(behrouz).getByText(/^Bids$|^Your team is \d+ points behind$/),
    ).toBeVisible();
    const [we, they] = await matchScore();
    if (they! - we! >= 100) {
      faceDown += 1;
      await expect(
        cloth(behrouz).getByText("Your cards are face down"),
      ).toBeVisible();
      // Card backs lie in the place of his hand: no card of his shows.
      await expect(behrouz.locator(".hand .playing-card--back")).toHaveCount(
        13,
      );
      await expect(handCards(behrouz)).toHaveCount(0);
      if (blindNils === 0) {
        // Yasaman bids when it is her turn, until the choice is his.
        await playSpadesUntil([{ page: yasaman }], () => blindNil.isVisible());
        await blindNil.click();
        await expect(blindNil).toBeHidden();
        blindNils += 1;
        // The bid is made: his seat says so on both pages, and now he
        // sees his 13 cards.
        await expect(myLine(behrouz)).toHaveText(
          /^You · Blind Nil( · won \d+)?$/,
        );
        await expect(
          cloth(yasaman).locator(".seat", { hasText: BEHROUZ.name }),
        ).toContainText("Blind Nil");
        await expect(handCards(behrouz)).toHaveCount(13);
        await expect(behrouz.locator(".hand .playing-card--back")).toHaveCount(
          0,
        );
      }
    } else {
      await expect(handCards(behrouz)).toHaveCount(13);
    }
    const taken = await playSpadesUntil(players, () =>
      result(behrouz).isVisible(),
    );
    looks += taken.look;
  }
  // He bid Blind Nil once, through the page, and looked every other time.
  expect(blindNils).toBe(1);
  expect(looks).toBe(faceDown - 1);

  // The match is over: a team is 200 or more below zero. Both people
  // read it from their own side.
  await expect(result(behrouz).getByRole("heading")).toHaveText(
    "They won the match",
  );
  await expect(result(yasaman).getByRole("heading")).toHaveText(
    "Your team won the match",
  );
  const score = (
    await result(behrouz).locator(".result__numbers b").allTextContents()
  ).map(number);
  expect(score[0]).toBeLessThanOrEqual(-200);
  expect(score[1]).toBeLessThan(500);
  // The score below zero is written with a true minus sign in front.
  await expect(
    result(behrouz).locator(".result__numbers b").first(),
  ).toHaveText(/^−\d+$/);
});
