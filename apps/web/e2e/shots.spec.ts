import { test } from "@playwright/test";
import { DESKTOP, LANGS, SIZES } from "./sizes.ts";

/**
 * Saves a picture of every page at phone and desktop size, in English and
 * in Persian, in `shots/`. Use them to compare with the mockup in
 * design/tilework. Nothing is checked here.
 */
const PAGES = [
  { name: "lobby", path: "/" },
  { name: "stats", path: "/stats" },
  { name: "table", path: "/tables/t1" },
  { name: "gallery", path: "/gallery" },
];

for (const { name, path } of PAGES) {
  for (const lang of LANGS) {
    for (const [sizeName, size] of Object.entries(SIZES)) {
      test(`${name}, ${sizeName}, ${lang}`, async ({ page }) => {
        await page.setViewportSize(size);
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.goto(`${path}?lang=${lang}`);
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({
          path: `shots/${name}-${sizeName}-${lang}.png`,
          fullPage: true,
        });
      });
    }

    test(`${name}, phone preview in a wide window, ${lang}`, async ({
      page,
    }) => {
      await page.setViewportSize(DESKTOP);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(`/phone${path === "/" ? "" : path}?lang=${lang}`);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `shots/${name}-phone-preview-${lang}.png`,
      });
    });
  }
}
