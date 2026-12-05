import { test } from "@playwright/test";
import { DESKTOP, LANGS, SIZES } from "./sizes.ts";

/**
 * Saves a picture of every page at phone and desktop size, in English and
 * in Persian, in `shots/`. The pages show sample data and need no server. Use them to compare with the mockup in
 * design/tilework. Nothing is checked here.
 */
const PAGES = [
  { name: "lobby", path: "/sample" },
  { name: "stats", path: "/sample/stats" },
  { name: "table", path: "/sample/tables/t1" },
  { name: "table-before-the-game", path: "/sample/moments/wait" },
  { name: "table-before-the-game-bots", path: "/sample/moments/wait-bots" },
  { name: "table-first-hakem", path: "/sample/moments/deal" },
  { name: "table-trump-i-choose", path: "/sample/moments/trump" },
  { name: "table-trump-i-wait", path: "/sample/moments/trump-wait" },
  { name: "table-hand-end", path: "/sample/moments/hand-end" },
  { name: "table-hand-end-kot", path: "/sample/moments/hand-end-kot" },
  {
    name: "table-hand-end-hakem-koti",
    path: "/sample/moments/hand-end-hakem-koti",
  },
  { name: "table-match-end", path: "/sample/moments/match-end" },
  {
    name: "table-match-end-no-stake",
    path: "/sample/moments/match-end-no-stake",
  },
  { name: "table-player-left-bot", path: "/sample/moments/left-bot" },
  { name: "table-player-left-match-ended", path: "/sample/moments/left-end" },
  { name: "table-lost-connection", path: "/sample/moments/lost-connection" },
  { name: "table-offline", path: "/sample/moments/offline" },
  { name: "sign-in", path: "/sample/signin" },
  { name: "forgot-password", path: "/sample/forgot-password" },
  { name: "link-sent", path: "/sample/link-sent" },
  { name: "new-password", path: "/sample/reset-password" },
  { name: "sign-up", path: "/sample/join" },
  { name: "guest", path: "/sample/guest" },
  { name: "admin", path: "/sample/admin" },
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
      await page.goto(`/phone${path}?lang=${lang}`);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `shots/${name}-phone-preview-${lang}.png`,
      });
    });
  }
}
