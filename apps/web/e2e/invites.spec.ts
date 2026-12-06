import { expect, test, type Locator, type Page } from "@playwright/test";
import { adminPage, lobby, newMember, type Person } from "./people.ts";

/*
 * Invites per person, on the real server: the admin gives one member a
 * number of invites of their own, renews their invites, and takes the
 * invites to the site away. The member reads each state in the invite
 * form of the lobby.
 */
test.describe.configure({ mode: "serial" });

const PARVIN: Person = {
  email: "parvin@e2e.test",
  name: "Parvin",
  password: "parvin-password-1",
};

let admin: Page;
let parvin: Page;

const invitePanel = (page: Page) =>
  page.locator("section", {
    has: page.getByRole("heading", { name: "Invite a friend" }),
  });

/** The lobby again, with what the server says now. */
async function fresh(page: Page): Promise<Locator> {
  await page.goto("/");
  await expect(lobby(page)).toBeVisible();
  return invitePanel(page);
}

/**
 * The admin opens the invites of Parvin from the list of members, does
 * something in the sheet, and leaves the page again. The page of the
 * admin does not stay there: see `adminPage`.
 */
async function withInvitesOfParvin(
  work: (sheet: Locator) => Promise<void>,
): Promise<void> {
  await admin.goto("/admin?lang=en");
  await expect(
    admin.getByRole("heading", { name: "Admin settings" }),
  ).toBeVisible();
  // Other stories make members too: the list may be cut after eight.
  const all = admin.getByRole("button", { name: /^See all \d+ members$/ });
  const count = admin.getByRole("button", {
    name: new RegExp(`^Invites of ${PARVIN.name}:`),
  });
  await expect(count.or(all).first()).toBeVisible();
  if (!(await count.isVisible())) await all.click();
  await count.click();
  await work(admin.getByRole("dialog", { name: `Invites of ${PARVIN.name}` }));
  await admin.goto("/gallery?lang=en");
}

/** The box with the number of the member, in the sheet. */
const numberBox = (sheet: Locator) =>
  sheet.getByRole("textbox", { name: "Their own number" });

/** Send an invite to the site from the form of the lobby. */
async function invite(panel: Locator, email: string): Promise<void> {
  await panel.getByLabel("Email address").fill(email);
  await panel.getByRole("button", { name: "Send invite" }).click();
  await expect(panel.getByText(`Invite sent to ${email}`)).toBeVisible();
}

/** Ask the server for an invite to the site, past the page. */
const askServer = (page: Page, email: string) =>
  page.evaluate(async (address) => {
    const reply = await fetch("/api/invites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: address, locale: "en" }),
    });
    const body = (await reply.json()) as { error?: { code?: string } };
    return { status: reply.status, code: body.error?.code ?? null };
  }, email);

test.beforeAll(async ({ browser }) => {
  admin = await adminPage(browser);
  parvin = await newMember(browser, admin, PARVIN);
});

test("the admin gives a member one invite: she sends it, and cannot send a second", async () => {
  // Parvin starts with the number of the site.
  await expect(
    invitePanel(parvin).getByText(/^(\d+) of \1 site invites left$/),
  ).toBeVisible();

  // The admin gives her a number of her own: 1.
  await withInvitesOfParvin(async (sheet) => {
    await expect(sheet.getByText(/· the site number$/)).toBeVisible();
    await sheet.getByRole("button", { name: "Their own number" }).click();
    // The admin types the number.
    await numberBox(sheet).fill("1");
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(sheet.getByText("Saved.", { exact: true })).toBeVisible();
    await expect(sheet.getByText("1 · their own number")).toBeVisible();
  });

  // She reads it, and sends her one invite.
  const panel = await fresh(parvin);
  await expect(panel.getByText("1 of 1 site invites left")).toBeVisible();
  await invite(panel, "first-of-parvin@e2e.test");

  // The form to the site is gone. She has no table, so there is no
  // form at all: only the words, and the way to her list.
  await expect(
    panel.getByText("You have no invites to the site left."),
  ).toBeVisible();
  await expect(
    panel.getByText("You can still invite a guest to a table."),
  ).toBeVisible();
  await expect(panel.getByLabel("Email address")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Send invite" })).toHaveCount(
    0,
  );
  await expect(
    panel.getByRole("button", { name: "Your invites" }),
  ).toBeVisible();
  // The server refuses a second one too, whatever the page shows.
  expect(await askServer(parvin, "second-of-parvin@e2e.test")).toEqual({
    status: 409,
    code: "invite_limit_reached",
  });
});

