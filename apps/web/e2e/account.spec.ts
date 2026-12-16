import { expect, test, type Page } from "@playwright/test";
import {
  adminPage,
  claimName,
  lobby,
  newMember,
  newPerson,
  signIn,
  type Person,
} from "./people.ts";
import { cloth } from "./table.ts";

/*
 * "My account" on the real server: a person changes their name, and it
 * shows at once at an open table and in the lobby. Then they change
 * their password: the old one fails, the new one works, and a second
 * browser of theirs is signed out. Last, "Sign out everywhere else".
 *
 * Zari has two browsers: one at her table, one on the account page.
 */
const ZARI: Person = {
  email: "account-zari@e2e.test",
  name: "Zari",
  password: "zari-password-1",
};
const NEW_NAME = "Zarin";
const NEW_PASSWORD = "zari-password-2";
const KIMIA: Person = {
  email: "account-kimia@e2e.test",
  name: "Kimia",
  password: "kimia-password-1",
};
const TABLE = "A table for a new name";

/** Open "My account" from the account sheet of the top bar. */
async function openAccount(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: `Your account: ${name}` }).click();
  await page
    .getByRole("dialog", { name: "Your account" })
    .getByRole("link", { name: "My account" })
    .click();
  await expect(page.getByRole("heading", { name: "My account" })).toBeVisible();
}

test("a person changes their name and their password, and signs out their other devices", async ({
  browser,
}) => {
  test.setTimeout(2 * 60_000);
  const admin = await adminPage(browser);
  const atTable = await newMember(browser, admin, ZARI);
  const kimia = await newMember(browser, admin, KIMIA);

  // Zari opens a table. Kimia sees it in the lobby.
  await atTable.getByRole("button", { name: "New table" }).click();
  const form = atTable.getByRole("dialog", { name: "New table" });
  await form.getByLabel("Table name").fill(TABLE);
  await form.getByRole("button", { name: "Open the table" }).click();
  await expect(atTable.getByRole("heading", { name: TABLE })).toBeVisible();
  const row = (page: Page) => page.locator("article", { hasText: TABLE });
  await expect(row(kimia).getByText(`Host: ${ZARI.name}`)).toBeVisible();

  // Kimia's second browser watches the table, to see the name there.
  const watching = await newPerson(browser);
  await signIn(watching, KIMIA.email, KIMIA.password);
  await expect(lobby(watching)).toBeVisible();
  await watching.goto(atTable.url());
  await expect(
    cloth(watching).getByText(ZARI.name, { exact: true }),
  ).toBeVisible();

  // Zari's second browser: the account page.
  const onAccount = await newPerson(browser);
  await signIn(onAccount, ZARI.email, ZARI.password);
  await expect(lobby(onAccount)).toBeVisible();
  await openAccount(onAccount, ZARI.name);
  await expect(onAccount.getByText(ZARI.email)).toBeVisible();
  await expect(
    onAccount.getByText("You are signed in on 1 other device."),
  ).toBeVisible();

  // ---- The name. A name another person has is refused at the box.
  const name = onAccount.getByLabel("Your name");
  await name.fill(KIMIA.name.toUpperCase());
  await onAccount.getByRole("button", { name: "Change name" }).click();
  await expect(onAccount.getByRole("alert")).toHaveText("This name is taken.");
  await name.fill(claimName("Zarin"));
  await onAccount.getByRole("button", { name: "Change name" }).click();
  await expect(onAccount.getByText("Your name is changed.")).toBeVisible();
  await expect(
    onAccount.getByRole("button", { name: `Your account: ${NEW_NAME}` }),
  ).toBeVisible();

  // The new name shows at once at the open table, for a person who
  // watches it, and in the lobby. Nobody loaded a page again.
  await expect(
    cloth(watching).getByText(NEW_NAME, { exact: true }),
  ).toBeVisible();
  await expect(
    cloth(watching).getByText(ZARI.name, { exact: true }),
  ).toHaveCount(0);
  await expect(
    row(kimia).getByText(`Host: ${NEW_NAME}`, { exact: true }),
  ).toBeVisible();
  await expect(
    row(kimia).getByText(`Host: ${ZARI.name}`, { exact: true }),
  ).toHaveCount(0);

  // ---- The password. A wrong current password is refused at its box,
  // and Zari stays signed in.
  await onAccount.getByLabel("Current password").fill("not the password");
  await onAccount.getByLabel("New password").fill(NEW_PASSWORD);
  await onAccount.getByRole("button", { name: "Change password" }).click();
  await expect(onAccount.getByRole("alert")).toHaveText(
    "The current password is not right.",
  );
  await onAccount.getByLabel("Current password").fill(ZARI.password);
  await onAccount.getByRole("button", { name: "Change password" }).click();
  await expect(
    onAccount.getByText(
      "Your password is changed. Your other devices are signed out.",
    ),
  ).toBeVisible();
  await expect(
    onAccount.getByText("You are signed in only here."),
  ).toBeVisible();

  // Her other browser, at the table, is signed out by it. The old
  // password fails there, and the new one works.
  await signIn(atTable, ZARI.email, ZARI.password);
  await expect(
    atTable.getByText("The email or the password is not right."),
  ).toBeVisible();
  await atTable.getByLabel("Password").fill(NEW_PASSWORD);
  await atTable.getByRole("button", { name: "Sign in" }).click();
  // She is back at the table she was at.
  await expect(atTable.getByRole("heading", { name: TABLE })).toBeVisible();

  // ---- Sign out everywhere else: the browser at the table again.
  await onAccount.reload();
  await expect(
    onAccount.getByText("You are signed in on 1 other device."),
  ).toBeVisible();
  await onAccount
    .getByRole("button", { name: "Sign out everywhere else" })
    .click();
  await expect(
    onAccount.getByText("Your other devices are signed out."),
  ).toBeVisible();
  await expect(atTable.getByRole("heading", { name: "Sign in" })).toBeVisible();
  // This browser stays signed in.
  await onAccount.reload();
  await expect(
    onAccount.getByRole("heading", { name: "My account" }),
  ).toBeVisible();
  await expect(
    onAccount.getByText("You are signed in only here."),
  ).toBeVisible();
});

