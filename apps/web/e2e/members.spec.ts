import { expect, test, type Locator, type Page } from "@playwright/test";
import { adminPage, lobby, newMember, type Person } from "./people.ts";
import { linkFromMail, mailCount } from "./server.ts";
import { cloth } from "./table.ts";
import { leaveTable } from "./tables.ts";

/*
 * Inviting members from a list, on the real server: the host of a new
 * table chooses two members by name. The one who has the site open is
 * told at once, and sits down from the note. The one who has not gets
 * an email. Then a member who sits at a table is invited to another
 * one, and the note keeps them at their game.
 */
test.describe.configure({ mode: "serial" });

const HOMA: Person = {
  email: "homa@e2e.test",
  name: "Homa",
  password: "homa-password-1",
};
const JALAL: Person = {
  email: "jalal@e2e.test",
  name: "Jalal",
  password: "jalal-password-1",
};
const TAHEREH: Person = {
  email: "tahereh@e2e.test",
  name: "Tahereh",
  password: "tahereh-password-1",
};
const TABLE = "Homa’s private Hokm";
const SECOND = "Tahereh’s Hokm";

let homa: Page;
let jalal: Page;
let tahereh: Page;

test.beforeAll(async ({ browser }) => {
  const admin = await adminPage(browser);
  homa = await newMember(browser, admin, HOMA);
  jalal = await newMember(browser, admin, JALAL);
  tahereh = await newMember(browser, admin, TAHEREH);
  // Tahereh is a member, and she does not have the site open: this
  // page has no connection to the server.
  await tahereh.goto("/gallery?lang=en");
  await expect(
    tahereh.getByRole("heading", { name: "Design system" }),
  ).toBeVisible();
});

/** Open a Hokm table with "Open and invite": its invite sheet shows. */
async function openAndInvite(
  page: Page,
  name: string,
  who: "Any member" | "Only people I invite",
): Promise<Locator> {
  await page.goto("/");
  await page.getByRole("button", { name: "New table" }).click();
  const form = page.getByRole("dialog", { name: "New table" });
  await form.getByRole("button", { name: "Hokm", exact: true }).click();
  await form.getByLabel("Table name").fill(name);
  await form.getByRole("button", { name: who }).click();
  await form.getByRole("button", { name: "Open and invite" }).click();
  await expect(page).toHaveURL(/\/tables\/[^/]+$/);
  // The sheet is open by itself, on the list of members.
  const sheet = page.getByRole("dialog", { name: "Invite a friend" });
  await expect(
    sheet.getByRole("group", { name: "Members of Charbarg" }),
  ).toBeVisible();
  return sheet;
}
/** The row of a member in the list of an invite sheet. */
const member = (sheet: Locator, name: string) =>
  sheet.locator(".member", {
    has: sheet.page().locator(".member__name", { hasText: name }),
  });
/** The note of an invite, at the top of a page. */
const note = (page: Page) => page.locator(".invite-note");

test("the host chooses two members from the list: one is told on the site, one gets an email", async () => {
  // Jalal waits in the lobby. He does not see a private table that he
  // is not invited to.
  await expect(lobby(jalal)).toBeVisible();
  await expect(jalal.locator("article", { hasText: TABLE })).toHaveCount(0);
  const mailsBefore = {
    jalal: mailCount(JALAL.email),
    tahereh: mailCount(TAHEREH.email),
  };

  const sheet = await openAndInvite(homa, TABLE, "Only people I invite");
  // Names and what each person does now. Never an address.
  await expect(member(sheet, JALAL.name)).toContainText("On the site");
  await expect(member(sheet, TAHEREH.name)).toHaveText(TAHEREH.name);
  await expect(member(sheet, HOMA.name)).toHaveCount(0);
  await expect(sheet).not.toContainText("@");
  // People on the site come first.
  const names = await sheet.locator(".member__name").allTextContents();
  expect(names.indexOf(JALAL.name)).toBeLessThan(names.indexOf(TAHEREH.name));

  // Nobody is chosen before she chooses.
  await expect(
    sheet.getByRole("button", { name: "Choose who to invite" }),
  ).toBeVisible();
  await member(sheet, JALAL.name).click();
  await member(sheet, TAHEREH.name).click();
  await sheet.getByRole("button", { name: "Invite 2 people" }).click();
  await expect(sheet.getByText(`${JALAL.name} was told.`)).toBeVisible();
  await expect(sheet.getByText(`${TAHEREH.name} got an email.`)).toBeVisible();
  console.log(
    `RESULTS: ${(await sheet.locator(".members__results li").allTextContents()).join(" | ")}`,
  );
  // Both are marked, and cannot be asked again for a while.
  await expect(member(sheet, JALAL.name)).toContainText("Invited");
  await expect(member(sheet, JALAL.name)).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await expect(member(sheet, TAHEREH.name)).toContainText("Invited");
  // Only the one who is not on the site got a mail.
  await expect
    .poll(() => mailCount(TAHEREH.email))
    .toBe(mailsBefore.tahereh + 1);
  expect(mailCount(JALAL.email)).toBe(mailsBefore.jalal);
  await sheet.getByRole("button", { name: "Close" }).click();
});

