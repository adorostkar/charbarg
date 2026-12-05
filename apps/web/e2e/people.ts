import {
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { ADMIN, linkFromMail } from "./server.ts";

/** What the stories of the real site know about one person. */
export interface Person {
  email: string;
  name: string;
  password: string;
}

/** A browser of its own for one person, with the page in English. */
export async function newPerson(browser: Browser): Promise<Page> {
  const context: BrowserContext = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/?lang=en");
  return page;
}

export async function signIn(page: Page, email: string, password: string) {
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

export const lobby = (page: Page) =>
  page.getByRole("heading", { name: "Tables" });

/** The admin of the run, signed in, in a browser of their own. */
export async function adminPage(browser: Browser): Promise<Page> {
  const admin = await newPerson(browser);
  await signIn(admin, ADMIN.email, ADMIN.password);
  await expect(lobby(admin)).toBeVisible();
  return admin;
}

/**
 * A new member, signed in, in a browser of their own. The admin invites
 * them, and they make the account from the link in the mail.
 *
 * Both steps are calls, not pages: the sign-up pages have their own
 * story, and a call is much faster than a page for the many people of
 * a run. The server of the checks has no rate limits (`RATE_LIMITS=off`
 * in `start-server.ts`).
 */
export async function newMember(
  browser: Browser,
  admin: Page,
  person: Person,
): Promise<Page> {
  const post = (page: Page, path: string, body: unknown) =>
    page.evaluate(
      async ([url, json]) => {
        const reply = await fetch(url!, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: json,
        });
        return reply.status;
      },
      [path, JSON.stringify(body)],
    );
  expect(
    await post(admin, "/api/invites", { email: person.email, locale: "en" }),
  ).toBe(200);
  const link = await linkFromMail(person.email);
  const page = await newPerson(browser);
  expect(
    await post(page, "/api/auth/signup", {
      token: link.split("/").at(-1),
      name: person.name,
      password: person.password,
      locale: "en",
    }),
  ).toBe(200);
  await page.goto("/");
  await expect(lobby(page)).toBeVisible();
  return page;
}
