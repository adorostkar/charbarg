import { expect, test, type Page } from "@playwright/test";
import { adminPage, lobby, newMember, type Person } from "./people.ts";
import { cloth } from "./table.ts";
import {
  cardNames,
  cardsOf,
  chipsOf,
  dealer,
  dealerCards,
  holeCard,
  leaveTable,
  move,
  myCards,
  myChips,
  myHands,
  myNet,
  myRow,
  named,
  nowLine,
  openTwentyOneTable,
  otherSeats,
  placeBet,
  roundNumber,
  sheetOfMyRounds,
  sheetOfPlayers,
} from "./twentyOneTable.ts";

/*
 * 21 on the real server, with cards that are known before: out of
 * chips, a double, insurance, a split, and five people at one table.
 *
 * The server of the checks deals every game from one fixed value (see
 * `start-server.ts`), so the shoe of a new 21 table always starts with
 * the same cards:
 *
 *   QH TH 9C 6S AH 9S 2D TH TS 5C 6H KH TD 4C QH JS 6S 5C KS 2D
 *   4D 2D KH AS TC QS QS 6D 4H 6H 8C 7D 4H 4C 2S 5S ...
 *
 * In a round each player with a bet gets one card, by seat, then the
 * dealer gets the card that shows, then each player a second card and
 * the dealer the hidden one. The shoe goes on from round to round. So
 * the cards of a round depend on who played before and on every card
 * that was taken: a story must do exactly what is written here.
 *
 * To see the shoe again:
 *   npm run cli -w @charbarg/server -- show-deal --seed charbarg-e2e \
 *     --game twenty-one
 */
test.describe.configure({ mode: "serial" });

const person = (name: string): Person => ({
  email: `t21-${name.toLowerCase()}@e2e.test`,
  name,
  password: `${name.toLowerCase()}-password-1`,
});
const NAVID = person("Navid");
const MAHSA = person("Mahsa");
const SHAHAB = person("Shahab");
const ZIBA = person("Ziba");
const HOOMAN = person("Hooman");

let navid: Page;
let mahsa: Page;
let shahab: Page;
let ziba: Page;
let hooman: Page;

/** How a hand of mine ended, as the page says it: "Lose −500". */
const myOutcome = (page: Page, hand = 0) =>
  myHands(page).nth(hand).locator(".t21-out");
/** The line under a hand of mine: its total or its end, and its bet. */
const myFoot = (page: Page, hand = 0) =>
  myHands(page).nth(hand).locator(".t21-col__foot");
/** The seat of another player, as this page shows it. */
const seatOf = (page: Page, name: string) =>
  otherSeats(page).filter({ hasText: name });
/** The row of a player on the score sheet: name, chips, this round. */
const sheetRow = (page: Page, name: string) =>
  sheetOfPlayers(page).getByRole("row", { name: new RegExp(`^${name}`) });
/** My newest round on the score sheet: round, hands, bet, result. */
const myLastRound = (page: Page) =>
  sheetOfMyRounds(page).getByRole("row").nth(1);
/** Both are asked for a bet in this round. */
async function nextRound(pages: readonly Page[], round: number) {
  for (const page of pages) {
    await expect(nowLine(page)).toContainText("Place your bet", {
      timeout: 15_000,
    });
    expect(await roundNumber(page)).toBe(round);
  }
}

test.beforeAll(async ({ browser }) => {
  // The admin only invites here. Other stories that run at the same
  // time seat the admin at their tables, and a person has one seat.
  const admin = await adminPage(browser);
  navid = await newMember(browser, admin, NAVID);
  mahsa = await newMember(browser, admin, MAHSA);
  shahab = await newMember(browser, admin, SHAHAB);
  ziba = await newMember(browser, admin, ZIBA);
  hooman = await newMember(browser, admin, HOOMAN);
  await admin.context().close();
});

