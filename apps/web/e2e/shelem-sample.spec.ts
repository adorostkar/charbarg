import { expect, test } from "@playwright/test";
import { playShelemUntil } from "./shelem.ts";
import { PHONE } from "./sizes.ts";
import { cloth, handCards, result, turnLine } from "./table.ts";

/*
 * The sample pages of the Shelem table. They need no server: the real
 * rules run in the browser, and bots play the other seats.
 */

test("the sample table plays on from the middle of a hand to the next bidding", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto("/sample/shelem/play?lang=en");

  // The hand of the design: we made 60 of our 120, and I must follow clubs.
  await expect(
    page.getByRole("img", { name: "We: 60 points in this hand" }),
  ).toHaveText("We60/120");
  await expect(turnLine(page)).toContainText("You must follow Clubs");
  await expect(cloth(page).getByText("This trick: 25 points")).toBeVisible();
  // Two taps: the first lifts the card, the second plays it.
  await page.getByRole("button", { name: "K Clubs" }).dblclick();
  await expect(turnLine(page)).toContainText("Kaveh takes the trick");
  await expect(
    page.getByRole("img", { name: "We: 85 points in this hand" }),
  ).toBeVisible();

  // I play my cards, the bots play theirs, and the hand ends.
  const me = [{ page, calling: "bid" }] as const;
  await playShelemUntil(me, () => result(page).isVisible());
  await expect(result(page).getByText("Hand 6")).toBeVisible();
  await expect(
    result(page).getByText("You bid 120 · Trump: Hearts"),
  ).toBeVisible();

  // The next hand: new cards, and I call when it is my turn.
  await expect(result(page)).toBeHidden({ timeout: 10_000 });
  await expect(cloth(page).getByText("Bidding")).toBeVisible();
  await expect(handCards(page)).toHaveCount(12);
  await playShelemUntil(me, async () =>
    (await cloth(page).locator(".calls td").allTextContents()).some((call) =>
      /^\d+$/.test(call),
    ),
  );
  expect(problems).toEqual([]);
});

test("my own sample table starts a match with bots, on the phone and in Persian", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await page.goto("/sample/shelem/new?seed=e2e&lang=fa");
  await page.getByRole("button", { name: "ربات‌ها بنشینند" }).click();
  await page.getByRole("button", { name: "شروع بازی" }).click();
  await expect(cloth(page).getByText("خواندن", { exact: true })).toBeVisible();
  await expect(handCards(page)).toHaveCount(12);
  await expect(page.locator(".layout.is-phone")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  // With the same seed the same cards come again.
  const cards = await handCards(page).evaluateAll((all) =>
    all.map((card) => card.getAttribute("aria-label")),
  );
  await page.reload();
  await page.getByRole("button", { name: "ربات‌ها بنشینند" }).click();
  await page.getByRole("button", { name: "شروع بازی" }).click();
  await expect(handCards(page)).toHaveCount(12);
  expect(
    await handCards(page).evaluateAll((all) =>
      all.map((card) => card.getAttribute("aria-label")),
    ),
  ).toEqual(cards);
});
