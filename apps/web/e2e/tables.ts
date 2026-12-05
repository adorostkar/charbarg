import { expect, type Page } from "@playwright/test";
import { lobby } from "./people.ts";
import { cloth } from "./table.ts";

/*
 * What the stories of Shelem and Spades do around a table: open one
 * with the form, sit down from the lobby, leave.
 */

/** Open a table with the form of the lobby. The person is its host. */
export async function openTable(
  page: Page,
  table: { game: "Shelem" | "Spades"; name: string },
  terms: { bots?: boolean; timer?: boolean } = {},
): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "New table" }).click();
  const form = page.getByRole("dialog", { name: "New table" });
  await form.getByRole("button", { name: table.game, exact: true }).click();
  await form.getByLabel("Table name").fill(table.name);
  await form
    .getByRole("button", {
      name: terms.bots === false ? "People only" : "Bots may fill them",
    })
    .click();
  if (terms.timer) {
    await form.getByRole("button", { name: "20 seconds a turn" }).click();
  }
  await form.getByRole("button", { name: "Open the table" }).click();
  await expect(cloth(page).getByText("Before the game")).toBeVisible();
}

/** Sit down at a table from its row in the lobby. */
export async function sitDown(page: Page, tableName: string): Promise<void> {
  await page.goto("/");
  await page
    .locator("article", { hasText: tableName })
    .getByRole("button", { name: "Sit down" })
    .click();
  await expect(page.locator(".cloth")).toBeVisible();
}

/**
 * Leave the table with the button of the page, and say yes to the
 * question. `means` is the heading of the question: what leaving means
 * now. Without it the story does not care. The person lands in the
 * lobby.
 */
export async function leaveTable(page: Page, means?: string): Promise<void> {
  await page.getByRole("button", { name: "Leave the table" }).click();
  const question = page.getByRole("dialog", { name: "Leave the table?" });
  if (means) await expect(question.getByText(means)).toBeVisible();
  await question.getByRole("button", { name: "Leave the table" }).click();
  await expect(lobby(page)).toBeVisible();
}

/**
 * The end of a story: these people give up their seats, so that they
 * can sit at the table of the next story. A person sits at one table.
 */
export async function leaveAll(pages: readonly Page[]): Promise<void> {
  for (const page of pages) await leaveTable(page);
}
