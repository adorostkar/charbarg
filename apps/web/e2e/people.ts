import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { nameProblem } from "./cast.ts";
import { ADMIN, linkFromMail } from "./server.ts";

/** What the stories of the real site know about one person. */
export interface Person {
  email: string;
  name: string;
  password: string;
}

/**
 * Say that the story that runs now makes an account with this name.
 * It fails with the reason when the name is not in `cast.ts`, or when
 * it belongs to another story file: two accounts cannot have one name.
 * `newMember` calls it. A story that makes an account in another way
 * (the sign-up page, a guest) calls it itself.
 */
export function claimName(name: string): string {
  const problem = nameProblem(name, test.info().file);
  if (problem !== null) throw new Error(problem);
  return name;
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

/**
 * The admin of the run, signed in, in a browser of their own.
 *
 * Every group of stories signs in as this one admin, and the groups run
 * at the same time. The server keeps only five lobby sockets of one
 * person and closes the oldest. So the page does not stay in the lobby:
 * it would be closed by the admin of another group, or close theirs.
 * It waits on a page with no socket. The stories use it to invite
 * people (calls), and to watch a table by its address.
 */
export async function adminPage(browser: Browser): Promise<Page> {
  const admin = await newPerson(browser);
  await signIn(admin, ADMIN.email, ADMIN.password);
  // The lobby, or the page that says it is open in too many other tabs.
  await expect(
    lobby(admin).or(
      admin.getByRole("heading", { name: "Charbarg is open in other tabs" }),
    ),
  ).toBeVisible();
  await admin.goto("/gallery?lang=en");
  await expect(
    admin.getByRole("heading", { name: "Design system" }),
  ).toBeVisible();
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
  claimName(person.name);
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
  // A run can give every new member settings for play, to play the long
  // stories once with each: HAND_LAYOUT=big, fan or rows, and
  // AUTO_PLAY=1 (the page plays the only card a person can play).
  const preferences = {
    ...(process.env.HAND_LAYOUT && { handLayout: process.env.HAND_LAYOUT }),
    ...(process.env.AUTO_PLAY && { autoPlay: true }),
  };
  if (Object.keys(preferences).length > 0) {
    const saved = await page.evaluate(async (changes) => {
      const reply = await fetch("/api/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferences: changes }),
      });
      return reply.status;
    }, preferences);
    expect(saved).toBe(200);
  }
  await page.goto("/");
  await expect(lobby(page)).toBeVisible();
  return page;
}