test("a person bets all the chips twice, loses both times, and gets free chips", async () => {
  test.setTimeout(2 * 60_000);
  // Navid opens the table and has the first seat. Mahsa has the second.
  await openTwentyOneTable(navid, "21 with known cards");
  await mahsa
    .locator("article", { hasText: "21 with known cards" })
    .getByRole("button", { name: "Sit down" })
    .click();
  await expect(seatOf(navid, MAHSA.name)).toBeVisible();
  await navid.getByRole("button", { name: "Start the game" }).click();

  // Round 1. Navid bets half of his chips, Mahsa 50.
  await nextRound([navid, mahsa], 1);
  await placeBet(navid, 500);
  await placeBet(mahsa, 50);
  await expect(move(navid, "Stand")).toBeVisible();
  expect(await myCards(navid)).toEqual(named("QH 6S"));
  expect(await cardNames(dealerCards(navid))).toEqual(named("9C"));
  expect(await myChips(navid)).toBe(500);
  // Mahsa has a Blackjack: she is asked nothing in this round.
  expect(await myCards(mahsa)).toEqual(named("TH AH"));
  expect(await cardsOf(navid, MAHSA.name)).toEqual(named("TH AH"));
  // He stands on 16. The dealer has 18.
  await move(navid, "Stand").click();
  await expect(myOutcome(navid)).toHaveText("Lose −500");
  expect(await cardNames(dealerCards(navid))).toEqual(named("9C 9S"));
  expect(await myChips(navid)).toBe(500);
  await expect(myOutcome(mahsa)).toHaveText("Blackjack +75");
  expect(await myChips(mahsa)).toBe(1075);

  // Round 2. He bets all he has left.
  await nextRound([navid, mahsa], 2);
  await placeBet(navid, 500);
  await placeBet(mahsa, 50);
  await expect(move(navid, "Hit")).toBeVisible();
  expect(await myCards(navid)).toEqual(named("2D 5C"));
  expect(await myChips(navid)).toBe(0);
  // With no chips left he cannot double.
  await expect(move(navid, "Double")).toHaveCount(0);
  await move(navid, "Hit").click();
  await expect(myFoot(navid)).toContainText("17");
  expect(await myCards(navid)).toEqual(named("2D 5C TD"));
  await move(navid, "Stand").click();
  await expect(move(mahsa, "Stand")).toBeVisible();
  expect(await myCards(mahsa)).toEqual(named("TH 6H"));
  await move(mahsa, "Stand").click();

  // The dealer has 20. Navid is out of chips, and reads that he gets
  // free chips. His row has them at once.
  await expect(nowLine(navid)).toHaveText(
    /^You ran out of chips\s*You get 1000 free chips for the next round\.$/,
  );
  expect(await cardNames(dealerCards(navid))).toEqual(named("TS KH"));
  await expect(myOutcome(navid)).toHaveText("Lose −500");
  expect(await myNet(navid)).toBe(-500);
  expect(await myChips(navid)).toBe(1000);
  // Mahsa sees his new chips, and her own result.
  expect(await chipsOf(mahsa, NAVID.name)).toBe(1000);
  await expect(myOutcome(mahsa)).toHaveText("Lose −50");
  expect(await myChips(mahsa)).toBe(1025);
  // The sheet of both: his chips, and what the round took from him.
  for (const page of [navid, mahsa]) {
    await expect(sheetRow(page, NAVID.name)).toHaveText(
      /^Navid\s*1000\s*−500$/,
    );
    await expect(sheetRow(page, MAHSA.name)).toHaveText(/^Mahsa\s*1025\s*−50$/);
  }
  await expect(myLastRound(navid)).toHaveText(/^2\s*1\s*500\s*−500$/);

  // The next round asks him for a bet again: he plays on.
  await nextRound([navid, mahsa], 3);
  expect(await myChips(navid)).toBe(1000);
});

