import { expect, test, type Page } from "@playwright/test";
import { adminPage, lobby, newMember, type Person } from "./people.ts";
import { cloth } from "./table.ts";
import { leaveTable, sitDown } from "./tables.ts";

/*
 * The host arranges the seats, on the real server: a host and two more
 * people at a Hokm table. A swap makes two chosen people partners, and
 * the others see it with no reload. A mix changes the seats. A person
 * who is not the host has no button, and the server refuses their
 * call. After the start the seats are fixed.
 */
test.describe.configure({ mode: "serial" });

const KAMBIZ: Person = {
  email: "kambiz@e2e.test",
  name: "Kambiz",
  password: "kambiz-password-1",
};
const VIDA: Person = {
  email: "vida@e2e.test",
  name: "Vida",
  password: "vida-password-1",
};
const SIAVASH: Person = {
  email: "siavash@e2e.test",
  name: "Siavash",
  password: "siavash-password-1",
};
const TABLE = "Kambiz arranges";

let kambiz: Page;
let vida: Page;
let siavash: Page;

test.beforeAll(async ({ browser }) => {
  const admin = await adminPage(browser);
  kambiz = await newMember(browser, admin, KAMBIZ);
  vida = await newMember(browser, admin, VIDA);
  siavash = await newMember(browser, admin, SIAVASH);
});

/** The line on the cloth that says who plays with whom. */
const sides = (page: Page) => cloth(page).locator(".table-stage__sides");
/** The button of the host, on the cloth. */
const arrangeButton = (page: Page) =>
  page.getByRole("button", { name: "Arrange seats" });
/** The sheet of the host, and what it says after a change. */
const sheet = (page: Page) =>
  page.getByRole("dialog", { name: "Arrange seats" });
