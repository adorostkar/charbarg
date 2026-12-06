import { expect, test, type Page } from "@playwright/test";
import { claimName, lobby, newPerson, signIn } from "./people.ts";
import { ADMIN, linkFromMail, mailCount } from "./server.ts";
import { cloth } from "./table.ts";

/*
 * The real site against the real server, with a fresh database.
 * The stories run one after the other and build on each other: the admin
 * invites Sara, Sara signs up, and so on. Each person has their own
 * browser, so two people can be signed in at the same time.
 */
test.describe.configure({ mode: "serial" });

const SARA = {
  email: "sara@e2e.test",
  name: "Sara",
  password: "sara-password-1",
  newPassword: "sara-password-2",
};
const GUEST = { email: "sina@e2e.test", name: "Sina" };

/**
 * Open the list of the invites a person sent, from the quiet line under
 * the invite form of the lobby. Gives the row of one address.
 */
async function inviteRow(page: Page, email: string) {
  await invitePanel(page).getByRole("button", { name: "Your invites" }).click();
  return page
    .getByRole("dialog", { name: "Your invites" })
    .locator("li", { hasText: email });
}

const invitePanel = (page: Page) =>
  page.locator("section", {
    has: page.getByRole("heading", { name: "Invite a friend" }),
  });

test("a person who is not signed in lands on sign in", async ({ browser }) => {
  const page = await newPerson(browser);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page).toHaveURL(/\/signin/);

  await signIn(page, ADMIN.email, "not the password");
  await expect(
    page.getByText("The email or the password is not right."),
  ).toBeVisible();
});

test("the admin signs in and invites a member, who signs up from the mail", async ({
  browser,
}) => {
  const admin = await newPerson(browser);
  await signIn(admin, ADMIN.email, ADMIN.password);
  await expect(lobby(admin)).toBeVisible();
  await expect(admin.getByText("You are not seated at a table.")).toBeVisible();

  const panel = invitePanel(admin);
  await panel.getByLabel("Email address").fill(SARA.email);
  await panel.getByRole("button", { name: "Send invite" }).click();
  await expect(panel.getByText(`Invite sent to ${SARA.email}`)).toBeVisible();

  // One quiet line under the form counts the invite. The list behind it
  // shows only on a tap, and says that this invite waits.
  await expect(
    panel.getByText(/^\d+ site invites? sent · no limit for the admin$/),
  ).toBeVisible();
  await expect(admin.getByRole("dialog", { name: "Your invites" })).toHaveCount(
    0,
  );
  await expect(await inviteRow(admin, SARA.email)).toHaveText(
    `S${SARA.email}To the site · TodayWaiting`,
  );
  await admin
    .getByRole("dialog", { name: "Your invites" })
    .getByRole("button", { name: "Close" })
    .click();

  // The same address again is refused, with a clear text.
  await panel.getByLabel("Email address").fill(SARA.email);
  await panel.getByRole("button", { name: "Send invite" }).click();
  await expect(
    panel.getByText("This address has an open invite already."),
  ).toBeVisible();

  const sara = await newPerson(browser);
  await sara.goto(await linkFromMail(SARA.email));
  await expect(
    sara.getByRole("heading", { name: "Create your account" }),
  ).toBeVisible();
  await expect(
    sara.getByText(`${ADMIN.name} invited you to Charbarg`),
  ).toBeVisible();
  await expect(sara.getByLabel("Email address")).toHaveValue(SARA.email);
  // A name belongs to one person. Capitals make no other name. The
  // refusal stands at the name box, and it does not use up the link.
  await sara.getByLabel("Your name").fill(ADMIN.name.toLowerCase());
  await sara.getByLabel("Password").fill(SARA.password);
  await sara.getByRole("button", { name: "Create account" }).click();
  await expect(sara.getByRole("alert")).toHaveText("This name is taken.");
  await expect(sara.getByLabel("Your name")).toBeFocused();
  await sara.getByLabel("Your name").fill(claimName(SARA.name));
  await sara.getByRole("button", { name: "Create account" }).click();
  await expect(lobby(sara)).toBeVisible();
  await expect(sara.getByText("Welcome to Charbarg.")).toBeVisible();

  // The admin opens the lobby again: the invite says that Sara joined.
  await admin.reload();
  await expect(await inviteRow(admin, SARA.email)).toHaveText(
    `S${SARA.email}To the site · TodayJoined`,
  );

  // The link works once.
  const late = await newPerson(browser);
  await late.goto(await linkFromMail(SARA.email));
  await expect(
    late.getByRole("heading", { name: "This link does not work" }),
  ).toBeVisible();
});