test("a double: one more card, twice the bet", async () => {
  test.setTimeout(60_000);
  // Round 3 of the same table.
  await placeBet(navid, 100);
  await placeBet(mahsa, 50);
  await expect(move(navid, "Double")).toBeVisible();
  expect(await myCards(navid)).toEqual(named("4C 6S"));
  expect(await cardNames(dealerCards(navid))).toEqual(named("JS"));
  expect(await myChips(navid)).toBe(900);
  await expect(myFoot(navid)).toHaveText(/^10\s*Bet 100$/);

  // He doubles on 10: one card, and the bet is 200. His turn is over.
  await move(navid, "Double").click();
  await expect(myFoot(navid)).toHaveText(/^12\s*Bet 200 · doubled$/);
  expect(await myCards(navid)).toEqual(named("4C 6S 2D"));
  expect(await myChips(navid)).toBe(800);
  await expect(move(navid, "Hit")).toHaveCount(0);
  await expect(seatOf(mahsa, NAVID.name).locator(".playing-card")).toHaveCount(
    3,
  );

  // Mahsa takes a card on 15, and stands on 19.
  await expect(move(mahsa, "Hit")).toBeVisible();
  expect(await myCards(mahsa)).toEqual(named("QH 5C"));
  await move(mahsa, "Hit").click();
  await expect(myFoot(mahsa)).toContainText("19");
  expect(await myCards(mahsa)).toEqual(named("QH 5C 4D"));
  await move(mahsa, "Stand").click();

  // The dealer has 20: the double loses twice the bet.
  await expect(myOutcome(navid)).toHaveText("Lose −200");
  expect(await cardNames(dealerCards(navid))).toEqual(named("JS KS"));
  await expect(myFoot(navid)).toContainText("Bet 200 · doubled");
  expect(await myNet(navid)).toBe(-200);
  expect(await myChips(navid)).toBe(800);
  expect(await myChips(mahsa)).toBe(975);
  for (const page of [navid, mahsa]) {
    await expect(sheetRow(page, NAVID.name)).toHaveText(/^Navid\s*800\s*−200$/);
    await expect(sheetRow(page, MAHSA.name)).toHaveText(/^Mahsa\s*975\s*−50$/);
  }
  await expect(myLastRound(navid)).toHaveText(/^3\s*1\s*200\s*−200$/);
});

test("insurance: the dealer shows an ace and has a Blackjack", async () => {
  test.setTimeout(60_000);
  // Round 4 of the same table.
  await nextRound([navid, mahsa], 4);
  await placeBet(navid, 100);
  await placeBet(mahsa, 50);

  // The dealer shows an ace. Both are asked, at the same time.
  const take = navid.getByRole("button", { name: "Insurance · 50" });
  await expect(take).toBeVisible();
  await expect(nowLine(navid)).toContainText("Insurance?");
  await expect(
    cloth(navid).getByText(
      "The dealer shows an ace. Insurance costs 50, half your bet. It pays 2 to 1 if the dealer has a Blackjack.",
    ),
  ).toBeVisible();
  expect(await cardNames(dealerCards(navid))).toEqual(named("AS"));
  await expect(holeCard(navid)).toBeVisible();
  expect(await myCards(navid)).toEqual(named("2D TC"));
  expect(await myCards(mahsa)).toEqual(named("KH QS"));
  await expect(
    mahsa.getByRole("button", { name: "Insurance · 25" }),
  ).toBeVisible();
  expect(await myChips(navid)).toBe(700);

  // Navid takes it: 50 chips more are on the table. Mahsa sees it.
  await take.click();
  await expect(take).toBeHidden();
  expect(await myChips(navid)).toBe(650);
  await expect(seatOf(mahsa, NAVID.name)).toContainText("Insured");
  await expect(seatOf(navid, MAHSA.name)).toContainText("Deciding");
  // Mahsa says no. Then the dealer looks at the hidden card.
  await mahsa.getByRole("button", { name: "No insurance" }).click();

  // It is a Blackjack. The round is over at once: nobody plays a hand.
  for (const page of [navid, mahsa]) {
    await expect(holeCard(page)).toHaveCount(0);
    expect(await cardNames(dealerCards(page))).toEqual(named("AS QS"));
    await expect(move(page, "Stand")).toHaveCount(0);
  }
  // Navid loses his bet of 100, and the insurance pays 100: nothing lost.
  await expect(myOutcome(navid)).toHaveText("Lose −100");
  expect(await myNet(navid)).toBe(0);
  expect(await myChips(navid)).toBe(800);
  // Mahsa had 20 and no insurance: she loses her bet.
  await expect(myOutcome(mahsa)).toHaveText("Lose −50");
  expect(await myNet(mahsa)).toBe(-50);
  expect(await myChips(mahsa)).toBe(925);
  for (const page of [navid, mahsa]) {
    await expect(sheetRow(page, NAVID.name)).toHaveText(/^Navid\s*800\s*0$/);
    await expect(sheetRow(page, MAHSA.name)).toHaveText(/^Mahsa\s*925\s*−50$/);
  }
  await expect(myLastRound(navid)).toHaveText(/^4\s*1\s*100\s*0$/);
});

