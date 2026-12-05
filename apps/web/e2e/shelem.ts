import { expect, type Page } from "@playwright/test";

/*
 * How a person plays at the Shelem table: with the controls of the page,
 * one step at a time.
 */

/**
 * The cards I can choose while I put 4 down. Only then a card of my
 * hand says if it is chosen.
 */
export const pickCards = (page: Page) =>
  page.locator(".hand .playing-card[aria-pressed]");
/** The button that sends my bid in points: "Bid 120". */
const bidButton = (page: Page) =>
  page.getByRole("button", { name: /^Bid \d+$/ });
const passButton = (page: Page) =>
  page.getByRole("button", { name: "Pass", exact: true });
const putDownButton = (page: Page) =>
  page.getByRole("button", { name: "Put these 4 down" });
/** The cards I may play now. */
const playable = (page: Page) =>
  page.locator('.hand button[aria-disabled="false"]');

/** How a person calls: `bid` always makes the lowest bid, `pass` passes. */
export type Calling = "bid" | "pass";

/** Choose the first cards of my hand until 4 are chosen. */
export async function chooseFour(page: Page): Promise<void> {
  const chosen = page.locator('.hand .playing-card[aria-pressed="true"]');
  for (let at = 0; (await chosen.count()) < 4; at++) {
    await pickCards(page).nth(at).click();
  }
}

/**
 * Make my call, if the table asks for it: the lowest bid, or a pass.
 * Returns `true` when the person called.
 */
export async function callIfAsked(
  page: Page,
  calling: Calling,
): Promise<boolean> {
  if (!(await passButton(page).isVisible())) return false;
  // A person who must bid cannot pass. After a bid of 165 only the two
  // special bids are left: then even the bidder passes.
  const mayPass =
    (await passButton(page).getAttribute("aria-disabled")) !== "true";
  const mayBid = await bidButton(page).isVisible();
  const button =
    mayBid && (calling === "bid" || !mayPass)
      ? bidButton(page)
      : passButton(page);
  await button.click();
  // My call is made when the controls are gone.
  await expect(passButton(page)).toBeHidden();
  return true;
}

/**
 * Do what the table asks of this person now, if it asks anything: make a
 * call, put 4 cards down, or play the first card the rules allow. It
 * waits until the server took the step. Returns `true` when the person
 * acted.
 */
export async function takeShelemTurn(
  page: Page,
  calling: Calling,
): Promise<boolean> {
  if (await callIfAsked(page, calling)) return true;
  if (await putDownButton(page).isVisible()) {
    await chooseFour(page);
    await putDownButton(page).click();
    await expect(putDownButton(page)).toBeHidden();
    return true;
  }
  const card = playable(page).first();
  if (await card.isVisible()) {
    const name = await card.getAttribute("aria-label");
    await card.click();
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
 * `turn` is what one person does in a turn: all of it, or only a call.
 */
export async function playShelemUntil(
  players: readonly { page: Page; calling: Calling }[],
  done: () => Promise<boolean>,
  turn: typeof takeShelemTurn = takeShelemTurn,
): Promise<void> {
  while (!(await done())) {
    let acted = false;
    for (const { page, calling } of players) {
      acted = (await turn(page, calling)) || acted;
    }
    // Nothing to do: a bot plays, or a trick or a result is shown.
    if (!acted) await players[0]!.page.waitForTimeout(200);
  }
}
