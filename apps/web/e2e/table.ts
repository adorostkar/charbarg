import { expect, type Locator, type Page } from "@playwright/test";

/*
 * What the stories know about the table screen, and how a person plays
 * at it: with the controls of the page, one step at a time.
 */

/** The cloth of the table screen. */
export const cloth = (page: Page) => page.locator(".cloth");
/** The line beside my name: whose turn it is and what I must do. */
export const turnLine = (page: Page) => page.locator(".my-seat__now");
/** The layer over the cloth with the result of a hand or of the match. */
export const result = (page: Page) => page.locator(".result");
/** The cards of my hand. */
export const handCards = (page: Page) => page.locator(".hand button");
/** The cards I may play now. */
const playable = (page: Page) =>
  page.locator('.hand button[aria-disabled="false"]');

/**
 * Cards were dealt: nobody can play while the packets go out. Wait
 * until one of these people must play.
 */
export async function waitForATurn(pages: readonly Page[]): Promise<void> {
  await expect
    .poll(async () => {
      const lines = await Promise.all(
        pages.map((page) => turnLine(page).innerText()),
      );
      return lines.filter((line) => line.startsWith("Your turn")).length;
    })
    .toBe(1);
}

/**
 * Play a card of my hand, as a person does: the first tap lifts the
 * card and plays nothing, the second tap on it plays it.
 *
 * The only card I can play is lifted already, by the page: one tap
 * plays it. In a run with AUTO_PLAY=1 the page plays that card itself,
 * and the person only watches it go.
 */
export async function playCard(card: Locator): Promise<void> {
  // The cards of a hand overlap, in every layout of the hand. The
  // corner mark of a card always shows: a finger lands there.
  const mark = card.locator(".playing-card__index").first();
  if ((await card.getAttribute("aria-pressed")) === "true") {
    if (!process.env.AUTO_PLAY) await mark.click();
    return;
  }
  await mark.click();
  // It is lifted, and still in my hand.
  await expect(card).toHaveAttribute("aria-pressed", "true");
  await mark.click();
}

/**
 * Choose the trump, if the table asks this person for it. It waits until
 * the server took the choice. Returns `true` when the person chose.
 */
export async function chooseTrump(page: Page): Promise<boolean> {
  const suits = page.getByRole("group", { name: "Choose the trump" });
  if (!(await suits.isVisible())) return false;
  await suits.getByRole("button", { name: "Spades" }).click();
  await page.getByRole("button", { name: "Spades is trump" }).click();
  await expect(suits).toBeHidden();
  return true;
}

/**
 * Do what the table asks of this person now, if it asks anything: choose
 * the trump, or play the first card the rules allow. It waits until the
 * server took the step. Returns `true` when the person acted.
 */
export async function takeTurn(page: Page): Promise<boolean> {
  if (await chooseTrump(page)) return true;
  const card = playable(page).first();
  if (await card.isVisible()) {
    const name = await card.getAttribute("aria-label");
    await playCard(card);
    // The card leaves my hand when the server has played it.
    await expect(
      page.locator(`.hand button[aria-label="${name}"]`),
    ).toHaveCount(0);
    return true;
  }
  return false;
}

/**
 * The people at these pages play, each when it is their turn, until
 * `done` says so. Nobody plays faster than a person would.
 * `step` is what a person does on a turn: all of it, or one kind of step.
 */
export async function playUntil(
  pages: readonly Page[],
  done: () => Promise<boolean>,
  step: (page: Page) => Promise<boolean> = takeTurn,
): Promise<void> {
  while (!(await done())) {
    let acted = false;
    for (const page of pages) acted = (await step(page)) || acted;
    // Nothing to do: a bot plays, or a trick or a result is shown.
    if (!acted) await pages[0]!.waitForTimeout(200);
  }
}
