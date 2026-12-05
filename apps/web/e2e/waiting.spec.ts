import { expect, test, type Page, type Route } from "@playwright/test";
import { adminPage, lobby, newMember, type Person } from "./people.ts";

/*
 * A page whose live connection hangs is never blank and silent.
 *
 * A browser can wait for a WebSocket that hangs on the way for more
 * than a minute, and tells the page nothing. Here the sockets of the
 * site hang on purpose: the page gets a socket that stays in
 * "connecting" for ever. The plain calls work, as they did for the
 * person who met this on the real site.
 */
const JALEH: Person = {
  email: "waiting-jaleh@e2e.test",
  name: "Jaleh",
  password: "jaleh-password-1",
};
const TABLE = "A table behind a slow line";
/** Set in the page: the sockets of the site hang. */
const HANG = "e2e-sockets-hang";

/** Before the page starts: a WebSocket that can be told to hang. */
function hangingSockets(key: string): void {
  class Hanging extends EventTarget {
    readyState = 0;
    onopen = null;
    onmessage = null;
    onclose = null;
    onerror = null;
    send(): void {}
    close(): void {
      this.readyState = 3;
    }
  }
  window.WebSocket = new Proxy(window.WebSocket, {
    construct(target, args: [string | URL]) {
      const hangs =
        window.localStorage.getItem(key) === "1" &&
        String(args[0]).includes("/api/");
      return hangs ? new Hanging() : new target(...args);
    },
  });
}

const cannotBeReached = (page: Page) =>
  page.getByRole("heading", { name: "The site cannot be reached" });
const tryAgain = (page: Page) =>
  page.getByRole("button", { name: "Try again" });

test("a page whose live connection hangs says that it waits, then that the site cannot be reached, and has a way to try again", async ({
  browser,
}) => {
  test.setTimeout(2 * 60_000);
  const admin = await adminPage(browser);
  const jaleh = await newMember(browser, admin, JALEH);
  await admin.context().close();

  // Jaleh opens a table, with a connection that works.
  await jaleh.getByRole("button", { name: "New table" }).click();
  const form = jaleh.getByRole("dialog", { name: "New table" });
  await form.getByLabel("Table name").fill(TABLE);
  await form.getByRole("button", { name: "Open the table" }).click();
  const table = jaleh.getByRole("heading", { name: TABLE });
  await expect(table).toBeVisible();
  const tableUrl = jaleh.url();

  // From now on her sockets hang.
  await jaleh.context().addInitScript(hangingSockets, HANG);
  await jaleh.evaluate((key) => window.localStorage.setItem(key, "1"), HANG);

  // ---- The lobby. The list comes by a plain call, so the page is
  // there although its socket never opens.
  await jaleh.goto("/");
  await expect(lobby(jaleh)).toBeVisible();
  await expect(table).toBeVisible();

  // The plain call hangs too. The page shows the bars of the site and
  // says that it waits. It is not blank, and it is not the lobby yet.
  const held: Route[] = [];
  await jaleh.route("**/api/tables", (route) => {
    held.push(route);
  });
  await jaleh.reload();
  await expect(jaleh.getByText("Loading…")).toBeVisible();
  await expect(
    jaleh.getByRole("link", { name: "Stats" }).first(),
  ).toBeVisible();
  await expect(lobby(jaleh)).toHaveCount(0);
  // After ten seconds it says so, with a way to try again.
  await expect(cannotBeReached(jaleh)).toBeVisible({ timeout: 15_000 });
  await expect(jaleh.getByText("Loading…")).toHaveCount(0);
  // A press asks again, for the socket and for the list.
  const asked = held.length;
  await tryAgain(jaleh).click();
  await expect(
    jaleh.getByText("Still no answer. Wait a little and try again."),
  ).toBeVisible();
  await expect.poll(() => held.length).toBeGreaterThan(asked);
  // The plain call answers at last: the lobby is there by itself,
  // although the socket still hangs.
  await jaleh.unroute("**/api/tables");
  await Promise.all(held.map((route) => route.continue().catch(() => {})));
  await expect(lobby(jaleh)).toBeVisible();
  await expect(table).toBeVisible();

  // ---- The page of a table. A table is nothing without its socket:
  // the page says that it waits, then that the site cannot be reached.
  await jaleh.goto(tableUrl);
  await expect(jaleh.getByText("Loading…")).toBeVisible();
  await expect(table).toHaveCount(0);
  await expect(cannotBeReached(jaleh)).toBeVisible({ timeout: 15_000 });
  await tryAgain(jaleh).click();
  await expect(
    jaleh.getByText("Still no answer. Wait a little and try again."),
  ).toBeVisible();

  // The line works again: the next try brings the table.
  await jaleh.evaluate((key) => window.localStorage.removeItem(key), HANG);
  await tryAgain(jaleh).click();
  await expect(table).toBeVisible({ timeout: 15_000 });
  await expect(cannotBeReached(jaleh)).toHaveCount(0);
});
