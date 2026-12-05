import { expect, type Page } from "@playwright/test";
import { cloth } from "./table.ts";

/*
 * What the stories know about the 21 table, and how a person plays at
 * it: with the controls of the page, one step at a time.
 */

/** The line that says what happens now. */
export const nowLine = (page: Page) => cloth(page).locator(".t21-now");
/** My own row: my name, my chips, and what the round gave me. */
export const myRow = (page: Page) => cloth(page).locator(".t21-me");
/** My hands, one column for each. */
export const myHands = (page: Page) => cloth(page).locator(".t21-col");
/** The seats of the other players. */
export const otherSeats = (page: Page) => cloth(page).locator(".t21-seat");
/** The dealer, with the cards that are face up. */
export const dealer = (page: Page) => cloth(page).locator(".t21-dealer");
export const dealerCards = (page: Page) =>
  dealer(page).locator(".playing-card[aria-label]");
/** The card of the dealer that lies face down. */
export const holeCard = (page: Page) =>
  dealer(page).getByRole("img", { name: "one card face down" });
/** The names of cards, as the page says them. */
export const cardNames = (cards: ReturnType<typeof dealerCards>) =>
  cards.evaluateAll((all) =>
    all.map((card) => card.getAttribute("aria-label") ?? ""),
  );

/** The round on the score line: 3 for "Round 3". */
export async function roundNumber(page: Page): Promise<number> {
  const text = await page
    .locator(".score-line")
    .getByText(/^Round \d+$/)
    .innerText();
  return Number(text.replace(/\D/g, ""));
}

/** My chips, from my own row: 950 for "950 chips". */
export async function myChips(page: Page): Promise<number> {
  const text = await myRow(page)
    .getByText(/^\d+ chips$/)
    .innerText();
  return Number(text.replace(/\D/g, ""));
}

/** The chips of another player, as this page shows them at their seat. */
export async function chipsOf(page: Page, name: string): Promise<number> {
  const text = await otherSeats(page)
    .filter({ hasText: name })
    // The chips are the span right under the name: the speaker mark of
    // a table with voice has spans of its own.
    .locator(".t21-name > span")
    .innerText();
  return Number(text);
}

/** What the round gave me: 100 for "This round: +100", -40 for "−40". */
export async function myNet(page: Page): Promise<number> {
  const text = await myRow(page)
    .getByText(/^This round:/)
    .innerText();
  return Number(text.replace("This round:", "").trim().replace("−", "-"));
}

/** The round is over on this page: the next one is counted down. */
export const roundOver = (page: Page) =>
  nowLine(page)
    .getByText(/^(Next round in|The next round starts|You ran out of chips)/)
    .isVisible();

/**
 * Place a bet, when the table asks for it. The bet must be one of the
 * amounts that one tap chooses: 10, 50, 100 or 500. It waits until the
 * server took the bet.
 */
export async function placeBet(page: Page, bet: number): Promise<void> {
  const quick = page
    .locator(".t21-quick")
    .getByRole("button", { name: String(bet), exact: true });
  await quick.click({ timeout: 10_000 });
  await page.getByRole("button", { name: `Bet ${bet}`, exact: true }).click();
  await expect(page.getByRole("button", { name: /^Bet \d+$/ })).toBeHidden();
}

/** The names of cards as the page says them: "QH 6S" is Q Hearts, 6 Spades. */
export function named(cards: string): string[] {
  const suits = { C: "Clubs", D: "Diamonds", H: "Hearts", S: "Spades" };
  return cards.split(" ").map((card) => {
    const rank = card.slice(0, -1);
    const suit = suits[card.slice(-1) as keyof typeof suits];
    return `${rank === "T" ? "10" : rank} ${suit}`;
  });
}

/** The cards of one of my hands, by its place: 0 for the first. */
export const myCards = (page: Page, hand = 0) =>
  cardNames(myHands(page).nth(hand).locator(".playing-card[aria-label]"));

/** The cards another player holds, as this page shows them. */
export const cardsOf = (page: Page, name: string) =>
  cardNames(
    otherSeats(page)
      .filter({ hasText: name })
      .locator(".playing-card[aria-label]"),
  );

/** One of my buttons of a turn. A click on it waits for nothing. */
export const move = (page: Page, name: "Hit" | "Stand" | "Double" | "Split") =>
  page.getByRole("button", { name, exact: true });

/** The score sheet: its first table has the players, its second my rounds. */
export const sheetOfPlayers = (page: Page) =>
  page.locator(".score-box table").first();
export const sheetOfMyRounds = (page: Page) =>
  page.locator(".score-box table").nth(1);

/** Leave the table for good, with the question of the page. */
export async function leaveTable(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Leave the table" }).first().click();
  await page
    .getByRole("dialog", { name: "Leave the table?" })
    .getByRole("button", { name: "Leave the table" })
    .click();
}

/**
 * Do what the table asks of this person now, if it asks anything: bet
 * `bet` chips, say no to insurance, or stand. It waits until the server
 * took the step. Returns what the person did.
 */
export async function takeTurn(
  page: Page,
  bet: number,
): Promise<"bet" | "insurance" | "stand" | null> {
  const place = page.getByRole("button", { name: /^Bet \d+$/ });
  if (await place.isVisible()) {
    await placeBet(page, bet);
    return "bet";
  }
  const no = page.getByRole("button", { name: "No insurance" });
  if (await no.isVisible()) {
    await no.click();
    await expect(no).toBeHidden();
    return "insurance";
  }
  const stand = page.getByRole("button", { name: "Stand", exact: true });
  if (await stand.isVisible()) {
    await stand.click();
    await expect(stand).toBeHidden();
    return "stand";
  }
  return null;
}

/**
 * The people at these pages play, each when the table asks them, until
 * `done` says so. `bets[i]` is the bet of the person at `pages[i]`: 10,
 * 50, 100 or 500.
 */
export async function playUntil(
  pages: readonly Page[],
  bets: readonly number[],
  done: () => Promise<boolean>,
): Promise<void> {
  while (!(await done())) {
    let acted = false;
    for (const [index, page] of pages.entries()) {
      acted = (await takeTurn(page, bets[index] ?? 10)) !== null || acted;
    }
    // Nothing to do: the dealer plays, or the next round is on its way.
    if (!acted) await pages[0]!.waitForTimeout(200);
  }
}

/** Open a 21 table with the new-table form of the lobby. */
export async function openTwentyOneTable(
  page: Page,
  name: string,
  /** A turn timer of 20 seconds. Without it the table has no timer. */
  timer = false,
): Promise<void> {
  await page.getByRole("button", { name: "New table" }).click();
  const form = page.getByRole("dialog", { name: "New table" });
  await form.getByRole("button", { name: "21", exact: true }).click();
  // 21 asks for no bots and no stake.
  await expect(form.getByText("Empty seats")).toHaveCount(0);
  await expect(form.getByText(/^21 is played for fun/)).toBeVisible();
  await form.getByLabel("Table name").fill(name);
  if (timer) {
    await form.getByRole("button", { name: "20 seconds a turn" }).click();
  }
  await form.getByRole("button", { name: "Open the table" }).click();
  await expect(nowLine(page)).toContainText("Before the game");
}