test("a split: two sixes become two hands, each with its own bet", async () => {
  test.setTimeout(60_000);
  // Round 5 of the same table. Mahsa sits out, so Navid plays alone.
  await nextRound([navid, mahsa], 5);
  await mahsa.getByRole("button", { name: "Sit out" }).click();
  await placeBet(navid, 100);
  await expect(nowLine(mahsa)).toContainText("You sit out this round");
  await expect(seatOf(navid, MAHSA.name)).toContainText("Sits out this round");
  await expect(myHands(mahsa)).toHaveCount(0);

  await expect(move(navid, "Split")).toBeVisible();
  expect(await myCards(navid)).toEqual(named("6D 6H"));
  expect(await cardNames(dealerCards(navid))).toEqual(named("4H"));
  expect(await myChips(navid)).toBe(700);

  // He splits: two hands, a card on each, and a second bet of 100.
  await move(navid, "Split").click();
  await expect(myHands(navid)).toHaveCount(2);
  expect(await myCards(navid, 0)).toEqual(named("6D 7D"));
  expect(await myCards(navid, 1)).toEqual(named("6H 4H"));
  await expect(myFoot(navid, 0)).toHaveText(/^13\s*Bet 100$/);
  await expect(myFoot(navid, 1)).toHaveText(/^10\s*Bet 100$/);
  expect(await myChips(navid)).toBe(600);
  // The first hand is in turn, and the second waits.
  await expect(nowLine(navid)).toContainText("Hand 1 of 2");
  await expect(myHands(navid).nth(0)).toHaveClass(/is-act/);
  await expect(myHands(navid).nth(1)).toHaveClass(/is-wait/);
  // Sixes are split once only here: the hands are not pairs.
  await expect(move(navid, "Split")).toHaveCount(0);
  // Mahsa sees both hands at his seat.
  await expect(
    seatOf(mahsa, NAVID.name).locator(".playing-card[aria-label]"),
  ).toHaveCount(4);

  // Hand 1: a card to 17, then he stands. Hand 2 is in turn.
  await move(navid, "Hit").click();
  await expect(myFoot(navid, 0)).toContainText("17");
  expect(await myCards(navid, 0)).toEqual(named("6D 7D 4C"));
  await move(navid, "Stand").click();
  await expect(nowLine(navid)).toContainText("Hand 2 of 2");
  await expect(myHands(navid).nth(1)).toHaveClass(/is-act/);
  // Hand 2: a card to 12, then he stands.
  await move(navid, "Hit").click();
  await expect(myFoot(navid, 1)).toContainText("12");
  expect(await myCards(navid, 1)).toEqual(named("6H 4H 2S"));
  await move(navid, "Stand").click();

  // The dealer has 17: the first hand is a push, the second loses.
  await expect(myOutcome(navid, 0)).toHaveText("Push 0");
  await expect(myOutcome(navid, 1)).toHaveText("Lose −100");
  expect(await cardNames(dealerCards(navid))).toEqual(named("4H 8C 5S"));
  expect(await myNet(navid)).toBe(-100);
  expect(await myChips(navid)).toBe(700);
  // Mahsa played no hand: her chips are the same.
  expect(await myChips(mahsa)).toBe(925);
  for (const page of [navid, mahsa]) {
    await expect(sheetRow(page, NAVID.name)).toHaveText(/^Navid\s*700\s*−100$/);
    await expect(sheetRow(page, MAHSA.name)).toHaveText(/^Mahsa\s*925$/);
  }
  // Two hands, 200 chips on the table in all.
  await expect(myLastRound(navid)).toHaveText(/^5\s*2\s*200\s*−100$/);

  // Both leave. With no person left, the table closes.
  for (const page of [mahsa, navid]) {
    await leaveTable(page);
    await expect(lobby(page)).toBeVisible();
  }
});

