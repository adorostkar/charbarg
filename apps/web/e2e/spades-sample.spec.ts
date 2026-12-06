import { expect, test } from "@playwright/test";
import { PHONE } from "./sizes.ts";
import { playSpadesUntil } from "./spades.ts";
import { cloth, handCards, result, turnLine } from "./table.ts";

/*
 * The sample pages of the Spades table. They need no server: the real
 * rules run in the browser, and bots play the other seats.
 */

test("the sample table plays on from the middle of a hand to the next bidding", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto("/sample/spades/play?lang=en");

  // The hand of the design: we won 3 of our 7, and I must follow hearts.
  await expect(
    page.getByRole("img", { name: "We: 3 tricks won, bid 7" }),
  ).toContainText("We3/7");
  await expect(turnLine(page)).toContainText("You must follow Hearts");
  await expect(
    cloth(page).getByRole("img", { name: "Spades are broken" }),
  ).toBeVisible();
  // Two taps: the first lifts the card, the second plays it.
  await page.getByRole("button", { name: "K Hearts" }).dblclick();
  await expect(page.locator('.hand button[aria-label="K Hearts"]')).toHaveCount(
    0,
  );

  // I play my cards, the bots play theirs, and the hand ends.
  const me = [{ page }] as const;
  await playSpadesUntil(me, () => result(page).isVisible());
  await expect(result(page).getByText("Hand 5")).toBeVisible();
  await expect(
    result(page).getByRole("rowheader", { name: "Tricks won" }),
  ).toBeVisible();

  // The next hand: new cards, and I bid when it is my turn. If my team
  // is far behind by now, my cards come face down and I look at them
  // first.
  await expect(result(page)).toBeHidden({ timeout: 10_000 });
  await expect(
    cloth(page).getByText(/^Bids$|^Your team is \d+ points behind$/),
  ).toBeVisible();
  await playSpadesUntil(me, async () =>
    /^You · Bid \d+$/.test(
      (await page.locator(".my-seat .seat__sub").textContent()) ?? "",
    ),
  );
  expect(problems).toEqual([]);
});

test("my own sample table starts a match with bots, on the phone and in Persian", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  const start = async () => {
    await page.getByRole("button", { name: "ربات‌ها بنشینند" }).click();
    await page.getByRole("button", { name: "شروع بازی" }).click();
    await expect(handCards(page)).toHaveCount(13);
    return handCards(page).evaluateAll((all) =>
      all.map((card) => card.getAttribute("aria-label")),
    );
  };
  await page.goto("/sample/spades/new?seed=e2e&lang=fa");
  const cards = await start();
  await expect(
    cloth(page).getByText("خوانده‌ها", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".layout.is-phone")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  // With the same seed the same cards come again.
  await page.reload();
  expect(await start()).toEqual(cards);
});