/*
 * My switches for play on the real server: they belong to the person.
 * Niloufar turns auto-play on in "My account". It is still on after the
 * page is loaded again, and the table she opens shows the same. There
 * she turns it off again, and her account page has that too. The game
 * has no sounds yet, so no page has a switch for them.
 */
const NILOUFAR: Person = {
  email: "account-niloufar@e2e.test",
  name: "Niloufar",
  password: "niloufar-password-1",
};

test("my settings for play are kept with the person, and are the same on the account page and at a table", async ({
  browser,
}) => {
  const admin = await adminPage(browser);
  const page = await newMember(browser, admin, NILOUFAR);
  /** Is "On" the chosen side of a switch? */
  const on = (name: string) =>
    page.getByRole("group", { name }).getByRole("button", { name: "On" });
  const off = (name: string) =>
    page.getByRole("group", { name }).getByRole("button", { name: "Off" });

  // A new person: auto-play off. There is no switch for sounds.
  await openAccount(page, NILOUFAR.name);
  await expect(off("Auto-play")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("group", { name: "Game sounds" })).toHaveCount(0);

  await on("Auto-play").click();
  await expect(on("Auto-play")).toHaveAttribute("aria-pressed", "true");
  // The layout of her hand: two rows at the start, and she takes the fan.
  const layout = (name: string) =>
    page.getByRole("group", { name: "My cards" }).getByRole("button", { name });
  await expect(layout("Two rows")).toHaveAttribute("aria-pressed", "true");
  await layout("Fan").click();
  await expect(layout("Fan")).toHaveAttribute("aria-pressed", "true");
  // The account has it: it is there when the page is loaded again.
  await page.reload();
  await expect(on("Auto-play")).toHaveAttribute("aria-pressed", "true");
  await expect(layout("Fan")).toHaveAttribute("aria-pressed", "true");

  // At a table the same switches stand behind "Settings".
  await page.getByRole("link", { name: "Tables" }).first().click();
  await page.getByRole("button", { name: "New table" }).click();
  const form = page.getByRole("dialog", { name: "New table" });
  await form.getByLabel("Table name").fill("A table with my switches");
  await form.getByRole("button", { name: "Open the table" }).click();
  await page.getByRole("button", { name: "Settings" }).click();
  const sheet = page.getByRole("dialog", { name: "Settings" });
  await expect(
    sheet.getByRole("group", { name: "Auto-play" }).getByRole("button", {
      name: "On",
    }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(layout("Fan")).toHaveAttribute("aria-pressed", "true");
  await expect(sheet.getByRole("group", { name: "Game sounds" })).toHaveCount(
    0,
  );
  await off("Auto-play").click();
  await expect(off("Auto-play")).toHaveAttribute("aria-pressed", "true");
  await sheet.getByRole("button", { name: "Close" }).click();

  // The account page has what was chosen at the table.
  await page.getByRole("link", { name: "Lobby" }).click();
  await openAccount(page, NILOUFAR.name);
  await expect(off("Auto-play")).toHaveAttribute("aria-pressed", "true");
  await expect(layout("Fan")).toHaveAttribute("aria-pressed", "true");
});