test("the member signs out and in, opens a table, and the admin sits down and leaves", async ({
  browser,
}) => {
  const sara = await newPerson(browser);
  await signIn(sara, SARA.email, SARA.password);
  await expect(lobby(sara)).toBeVisible();

  // Sign out from the account sheet, and in again.
  await sara
    .getByRole("button", { name: `Your account: ${SARA.name}` })
    .click();
  await sara.getByRole("button", { name: "Sign out" }).click();
  await signIn(sara, SARA.email, SARA.password);
  await expect(lobby(sara)).toBeVisible();

  // Open a table. The host gets a seat.
  await sara.getByRole("button", { name: "New table" }).click();
  const form = sara.getByRole("dialog", { name: "New table" });
  await form.getByLabel("Table name").fill("Sara’s Hokm");
  await form.getByRole("button", { name: "Open the table" }).click();
  await expect(sara).toHaveURL(/\/tables\/[^/]+$/);
  await expect(
    sara.getByRole("heading", { name: "Sara’s Hokm" }),
  ).toBeVisible();
  await expect(
    cloth(sara).getByText("Waiting for 3 more players"),
  ).toBeVisible();
  await expect(cloth(sara).getByText("You · Host")).toBeVisible();

  // The admin, in a second browser, sees the table and sits down.
  const admin = await newPerson(browser);
  await signIn(admin, ADMIN.email, ADMIN.password);
  const row = admin.locator("article", { hasText: "Sara’s Hokm" });
  await expect(row.getByText(`Host: ${SARA.name}`)).toBeVisible();
  await row.getByRole("button", { name: "Sit down" }).click();
  await expect(admin).toHaveURL(/\/tables\/[^/]+$/);
  await expect(
    cloth(admin).getByText("Waiting for 2 more players"),
  ).toBeVisible();
  await expect(
    cloth(admin).getByText(SARA.name, { exact: true }),
  ).toBeVisible();

  // Sara sees the admin at her table at once: the table is live.
  await expect(
    cloth(sara).getByText("Waiting for 2 more players"),
  ).toBeVisible();
  await expect(
    cloth(sara).getByText(ADMIN.name, { exact: true }),
  ).toBeVisible();

  // The admin leaves, and is back in the lobby with no seat.
  await admin.getByRole("button", { name: "Leave the table" }).click();
  const question = admin.getByRole("dialog", { name: "Leave the table?" });
  await expect(question.getByText("Your seat becomes free")).toBeVisible();
  await question.getByRole("button", { name: "Leave the table" }).click();
  await expect(lobby(admin)).toBeVisible();
  await expect(admin.getByText("You left the table.")).toBeVisible();
  await expect(
    admin
      .locator("article", { hasText: "Sara’s Hokm" })
      .getByRole("button", { name: "Sit down" }),
  ).toBeVisible();

  await expect(
    cloth(sara).getByText("Waiting for 3 more players"),
  ).toBeVisible();

  // In the lobby, Sara has the banner of her table.
  await sara.getByRole("link", { name: "Lobby" }).click();
  await expect(
    sara.getByRole("link", { name: "Back to your seat" }),
  ).toBeVisible();
});

