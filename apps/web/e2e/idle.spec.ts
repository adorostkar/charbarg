import { expect, test } from "@playwright/test";
import { adminPage, newMember, type Person } from "./people.ts";
import { cloth } from "./table.ts";

/*
 * A table with no turn timer, on a server where a turn may take 75
 * seconds at most (`IDLE_TURN_SECONDS=75`; a real site has 5 minutes).
 * The setting is for the whole server, and the other stories need the
 * long time. So this story has its own command: `npm run e2e:idle`.
 */
const IDLE = Number(process.env.IDLE_TURN_SECONDS);
const NIMA: Person = {
  email: "nima@e2e.test",
  name: "Nima",
  password: "nima-password-1",
};
const TARA: Person = {
  email: "tara@e2e.test",
  name: "Tara",
  password: "tara-password-1",
};

test("with no turn timer nothing counts down until the last minute of a turn, and then the game plays", async ({
  browser,
}) => {
  test.skip(IDLE !== 75, "run it with `npm run e2e:idle`");
  test.setTimeout(240_000);
  const admin = await adminPage(browser);
  const nima = await newMember(browser, admin, NIMA);
  const tara = await newMember(browser, admin, TARA);

  // The form says that "No timer" is not for ever.
  await nima.getByRole("button", { name: "New table" }).click();
  const form = nima.getByRole("dialog", { name: "New table" });
  await expect(
    form.getByText(
      "With no timer, the game still plays a turn that takes more than 75 seconds.",
    ),
  ).toBeVisible();
  await form.getByLabel("Table name").fill("Slow table");
  await form.getByRole("button", { name: "Bots may fill them" }).click();
  await form.getByRole("button", { name: "Open the table" }).click();
  // So do the terms on the cloth.
  await expect(
    cloth(nima).getByText(
      "Bots allowed · No timer · 75 seconds a turn at most",
    ),
  ).toBeVisible();
  await tara
    .locator("article", { hasText: "Slow table" })
    .getByRole("button", { name: "Sit down" })
    .click();
  await expect(cloth(nima).getByText(TARA.name, { exact: true })).toBeVisible();
  await nima.getByRole("button", { name: "Start the game" }).click();

  // Nobody touches anything. The bots play at once, so the game stops
  // at the first turn of a person: the trump, or a card.
  const mustAct = (page: typeof nima) =>
    page
      .getByRole("group", { name: "Choose the trump" })
      .or(page.locator('.hand button[aria-disabled="false"]').first());
  let nimaFirst = false;
  await expect(async () => {
    nimaFirst = await mustAct(nima).first().isVisible();
    expect(nimaFirst || (await mustAct(tara).first().isVisible())).toBe(true);
  }).toPass({ timeout: 60_000 });
  const [slow, other] = nimaFirst ? [nima, tara] : [tara, nima];
  const SLOW = nimaFirst ? NIMA : TARA;
  const counting = slow.locator(".my-seat.is-count");
  const seconds = slow.locator(".my-seat__seconds");

  // The turn is young: it looks like a table with no timer.
  await expect(counting).toHaveCount(0);
  await expect(seconds).toHaveText("");
  // In the last minute the countdown is there, from 60.
  await expect(counting).toBeVisible({ timeout: 30_000 });
  const left = Number(await seconds.textContent());
  expect(left).toBeLessThanOrEqual(60);
  expect(left).toBeGreaterThan(50);
  // The other person never has a countdown for a turn that is not theirs.
  await expect(other.locator(".my-seat.is-count")).toHaveCount(0);

  // When the time is up, the game plays for the slow one and says so
  // to both.
  await Promise.all([
    expect(cloth(slow).getByText("You ran out of time")).toBeVisible({
      timeout: 80_000,
    }),
    expect(cloth(other).getByText(`${SLOW.name} ran out of time`)).toBeVisible({
      timeout: 80_000,
    }),
  ]);
});