test("five people play a round at one table", async () => {
  test.setTimeout(2 * 60_000);
  const name = "21 with a full table";
  // The seats are taken in this order: it is the order of the cards.
  const people = [
    { page: navid, name: NAVID.name, bet: 10 },
    { page: mahsa, name: MAHSA.name, bet: 50 },
    { page: shahab, name: SHAHAB.name, bet: 100 },
    { page: ziba, name: ZIBA.name, bet: 100 },
    { page: hooman, name: HOOMAN.name, bet: 500 },
  ];
  await openTwentyOneTable(navid, name);
  for (const { page, name: who } of people.slice(1)) {
    await page
      .locator("article", { hasText: name })
      .getByRole("button", { name: "Sit down" })
      .click();
    await expect(cloth(page)).toBeVisible();
    await expect(seatOf(navid, who)).toBeVisible();
  }
  // Every seat is taken: nobody else can sit down.
  await expect(otherSeats(navid).getByText("Empty")).toHaveCount(0);
  await expect(otherSeats(navid)).toHaveCount(4);
  await navid.getByRole("button", { name: "Start the game" }).click();

  // All five bet, at the same time.
  await nextRound(
    people.map(({ page }) => page),
    1,
  );
  for (const { page, bet } of people) await placeBet(page, bet);

  // The cards go round the seats. Everyone sees all five hands.
  const dealt = ["QH 2D", "TH TH", "9C TS", "6S 5C", "AH 6H"];
  await expect(move(navid, "Stand")).toBeVisible();
  for (const [index, { page }] of people.entries()) {
    expect(await myCards(page)).toEqual(named(dealt[index]!));
    expect(await cardNames(dealerCards(page))).toEqual(named("9S"));
    for (const [other, { name: who }] of people.entries()) {
      if (other === index) continue;
      expect(await cardsOf(page, who)).toEqual(named(dealt[other]!));
    }
  }
  // An ace and a six is a soft hand: both totals show.
  await expect(myFoot(hooman)).toHaveText(/^7 or 17\s*Bet 500$/);

  // They play in the order of the seats. Only the person in turn has
  // the buttons.
  for (const [index, { page, name: who }] of people.entries()) {
    await expect(move(page, "Stand")).toBeVisible();
    for (const [other, { page: waiting }] of people.entries()) {
      if (other === index) continue;
      await expect(move(waiting, "Stand")).toHaveCount(0);
      await expect(nowLine(waiting)).toContainText(`${who}’s turn`);
    }
    if (page === ziba) {
      // Ziba has 11 and doubles: a ten.
      await move(ziba, "Double").click();
      await expect(myFoot(ziba)).toHaveText(/^21\s*Bet 200 · doubled$/);
      expect(await myCards(ziba)).toEqual(named("6S 5C TD"));
    } else {
      await move(page, "Stand").click();
    }
    await expect(move(page, "Stand")).toHaveCount(0);
  }

  // The dealer has 19. Each hand has its own end.
  const ends = [
    { out: "Lose −10", net: -10, chips: 990 },
    { out: "Win +50", net: 50, chips: 1050 },
    { out: "Push 0", net: 0, chips: 1000 },
    { out: "Win +200", net: 200, chips: 1200 },
    { out: "Lose −500", net: -500, chips: 500 },
  ];
  for (const [index, { page, name: who }] of people.entries()) {
    const end = ends[index]!;
    expect(await cardNames(dealerCards(page))).toEqual(named("9S KH"));
    await expect(dealer(page).locator(".t21-total")).toHaveText("19");
    await expect(myOutcome(page)).toHaveText(end.out);
    expect(await myNet(page)).toBe(end.net);
    expect(await myChips(page)).toBe(end.chips);
    await expect(myRow(page)).toContainText(who);
    // Every other page has the same end and the same chips for them.
    for (const [other, { page: watching }] of people.entries()) {
      if (other === index) continue;
      await expect(seatOf(watching, who).locator(".t21-out")).toHaveText(
        end.out,
      );
      expect(await chipsOf(watching, who)).toBe(end.chips);
    }
    // The sheet lists all five, with their chips and the round.
    for (const [other, { name: listed }] of people.entries()) {
      const { chips, net } = ends[other]!;
      const sign = net > 0 ? "\\+" : net < 0 ? "−" : "";
      await expect(sheetRow(page, listed)).toHaveText(
        new RegExp(`^${listed}\\s*${chips}\\s*${sign}${Math.abs(net)}$`),
      );
    }
  }

  // The next round asks all five again.
  await nextRound(
    people.map(({ page }) => page),
    2,
  );
  for (const { page } of [...people].reverse()) {
    await leaveTable(page);
    await expect(lobby(page)).toBeVisible();
  }
});
