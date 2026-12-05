import { expect, test, type Page } from "@playwright/test";
import { DESKTOP, PHONE } from "./sizes.ts";

/*
 * The poker table with sample data. These pages need no server: the
 * rules of the engine run in the browser, and bots play the other seats.
 */

const cloth = (page: Page) => page.locator(".poker-cloth");
const now = (page: Page) => cloth(page).locator(".pk-now").first();

/** Problems the page reports while a story runs. */
function problemsOf(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  return problems;
}

for (const moment of [
  "play",
  "nine",
  "show",
  "sit",
  "omaha",
  "draw",
  "late",
  "lost",
  "stopped",
  "failed",
]) {
  test(`the moment "${moment}" fits the window and the cloth, in both languages`, async ({
    page,
  }) => {
    for (const size of [PHONE, DESKTOP]) {
      for (const lang of ["en", "fa"]) {
        await page.setViewportSize(size);
        await page.goto(`/sample/poker/moments/${moment}?lang=${lang}`);
        await expect(cloth(page)).toBeVisible();
        const fits = await page.evaluate(() => {
          const felt = document.querySelector(".poker-cloth")!;
          return {
            page: document.documentElement.scrollHeight <= window.innerHeight,
            cloth: felt.scrollHeight <= felt.clientHeight + 1,
            width: felt.scrollWidth <= felt.clientWidth + 1,
          };
        });
        expect(fits, `${size.width} px wide, ${lang}`).toEqual({
          page: true,
          cloth: true,
          width: true,
        });
      }
    }
  });
}

/** Do what the table asks of me now, if it asks anything. */
async function takeTurn(page: Page): Promise<boolean> {
  for (const name of ["Keep all 5", "Check", /^Call /, /^Buy in again/]) {
    const button = cloth(page).getByRole("button", { name, exact: true });
    if (await button.isVisible()) {
      await button.click();
      return true;
    }
  }
  return false;
}

for (const variant of ["holdem", "omaha", "five-card-draw"]) {
  test(`two hands of ${variant} play at the sample table`, async ({ page }) => {
    test.setTimeout(120_000);
    const problems = problemsOf(page);
    await page.goto(`/sample/poker/${variant}?lang=en&seed=sample-check`);
    await expect(cloth(page).getByText("Before the game")).toBeVisible();
    const line = page.locator(".score-line");
    await expect(line).toContainText("Hand 1");

    // I am the host: I seat a bot on the empty seat, then I start.
    await cloth(page).getByRole("button", { name: "Seat a bot here" }).click();
    await expect(cloth(page).getByText("Bot", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Start the first hand" }).click();
    await expect(cloth(page).getByText("Before the game")).toBeHidden();
    await expect(cloth(page).getByText("Pot")).toBeVisible();

    // I check or call until the third hand is on the cloth.
    while (!(await line.innerText()).includes("Hand 3")) {
      if (!(await takeTurn(page))) await page.waitForTimeout(200);
    }
    await expect(now(page)).not.toBeEmpty();

    // The sheet in the side box has the two hands, and it adds up to zero.
    const sheet = page.locator(".score-box .pk-sheet");
    await expect(sheet.getByText("Last hands")).toBeVisible();
    const rows = sheet.locator("table").first().locator("tbody tr");
    const nets = await rows.locator("td:last-child").allInnerTexts();
    const total = nets
      .map((text) => Number(text.replace("−", "-").replace(/[^\d.-]/g, "")))
      .reduce((sum, net) => sum + net, 0);
    expect(nets.length).toBeGreaterThanOrEqual(5);
    expect(total).toBe(0);
    expect(problems).toEqual([]);
  });
}