test("the admin renews her invites: she can send again", async () => {
  await withInvitesOfParvin(async (sheet) => {
    // The sheet says what holds now: 1 of her own, used, none left.
    await expect(sheet.locator(".facts")).toHaveText(
      "Number of invites1 · their own numberUsed1Left0Last renewedNever",
    );
    await expect(
      sheet.getByText(
        "The count starts again from zero. The people they invited stay.",
      ),
    ).toBeVisible();
    await sheet.getByRole("button", { name: "Renew invites" }).click();
    await expect(
      sheet.getByText(`Renewed. ${PARVIN.name} has 1 left.`),
    ).toBeVisible();
    // The number stays, the count is at zero, and the day is written.
    await expect(sheet.locator(".facts")).toHaveText(
      /^Number of invites1 · their own numberUsed0Left1Last renewed\w{3} \d{1,2}, \d{4}$/,
    );
  });

  const panel = await fresh(parvin);
  await expect(panel.getByText("1 of 1 site invites left")).toBeVisible();
  await invite(panel, "second-of-parvin@e2e.test");
  await expect(
    panel.getByText("You have no invites to the site left."),
  ).toBeVisible();
  // The first invite is still in her list: nothing was taken back.
  await panel.getByRole("button", { name: "Your invites" }).click();
  const list = parvin.getByRole("dialog", { name: "Your invites" });
  await expect(list.locator("li")).toHaveCount(2);
  await expect(
    list.locator("li", { hasText: "first-of-parvin@e2e.test" }),
  ).toContainText("Waiting");
});

test("the admin sets her number to 0: the form is replaced by the line, and a guest to her table stays possible", async () => {
  await withInvitesOfParvin(async (sheet) => {
    // One step down from 1.
    await expect(numberBox(sheet)).toHaveValue("1");
    await sheet.getByRole("button", { name: "One less" }).click();
    await expect(numberBox(sheet)).toHaveValue("0");
    await expect(
      sheet.getByText(
        `With 0, ${PARVIN.name} cannot invite to the site. A guest to a table stays possible.`,
      ),
    ).toBeVisible();
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(sheet.getByText("Saved.", { exact: true })).toBeVisible();
  });
  // The list of members says it in two words.
  await admin.goto("/admin?lang=en");
  const all = admin.getByRole("button", { name: /^See all \d+ members$/ });
  const count = admin.getByRole("button", {
    name: `Invites of ${PARVIN.name}: Cannot invite`,
  });
  await expect(count.or(all).first()).toBeVisible();
  if (!(await count.isVisible())) await all.click();
  await expect(count).toBeVisible();
  await admin.goto("/gallery?lang=en");

  const panel = await fresh(parvin);
  await expect(panel.getByText("You cannot invite to the site.")).toBeVisible();
  await expect(panel.getByLabel("Email address")).toHaveCount(0);
  expect((await askServer(parvin, "third-of-parvin@e2e.test")).status).not.toBe(
    200,
  );

  // She opens a table of her own. Its invite sheet says the same, and
  // invites to the table only.
  await parvin.getByRole("button", { name: "New table" }).click();
  const form = parvin.getByRole("dialog", { name: "New table" });
  await form.getByLabel("Table name").fill("Parvin’s Hokm");
  await form.getByRole("button", { name: "Open the table" }).click();
  await expect(parvin).toHaveURL(/\/tables\/[^/]+$/);
  await parvin.getByRole("button", { name: "Invite someone" }).first().click();
  const sheet = parvin.getByRole("dialog", { name: "Invite a friend" });
  await expect(sheet.getByText("You cannot invite to the site.")).toBeVisible();
  await expect(
    sheet.getByRole("group", { name: "Invite to" }).getByRole("button"),
  ).toHaveText(["My Hokm table"]);
  const guest = "a-guest-of-parvin@e2e.test";
  // To a table the members come first. A guest is invited by email.
  await sheet.getByRole("button", { name: "By email" }).click();
  await sheet.getByLabel("Email address").fill(guest);
  await sheet.getByRole("button", { name: "Send invite" }).click();
  await expect(sheet.getByText(`Invite sent to ${guest}`)).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();

  // She leaves, so the table closes.
  await parvin.getByRole("button", { name: "Leave the table" }).first().click();
  await parvin
    .getByRole("dialog", { name: "Leave the table?" })
    .getByRole("button", { name: "Leave the table" })
    .click();
  await expect(lobby(parvin)).toBeVisible();
});