const news = (page: Page) => sheet(page).locator(".form-result");
/** The names in the seats of the sheet, seat 1 to seat 4. */
async function seatNames(page: Page): Promise<string[]> {
  const seats = await sheet(page)
    .locator(".arrange__seat")
    .evaluateAll((all) =>
      all.map((seat) => [
        seat.querySelector("small")!.textContent ?? "",
        seat.querySelector("b")!.textContent ?? "",
      ]),
    );
  return seats.sort().map(([, name]) => name!);
}
/** Ask the server to change the seats, as this person. */
const ask = (page: Page, what: "swap" | "shuffle") =>
  page.evaluate(async (call) => {
    const tableId = location.pathname.split("/").at(-1);
    const reply = await fetch(`/api/tables/${tableId}/seats/${call}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: call === "swap" ? JSON.stringify({ a: 0, b: 1 }) : undefined,
    });
    const body = (await reply.json()) as { error?: { code?: string } };
    return `${reply.status} ${body.error?.code ?? "ok"}`;
  }, what);

test("everyone at the table reads who plays with whom", async () => {
  await kambiz.getByRole("button", { name: "New table" }).click();
  const form = kambiz.getByRole("dialog", { name: "New table" });
  await form.getByRole("button", { name: "Hokm", exact: true }).click();
  await form.getByLabel("Table name").fill(TABLE);
  await form.getByRole("button", { name: "Open the table" }).click();
  await expect(cloth(kambiz).getByText("Before the game")).toBeVisible();
  // Alone at the table there is nothing to say yet.
  await expect(sides(kambiz)).toHaveCount(0);
  // A seat that stays free gets a bot when the match starts.
  await expect(cloth(kambiz).getByText("or a bot").first()).toBeVisible();

  // The seats fill in the order people sit down: Vida beside the host,
  // Siavash across from him.
  await sitDown(vida, TABLE);
  await sitDown(siavash, TABLE);
  await expect(sides(kambiz)).toHaveText(
    "You & Siavash against Vida & a free seat",
  );
  await expect(sides(vida)).toHaveText(
    "You & a free seat against Kambiz & Siavash",
  );
  await expect(sides(siavash)).toHaveText(
    "You & Kambiz against Vida & a free seat",
  );
});

test("the host makes two people change places: they are partners now, and the others see it with no reload", async () => {
  // Only the host has the button.
  await expect(arrangeButton(vida)).toHaveCount(0);
  await expect(arrangeButton(siavash)).toHaveCount(0);
  await arrangeButton(kambiz).click();
  expect(await seatNames(kambiz)).toEqual([
    "Kambiz",
    "Vida",
    "Siavash",
    "Empty seat",
  ]);
  // The first tap only chooses.
  await sheet(kambiz).getByRole("button", { name: /Vida/ }).click();
  await expect(
    sheet(kambiz).getByRole("button", { name: /Vida/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(news(kambiz)).toHaveText("");
  await sheet(kambiz)
    .getByRole("button", { name: /Siavash/ })
    .click();
  await expect(news(kambiz)).toHaveText("Vida and Siavash changed places.");
  expect(await seatNames(kambiz)).toEqual([
    "Kambiz",
    "Siavash",
    "Vida",
    "Empty seat",
  ]);
  await expect(sides(kambiz)).toHaveText(
    "You & Vida against Siavash & a free seat",
  );

  // Vida plays with the host now. Her page says who did it, and with
  // whom she plays.
  await expect(vida.locator(".toast")).toHaveText(
    "Kambiz changed the seats. You play with Kambiz now.",
  );
  await expect(sides(vida)).toHaveText(
    "You & Kambiz against Siavash & a free seat",
  );
  await expect(sides(siavash)).toHaveText(
    "You & a free seat against Kambiz & Vida",
  );
  console.log(`VIDA READS: ${await vida.locator(".toast").textContent()}`);
});

test("a mix changes the seats, and the sheet says what is true about the pairs", async () => {
  const before = await seatNames(kambiz);
  const pair = (names: string[]) => [names[0], names[2]].sort().join(" & ");
  await sheet(kambiz).getByRole("button", { name: "Mix seats" }).click();
  await expect(news(kambiz)).toContainText("The seats are mixed.");
  const after = await seatNames(kambiz);
  // The same people, in another order.
  expect([...after].sort()).toEqual([...before].sort());
  expect(after).not.toEqual(before);
  // The sheet says so when the same people still play together.
  const same = pair(after) === pair(before);
  await expect(news(kambiz)).toHaveText(
    same
      ? "The seats are mixed. The same people play together as before. You can mix again."
      : "The seats are mixed.",
  );
  console.log(
    `MIX: ${before.join(", ")} -> ${after.join(", ")} | ${await news(kambiz).textContent()}`,
  );
  // The others see the new seats too.
  await expect(vida.locator(".toast")).toContainText(
    "Kambiz changed the seats.",
  );
  await sheet(kambiz).getByRole("button", { name: "Close" }).click();
});

test("a person who is not the host has no button, and the server refuses their call", async () => {
  await expect(arrangeButton(vida)).toHaveCount(0);
  expect(await ask(vida, "swap")).toBe("403 forbidden");
  expect(await ask(vida, "shuffle")).toBe("403 forbidden");
});

test("after the start the seats are fixed: the button is gone, and the server refuses the host too", async () => {
  await expect(arrangeButton(kambiz)).toBeVisible();
  // A bot takes the seat that is free.
  await kambiz.getByRole("button", { name: "Start the game" }).click();
  await expect(cloth(kambiz).getByText("Before the game")).toHaveCount(0);
  await expect(arrangeButton(kambiz)).toHaveCount(0);
  await expect(sides(kambiz)).toHaveCount(0);
  expect(await ask(kambiz, "shuffle")).toMatch(/^4\d\d game_in_progress$/);

  // The end: everyone gives up their seat.
  await leaveTable(siavash);
  await leaveTable(vida);
  await leaveTable(kambiz);
  await expect(lobby(kambiz)).toBeVisible();
});