test("a guest joins from a guest link and cannot reach the lobby", async ({
  browser,
}) => {
  const sara = await newPerson(browser);
  await signIn(sara, SARA.email, SARA.password);
  await expect(lobby(sara)).toBeVisible();

  // Sara invites a person with no account to her table.
  const panel = invitePanel(sara);
  await panel.getByRole("button", { name: "My Hokm table" }).click();
  // To a table the members come first. A person with no account is
  // invited by email.
  await panel.getByRole("button", { name: "By email" }).click();
  await panel.getByLabel("Email address").fill(GUEST.email);
  await panel.getByRole("button", { name: "Send invite" }).click();
  await expect(panel.getByText(`Invite sent to ${GUEST.email}`)).toBeVisible();
  // A guest invite to a table does not count against the limit of a
  // member, and it is in the list of the invites she sent.
  await expect(
    panel.getByText(/^(\d+) of \1 site invites left$/),
  ).toBeVisible();
  await expect(await inviteRow(sara, GUEST.email)).toHaveText(
    `S${GUEST.email}To a table, as a guest · TodayWaiting`,
  );
  await sara
    .getByRole("dialog", { name: "Your invites" })
    .getByRole("button", { name: "Close" })
    .click();

  const guest = await newPerson(browser);
  const link = await linkFromMail(GUEST.email);
  expect(link).toContain("/guest/");
  await guest.goto(link);
  await expect(
    guest.getByRole("heading", { name: "Join the table as a guest" }),
  ).toBeVisible();
  await expect(
    guest.getByText(`${SARA.name} invited you to a game of Hokm`),
  ).toBeVisible();
  await expect(
    guest.getByText(`Sara’s Hokm · Host: ${SARA.name}`),
  ).toBeVisible();
  // (Text, not a pattern: the line keeps the words of a term together
  // with spaces that do not break, and only text matching reads those
  // as spaces.)
  await expect(guest.getByText("Match to 7 points · ")).toBeVisible();
  await expect(guest.getByLabel("Email address")).toHaveValue(GUEST.email);
  // The name of the host is taken, for a guest too.
  await guest.getByLabel("Your name").fill(SARA.name);
  await guest.getByRole("button", { name: "Sit down at the table" }).click();
  await expect(guest.getByRole("alert")).toHaveText("This name is taken.");
  await guest.getByLabel("Your name").fill(claimName(GUEST.name));
  await guest.getByRole("button", { name: "Sit down at the table" }).click();

  // The guest is at the table of the invite, and takes a seat.
  await expect(guest).toHaveURL(/\/tables\/[^/]+$/);
  const tableUrl = guest.url();
  await expect(
    guest.getByRole("heading", { name: "Sara’s Hokm" }),
  ).toBeVisible();
  await guest.getByRole("button", { name: "Sit down" }).click();
  await expect(
    cloth(guest).getByText("Waiting for 2 more players"),
  ).toBeVisible();
  await expect(
    cloth(guest).getByText(SARA.name, { exact: true }),
  ).toBeVisible();

  // The guest has no way to the lobby: no link, and the address leads back.
  await expect(guest.getByRole("link", { name: "Lobby" })).toHaveCount(0);
  for (const address of ["/", "/stats", "/admin"]) {
    await guest.goto(address);
    await expect(guest).toHaveURL(tableUrl);
  }
  await expect(
    guest.getByRole("heading", { name: "Sara’s Hokm" }),
  ).toBeVisible();
  // The place of the lobby button says "Guest", and a line says where
  // the result is kept: under the address of the invite.
  await expect(guest.getByText("Guest", { exact: true })).toBeVisible();
  await expect(
    guest.getByText(`What you win or lose is kept under ${GUEST.email}.`, {
      exact: false,
    }),
  ).toBeVisible();

  // The guest leaves, and lands on the goodbye page.
  await guest.getByRole("button", { name: "Leave the table" }).click();
  await guest
    .getByRole("dialog", { name: "Leave the table?" })
    .getByRole("button", { name: "Leave the table" })
    .click();
  await expect(
    guest.getByRole("heading", { name: "Thanks for playing" }),
  ).toBeVisible();
  await expect(guest.getByText("You left the table.")).toBeVisible();
  await expect(
    guest.getByText("You owe nothing, and nobody owes you."),
  ).toBeVisible();

  // The guest asks the host for an invite. The host gets an email with
  // a link to the lobby, which carries the address of the guest.
  const mails = mailCount(SARA.email);
  const ask = guest.getByRole("button", {
    name: `Ask ${SARA.name} for an invite`,
  });
  await ask.click();
  await expect(
    guest.getByText(`${SARA.name} got your request by email.`),
  ).toBeVisible();
  await expect(ask).toHaveAttribute("aria-disabled", "true");
  await expect.poll(() => mailCount(SARA.email)).toBe(mails + 1);
  const askLink = await linkFromMail(SARA.email);
  expect(new URL(askLink).search).toBe(
    `?invite=${encodeURIComponent(GUEST.email)}`,
  );
  // The host opens the link in a browser that is not signed in: first
  // the sign-in, then the lobby with the invite form open and the
  // address of the guest in it.
  const host = await newPerson(browser);
  await host.goto(askLink);
  await signIn(host, SARA.email, SARA.password);
  const form = host.getByRole("dialog", { name: "Invite a friend" });
  await expect(form.getByLabel("Email address")).toHaveValue(GUEST.email);
  // Closed, the address of the page forgets the guest.
  await form.getByRole("button", { name: "Close" }).click();
  await expect(host).toHaveURL(/\/$/);
  await host.context().close();

  // The way to an account ends the visit as a guest.
  await guest.getByRole("button", { name: "Have an account? Sign in" }).click();
  await expect(guest.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("a forgotten password is set again from the mail", async ({ browser }) => {
  const sara = await newPerson(browser);
  await sara.getByRole("link", { name: "Forgot your password?" }).click();
  await expect(
    sara.getByRole("heading", { name: "Reset your password" }),
  ).toBeVisible();
  const before = mailCount(SARA.email);
  await sara.getByLabel("Email address").fill(SARA.email);
  await sara.getByRole("button", { name: "Send the link" }).click();
  await expect(
    sara.getByRole("heading", { name: "Check your email" }),
  ).toBeVisible();
  await expect(sara.getByText(SARA.email)).toBeVisible();

  await expect.poll(() => mailCount(SARA.email)).toBe(before + 1);
  const link = await linkFromMail(SARA.email);
  expect(link).toContain("/reset-password/");
  await sara.goto(link);
  await expect(sara.getByText(`For ${SARA.email}`)).toBeVisible();
  await sara.getByLabel("New password", { exact: true }).fill(SARA.newPassword);
  await sara.getByLabel("New password, once more").fill(SARA.newPassword);
  await sara.getByRole("button", { name: "Save the new password" }).click();
  await expect(sara.getByText("Your new password is saved")).toBeVisible();

  // The old password does not work any more. The new one does.
  await signIn(sara, SARA.email, SARA.password);
  await expect(
    sara.getByText("The email or the password is not right."),
  ).toBeVisible();
  await signIn(sara, SARA.email, SARA.newPassword);
  await expect(lobby(sara)).toBeVisible();

  // The link works once: the page says so at once, and offers a new one.
  const late = await newPerson(browser);
  await late.goto(link);
  await expect(
    late.getByRole("heading", { name: "This link does not work" }),
  ).toBeVisible();
  await expect(late.getByLabel("New password", { exact: true })).toHaveCount(0);
  await late.getByRole("link", { name: "Send a new link" }).click();
  await expect(
    late.getByRole("heading", { name: "Reset your password" }),
  ).toBeVisible();
});

test("only the admin reaches the admin settings, and can change them", async ({
  browser,
}) => {
  const sara = await newPerson(browser);
  await signIn(sara, SARA.email, SARA.newPassword);
  await expect(lobby(sara)).toBeVisible();
  await sara.goto("/admin");
  await expect(lobby(sara)).toBeVisible();
  await expect(sara).toHaveURL(/\/$/);

  const admin = await newPerson(browser);
  await signIn(admin, ADMIN.email, ADMIN.password);
  await admin
    .getByRole("button", { name: `Your account: ${ADMIN.name}` })
    .click();
  await admin.getByRole("link", { name: "Admin settings" }).click();
  await expect(
    admin.getByRole("heading", { name: "Admin settings" }),
  ).toBeVisible();
  await expect(admin.getByText("2 members")).toBeVisible();
  await expect(admin.getByText(SARA.email)).toBeVisible();
  // Sara used none of her 2 invites: 2 are left. The admin has no limit.
  await expect(admin.getByText("2 of 2")).toBeVisible();
  await expect(admin.getByText("no limit", { exact: true })).toBeVisible();

  await admin.getByRole("button", { name: "One more" }).click();
  await expect(admin.getByText("3 of 3")).toBeVisible();

  await admin.getByRole("button", { name: "Dollar" }).click();
  await admin.getByRole("button", { name: "Save" }).click();
  await expect(admin.getByText("Saved.", { exact: true })).toBeVisible();

  // Both settings are kept, and the lobby shows money in dollars.
  await admin.reload();
  await expect(admin.getByText("3 of 3")).toBeVisible();
  await expect(admin.getByRole("button", { name: "Dollar" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await admin.getByRole("link", { name: "Charbarg" }).click();
  await expect(
    admin.locator("article", { hasText: "Sara’s Hokm" }).getByText("Stake $10"),
  ).toBeVisible();

  // The site goes back to euros, as the stories after this one found it.
  await admin
    .getByRole("button", { name: `Your account: ${ADMIN.name}` })
    .click();
  await admin.getByRole("link", { name: "Admin settings" }).click();
  await admin.getByRole("button", { name: "Euro" }).click();
  await admin.getByRole("button", { name: "Save" }).click();
  await expect(admin.getByText("Saved.", { exact: true })).toBeVisible();
});

test("the language of the account follows the person to another browser", async ({
  browser,
}) => {
  const first = await newPerson(browser);
  await signIn(first, SARA.email, SARA.newPassword);
  await expect(lobby(first)).toBeVisible();
  // The choice is saved to the account before the next browser asks.
  const saved = first.waitForResponse(
    (response) => response.url().endsWith("/api/me") && response.ok(),
  );
  await first.getByRole("button", { name: "فارسی" }).click();
  await expect(first.getByRole("heading", { name: "میزها" })).toBeVisible();
  await saved;

  // A new browser with no language chosen takes the language of the account.
  const context = await browser.newContext();
  const second = await context.newPage();
  await second.goto("/");
  await second.getByLabel("Email address").fill(SARA.email);
  await second.getByLabel("Password").fill(SARA.newPassword);
  await second.getByRole("button", { name: "Sign in" }).click();
  await expect(second.getByRole("heading", { name: "میزها" })).toBeVisible();
  await expect(second.locator("html")).toHaveAttribute("dir", "rtl");
});
