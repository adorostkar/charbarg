import { spadesSimpleBid, type Card } from "@charbarg/engine";
import { expect, type Page } from "@playwright/test";
import { playCard } from "./table.ts";

/*
 * How a person plays at the Spades table: with the controls of the page,
 * one step at a time.
 */

/** The button that sends my bid in tricks: "Bid 4". */
const bidButton = (page: Page) =>
  page.getByRole("button", { name: /^Bid \d+$/ });
const nilButton = (page: Page) =>
  page.getByRole("button", { name: "Nil", exact: true });
const lookButton = (page: Page) =>
  page.getByRole("button", { name: "Look at my cards" });
const blindNilButton = (page: Page) =>
  page.getByRole("button", { name: "Blind Nil", exact: true });
/** The cards I may play now. */
const playable = (page: Page) =>
  page.locator('.hand button[aria-disabled="false"]');

/**
 * How a person bids. With nothing set they bid the careful count of
 * their own hand, as the rules of the game count it. The page gives no
 * such number: its controls start at the lowest bid. So the person of a
 * story counts the cards they see, and the stories that know their
 * cards before keep their results.
 * - `nil`: they bid Nil when they see their cards.
 * - `blindNil`: they bid Blind Nil when the table offers it.
 * - `tricks`: they bid this number of tricks.
 */
export interface Bidding {
  nil?: boolean;
  blindNil?: boolean;
  tricks?: number;
}

/** The cards of my hand, as the page shows them: "10 Clubs" is `TC`. */
async function myHand(page: Page): Promise<Card[]> {
  const names = await page
    .locator(".hand button")
    .evaluateAll((cards) =>
      cards.map((card) => card.getAttribute("aria-label")),
    );
  return names.map((name) => {
    const [rank, suit] = (name ?? "").split(" ");
    return `${rank === "10" ? "T" : rank}${suit![0]}` as Card;
  });
}

/** Bring the number of my bid to `tricks` with the two step buttons. */
async function stepTo(page: Page, tricks: number): Promise<void> {
  const shown = async () =>
    Number(/\d+/.exec((await bidButton(page).textContent()) ?? "")?.[0]);
  for (let now = await shown(); now !== tricks; now = await shown()) {
    await page
      .getByRole("button", { name: now < tricks ? "One more" : "One less" })
      .click();
  }
}

/** What a person did in a turn. */
export type Step = "look" | "blindNil" | "nil" | "bid" | "card";

/**
 * Do what the table asks of this person now, if it asks anything: look
 * at the cards or bid Blind Nil, make a bid, or play the first card the
 * rules allow. It waits until the server took the step. Returns what the
 * person did, or `null` when the table asked nothing.
 */
export async function takeSpadesTurn(
  page: Page,
  bidding: Bidding = {},
): Promise<Step | null> {
  if (await lookButton(page).isVisible()) {
    await (bidding.blindNil ? blindNilButton(page) : lookButton(page)).click();
    await expect(lookButton(page)).toBeHidden();
    return bidding.blindNil ? "blindNil" : "look";
  }
  if (await bidButton(page).isVisible()) {
    if (!bidding.nil) {
      await stepTo(page, bidding.tricks ?? spadesSimpleBid(await myHand(page)));
    }
    await (bidding.nil ? nilButton(page) : bidButton(page)).click();
    await expect(bidButton(page)).toBeHidden();
    return bidding.nil ? "nil" : "bid";
  }
  const card = playable(page).first();
  if (await card.isVisible()) {
    const name = await card.getAttribute("aria-label");
    await playCard(card);
    // The card leaves my hand when the server has played it.
    await expect(
      page.locator(`.hand button[aria-label="${name}"]`),
    ).toHaveCount(0);
    return "card";
  }
  return null;
}

/**
 * The people at these pages play, each when it is their turn, until
 * `done` says so. Nobody plays faster than a person would.
 * Returns how many times each step was taken.
 */
export async function playSpadesUntil(
  players: readonly { page: Page; bidding?: Bidding }[],
  done: () => Promise<boolean>,
): Promise<Record<Step, number>> {
  const taken = { look: 0, blindNil: 0, nil: 0, bid: 0, card: 0 };
  while (!(await done())) {
    let acted = false;
    for (const { page, bidding } of players) {
      const step = await takeSpadesTurn(page, bidding);
      if (step) taken[step] += 1;
      acted = step !== null || acted;
    }
    // Nothing to do: a bot plays, or a trick or a result is shown.
    if (!acted) await players[0]!.page.waitForTimeout(200);
  }
  return taken;
}