test("the one on the site sees the note in the lobby with no reload, and sits down from it", async () => {
  await expect(note(jalal)).toHaveText(
    new RegExp(`^${HOMA.name} invites you to the Hokm table “${TABLE}”\\.`),
  );
  console.log(`NOTE IN THE LOBBY: ${await note(jalal).textContent()}`);
  // The table is in his list now, first, with its mark.
  const first = jalal.locator(".table-list article").first();
  await expect(first.getByRole("heading")).toHaveText(TABLE);
  await expect(
    first.getByText(`You are invited · by ${HOMA.name}`),
  ).toBeVisible();

  await note(jalal).getByRole("button", { name: "Sit down" }).click();
  await expect(jalal).toHaveURL(/\/tables\/[^/]+$/);
  await expect(cloth(jalal).getByText("Before the game")).toBeVisible();
  await expect(note(jalal)).toHaveCount(0);
  // Homa sees him at her table, and the list says where he is.
  await expect(
    cloth(homa).getByText(JALAL.name, { exact: true }),
  ).toBeVisible();
  await homa.getByRole("button", { name: "Invite someone" }).first().click();
  const sheet = homa.getByRole("dialog", { name: "Invite a friend" });
  await expect(member(sheet, JALAL.name)).toHaveText(
    `${JALAL.name}At this table`,
  );
  await sheet.getByRole("button", { name: "Close" }).click();
});

test("the one who was not on the site comes by the link of the email, and finds the mark", async () => {
  const link = await linkFromMail(TAHEREH.email);
  expect(link).toMatch(/\/tables\/[^/]+$/);
  await tahereh.goto(link);
  await expect(
    cloth(tahereh).getByText(`${HOMA.name} invited you to this table.`),
  ).toBeVisible();
  // No note: the invite came before she opened the site.
  await expect(note(tahereh)).toHaveCount(0);
  // In her lobby the table stands first, with the mark.
  await tahereh.goto("/");
  const first = tahereh.locator(".table-list article").first();
  await expect(first.getByRole("heading")).toHaveText(TABLE);
  await expect(
    first.getByText(`You are invited · by ${HOMA.name}`),
  ).toBeVisible();
});

test("a member who sits at a table is invited to another: the note comes at the table, and keeps them at their game", async () => {
  const sheet = await openAndInvite(tahereh, SECOND, "Any member");
  // Jalal has the site open, and sits at the table of Homa.
  await expect(member(sheet, JALAL.name)).toHaveText(
    `${JALAL.name}On the siteAt another table`,
  );
  await member(sheet, JALAL.name).click();
  await sheet.getByRole("button", { name: `Invite ${JALAL.name}` }).click();
  await expect(sheet.getByText(`${JALAL.name} was told.`)).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();

  // He reads it over his table. It has no way to the other table.
  await expect(note(jalal)).toContainText(
    `${TAHEREH.name} invites you to the Hokm table “${SECOND}”.`,
  );
  await expect(note(jalal)).toContainText(
    "Leave your table first. The invite waits for you in the lobby.",
  );
  console.log(`NOTE AT A TABLE: ${await note(jalal).textContent()}`);
  await expect(note(jalal).getByRole("button")).toHaveText(["Close"]);
  await note(jalal).getByRole("button", { name: "Close" }).click();
  await expect(note(jalal)).toHaveCount(0);
  await expect(cloth(jalal).getByText("Before the game")).toBeVisible();

  // He leaves his table: the invite waits in the lobby, and now he can
  // sit down there.
  await leaveTable(jalal);
  const row = jalal.locator("article", { hasText: SECOND });
  await expect(
    row.getByText(`You are invited · by ${TAHEREH.name}`),
  ).toBeVisible();
  await row.getByRole("button", { name: "Sit down" }).click();
  await expect(
    cloth(tahereh).getByText(JALAL.name, { exact: true }),
  ).toBeVisible();

  // The end: everyone gives up their seat.
  await leaveTable(jalal);
  await leaveTable(tahereh);
  await leaveTable(homa);
});
