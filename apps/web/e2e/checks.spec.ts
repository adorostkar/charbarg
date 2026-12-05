import { expect, test, type Page } from "@playwright/test";
import { DESKTOP, PHONE } from "./sizes.ts";

/** The 2 px saffron focus mark with a 2 px gap, as the design asks. */
const FOCUS_MARK = "solid 2px rgb(224, 161, 31)";

async function openGallery(page: Page, path = "/gallery?lang=en") {
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready);
}

test("the gallery opens with no errors and with both fonts", async ({
  page,
}) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  await openGallery(page);
  await expect(
    page.getByRole("heading", { name: "Design system" }),
  ).toBeVisible();
  const fonts = await page.evaluate(() => ({
    royale: document.fonts.check('600 20px "ROYALE"', "TABLES"),
    vazirmatn: document.fonts.check('400 15px "Vazirmatn"', "میز"),
  }));
  expect(fonts).toEqual({ royale: true, vazirmatn: true });
  expect(problems).toEqual([]);
});

test("the language button turns the page right to left and back", async ({
  page,
}) => {
  await openGallery(page);
  const html = page.locator("html");
  await expect(html).toHaveAttribute("dir", "ltr");
  await page.getByRole("button", { name: "فارسی" }).first().click();
  await expect(html).toHaveAttribute("dir", "rtl");
  await expect(html).toHaveAttribute("lang", "fa");
  await page.getByRole("button", { name: "English" }).first().click();
  await expect(html).toHaveAttribute("dir", "ltr");
});

test.describe("layout", () => {
  test("a wide window gets the desktop layout", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await openGallery(page);
    await expect(page.locator(".layout")).toHaveClass(/is-desktop/);
    await expect(page.locator(".topbar__nav")).toBeVisible();
  });

  test("a narrow window gets the phone layout", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await openGallery(page);
    await expect(page.locator(".layout")).toHaveClass(/is-phone/);
    await expect(page.locator(".topbar__nav")).toBeHidden();
  });

  test("the phone preview shows the phone layout in a wide window", async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await openGallery(page, "/phone/gallery?lang=en");
    await expect(page.locator(".layout")).toHaveClass(/is-phone/);
    const box = await page.locator(".phone-box").boundingBox();
    expect(box?.width).toBe(PHONE.width);

    // A sheet is in the top layer of the browser. It must still open
    // inside the box.
    await page.getByRole("button", { name: "New table" }).last().click();
    const sheet = await page.getByRole("dialog").boundingBox();
    expect(sheet?.x).toBe(box?.x);
    expect(sheet?.width).toBe(PHONE.width);
    expect(sheet!.y + sheet!.height).toBeCloseTo(box!.y + box!.height, 0);
  });
});

test.describe("keyboard", () => {
  test("every control reached with Tab shows the focus mark", async ({
    page,
  }) => {
    await openGallery(page);
    for (let stop = 0; stop < 40; stop++) {
      await page.keyboard.press("Tab");
      const outline = await page.evaluate(() => {
        const style = getComputedStyle(document.activeElement!);
        return `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`;
      });
      expect(outline, `tab stop ${stop + 1}`).toBe(FOCUS_MARK);
    }
  });

  test("a sheet takes the focus, closes with Escape and gives the focus back", async ({
    page,
  }) => {
    await openGallery(page);
    const opener = page.getByRole("button", { name: "New table" }).last();
    await opener.focus();
    await page.keyboard.press("Enter");
    const sheet = page.getByRole("dialog", { name: "New table" });
    await expect(sheet).toBeVisible();
    expect(
      await page.evaluate(() => !!document.activeElement?.closest("dialog")),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(opener).toBeFocused();
  });

  test("Enter plays a card I may play", async ({ page }) => {
    await openGallery(page);
    await page.getByRole("button", { name: "7 Clubs" }).first().focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("onPlay: 7C")).toBeVisible();
  });
});

test("with reduced motion nothing moves, and the turn outline is a steady line", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openGallery(page);
  const ring = page.locator(".seat-mark.is-turn .seat-mark__ring").first();
  await expect(ring).toHaveCSS("animation-name", "none");
  await expect(ring).toHaveCSS("opacity", "1");
  await expect(page.locator(".btn").first()).toHaveCSS(
    "transition-duration",
    "0s",
  );
});
