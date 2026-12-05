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
 * of the hand, then press the button that takes cards with it or puts
 * it on the table. It waits until the server took the step. Returns
 * `true` when the person played.
 */
export async function takeTurn(page: Page): Promise<boolean> {
  const card = choosable(page).first();
  if (!(await card.isVisible())) return false;
  const name = await card.getAttribute("aria-label");
  // A tap on a card that is chosen already would put it back.
  if ((await card.getAttribute("aria-pressed")) !== "true") await card.click();
  await page.locator(".cb-ctl__row button").click();
  // The card leaves my hand when the server has played it.
  await expect(page.locator(`.hand button[aria-label="${name}"]`)).toHaveCount(
    0,
  );
  return true;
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
