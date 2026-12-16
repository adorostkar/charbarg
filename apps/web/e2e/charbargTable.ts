import { expect, type Page } from "@playwright/test";
import { cloth } from "./table.ts";

/*
 * What the stories know about the Charbarg table, and how a person plays
 * at it: with the controls of the page, one step at a time.
 */

/** The cards that lie face up on the table. */
export const tableCards = (page: Page) =>
  cloth(page).locator(".cb-table .playing-card");
/** The deck in the corner: it says how many cards are left. */
export const deck = (page: Page) =>
  cloth(page).getByRole("img", { name: /left in the deck|^Last round/ });
/** The layer with the count at the end of a hand. */
export const count = (page: Page) =>
  page
    .locator(".result")
    .filter({ has: page.getByRole("heading", { name: "The count" }) });
/** The cards of my hand that I can choose now. */
const choosable = (page: Page) =>
  page.locator('.hand button[aria-disabled="false"]');
/** The names of the cards I hold, as the page says them: "4 Clubs". */
export const handNames = (page: Page) =>
  page
    .locator(".hand button")
    .evaluateAll((cards) =>
      cards.map((card) => card.getAttribute("aria-label") ?? ""),
    );

/** A card as the server names it, from its name on the page: "4C". */
export function cardCode(name: string): string {
  const [rank = "", suit = ""] = name.split(" ");
  return (rank === "10" ? "T" : rank) + suit.charAt(0);
}

/**
 * Play a card, if it is the turn of this person: choose the first card
 * of the hand (or the last), then press the button that takes cards
 * with it or puts it on the table. It waits until the server took the step. Returns
 * `true` when the person played.
 */
export async function takeTurn(
  page: Page,
  how: {
    /** Play the last card of the hand, not the first. */
    last?: boolean;
    /** Say "per shodam" with the card, if the page offers it for it. */
    sayPerShodam?: boolean;
  } = {},
): Promise<boolean> {
  const cards = choosable(page);
  const card = how.last ? cards.last() : cards.first();
  if (!(await card.isVisible())) return false;
  const name = await card.getAttribute("aria-label");
  // The last card of a hand, with nothing to choose, is chosen already,
  // by the page. In a run with AUTO_PLAY=1 the page plays it itself, and
  // the person only watches it go.
  const chosenByPage = (await card.getAttribute("aria-pressed")) === "true";
  if (chosenByPage && process.env.AUTO_PLAY) {
    await expect(
      page.locator(`.hand button[aria-label="${name}"]`),
    ).toHaveCount(0);
    return true;
  }
  // A second tap on a chosen card may play it: this person uses the
  // button.
  if (!chosenByPage) await card.click();
  const main = page.locator(".cb-ctl__row .btn--main");
  await expect(main).toBeVisible();
  // A card that captures in more ways than one: the page chooses none,
  // and the main button waits. This person takes the first way.
  const ways = page.locator(".cb-ctl__ways button");
  if (
    (await ways.count()) > 0 &&
    (await page.locator('.cb-ctl__ways [aria-pressed="true"]').count()) === 0
  ) {
    await ways.first().click();
  }
  const say = page.getByRole("button", {
    name: "Say per shodam",
    exact: true,
  });
  if (how.sayPerShodam && (await say.isVisible())) {
    // One tap on the switch stops nothing. It says what it does.
    await say.click();
    await expect(say).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByText(
        "The hand stops and the points are counted. The side with the most points wins the match.",
      ),
    ).toBeVisible();
    await expect(main).toHaveText(/ and say per shodam$/);
  }
  await main.click();
  // The card leaves my hand when the server has played it.
  await expect(page.locator(`.hand button[aria-label="${name}"]`)).toHaveCount(
    0,
  );
  return true;
}

/**
 * Play a card with two taps on it, and no button: the first card of the
 * hand that leaves nothing to choose (it takes cards in one way, or
 * none, and "per shodam" cannot be said with it). Returns the name of
 * the card, or `null` when the hand has no such card.
 */
export async function playBySecondTap(page: Page): Promise<string | null> {
  const cards = choosable(page);
  const main = page.locator(".cb-ctl__row .btn--main");
  for (let i = 0; i < (await cards.count()); i++) {
    const card = cards.nth(i);
    const name = await card.getAttribute("aria-label");
    await card.click();
    await expect(card).toHaveAttribute("aria-pressed", "true");
    await expect(main).toBeVisible();
    const choices = page.locator(".cb-ctl__ways button, .cb-ctl__say");
    if ((await choices.count()) > 0) continue;
    // The first tap played nothing: the card is still in my hand.
    await expect(
      page.locator(`.hand button[aria-label="${name}"]`),
    ).toHaveCount(1);
    await card.click();
    await expect(
      page.locator(`.hand button[aria-label="${name}"]`),
    ).toHaveCount(0);
    return name;
  }
  return null;
}

/**
 * The people at these pages play, each when it is their turn, until
 * `done` says so. Nobody plays faster than a person would.
 */
export async function playUntil(
  pages: readonly Page[],
  done: () => Promise<boolean>,
): Promise<void> {
  while (!(await done())) {
    let acted = false;
    for (const page of pages) acted = (await takeTurn(page)) || acted;
    // Nothing to do: a bot plays, or a capture or the count is shown.
    if (!acted) await pages[0]!.waitForTimeout(200);
  }
}

/** Open a Charbarg table with the new-table form of the lobby. */
export async function openCharbargTable(
  page: Page,
  name: string,
  seats: 2 | 3 | 4,
  bots: boolean,
  /** A turn timer of 20 seconds. Without it the table has no timer. */
  timer = false,
): Promise<void> {
  await page.getByRole("button", { name: "New table" }).click();
  const form = page.getByRole("dialog", { name: "New table" });
  await form.getByRole("button", { name: "Charbarg", exact: true }).click();
  await form
    .getByRole("group", { name: "Players" })
    .getByRole("button", { name: String(seats), exact: true })
    .click();
  await form.getByLabel("Table name").fill(name);
  await form
    .getByRole("button", { name: bots ? "Bots may fill them" : "People only" })
    .click();
  if (timer) {
    await form.getByRole("button", { name: "20 seconds a turn" }).click();
  }
  await form.getByRole("button", { name: "Open the table" }).click();
  await expect(cloth(page).getByText("Before the game")).toBeVisible();
}

/** Sit down at a table of the lobby, by its name. */
export async function sitDownAt(page: Page, name: string): Promise<void> {
  await page
    .locator("article", { hasText: name })
    .getByRole("button", { name: "Sit down" })
    .click();
  await expect(cloth(page)).toBeVisible();
}

/** Leave the table for good, with the question of the page. */
export async function leaveTable(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Leave the table" }).click();
  await page
    .getByRole("dialog", { name: "Leave the table?" })
    .getByRole("button", { name: "Leave the table" })
    .click();
}
