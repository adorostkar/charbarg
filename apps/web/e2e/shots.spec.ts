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
  { name: "charbarg-two", path: "/sample/charbarg/moments/two" },
  { name: "charbarg-four", path: "/sample/charbarg/moments/four" },
  { name: "charbarg-three", path: "/sample/charbarg/moments/three" },
  { name: "charbarg-choose", path: "/sample/charbarg/moments/choose" },
  { name: "charbarg-stay", path: "/sample/charbarg/moments/stay" },
  { name: "charbarg-capture", path: "/sample/charbarg/moments/capture" },
  { name: "charbarg-sur", path: "/sample/charbarg/moments/sur" },
  { name: "charbarg-count", path: "/sample/charbarg/moments/count" },
  { name: "charbarg-match-end", path: "/sample/charbarg/moments/match-end" },
  { name: "charbarg-wait", path: "/sample/charbarg/moments/wait" },
  { name: "charbarg-wait-two", path: "/sample/charbarg/moments/wait-two" },
  { name: "shelem-bid", path: "/sample/shelem/moments/bid" },
  { name: "shelem-bid-wait", path: "/sample/shelem/moments/bid-wait" },
  { name: "shelem-last-call", path: "/sample/shelem/moments/last-call" },
  { name: "shelem-all-passed", path: "/sample/shelem/moments/all-passed" },
  {
    name: "shelem-all-passed-note",
    path: "/sample/shelem/moments/all-passed-note",
  },
  { name: "shelem-widow", path: "/sample/shelem/moments/widow" },
  { name: "shelem-widow-wait", path: "/sample/shelem/moments/widow-wait" },
  { name: "shelem-lead", path: "/sample/shelem/moments/lead" },
  { name: "shelem-play", path: "/sample/shelem/moments/play" },
  { name: "shelem-watch", path: "/sample/shelem/moments/watch" },
  { name: "shelem-made", path: "/sample/shelem/moments/made" },
  { name: "shelem-fail", path: "/sample/shelem/moments/fail" },
  { name: "shelem-match-end", path: "/sample/shelem/moments/match-end" },
  {
    name: "shelem-match-end-lost",
    path: "/sample/shelem/moments/match-end-lost",
  },
  { name: "shelem-wait", path: "/sample/shelem/moments/wait" },
  { name: "shelem-timed-out", path: "/sample/shelem/moments/timed-out" },
  {
    name: "shelem-timed-out-other",
    path: "/sample/shelem/moments/timed-out-other",
  },
  { name: "poker-play", path: "/sample/poker/moments/play" },
  { name: "poker-nine", path: "/sample/poker/moments/nine" },
  { name: "poker-allin", path: "/sample/poker/moments/allin" },
  { name: "poker-show", path: "/sample/poker/moments/show" },
  { name: "poker-rebuy", path: "/sample/poker/moments/rebuy" },
  { name: "poker-sit", path: "/sample/poker/moments/sit" },
  { name: "poker-away", path: "/sample/poker/moments/away" },
  { name: "poker-omaha", path: "/sample/poker/moments/omaha" },
  { name: "poker-draw", path: "/sample/poker/moments/draw" },
  { name: "poker-before", path: "/sample/poker/moments/before" },
  { name: "poker-late", path: "/sample/poker/moments/late" },
  { name: "poker-lost", path: "/sample/poker/moments/lost" },
  { name: "poker-seats-2", path: "/sample/poker/moments/seats-2" },
  { name: "poker-seats-3", path: "/sample/poker/moments/seats-3" },
  { name: "poker-seats-4", path: "/sample/poker/moments/seats-4" },
  { name: "poker-seats-5", path: "/sample/poker/moments/seats-5" },
  { name: "poker-seats-7", path: "/sample/poker/moments/seats-7" },
  { name: "poker-seats-8", path: "/sample/poker/moments/seats-8" },
  { name: "spades-bid", path: "/sample/spades/moments/bid" },
  { name: "spades-bid-wait", path: "/sample/spades/moments/bid-wait" },
  { name: "spades-blind", path: "/sample/spades/moments/blind" },
  { name: "spades-blind-wait", path: "/sample/spades/moments/blind-wait" },
  { name: "spades-lead", path: "/sample/spades/moments/lead" },
  { name: "spades-play", path: "/sample/spades/moments/play" },
  { name: "spades-watch", path: "/sample/spades/moments/watch" },
  { name: "spades-end", path: "/sample/spades/moments/end" },
  { name: "spades-end-nil", path: "/sample/spades/moments/end-nil" },
  { name: "spades-match-end", path: "/sample/spades/moments/match-end" },
  { name: "spades-wait", path: "/sample/spades/moments/wait" },
  { name: "spades-timed-out", path: "/sample/spades/moments/timed-out" },
  {
    name: "spades-timed-out-other",
    path: "/sample/spades/moments/timed-out-other",
  },
  { name: "twenty-one-bet", path: "/sample/twenty-one/moments/bet" },
  {
    name: "twenty-one-insurance",
    path: "/sample/twenty-one/moments/insurance",
  },
  { name: "twenty-one-play", path: "/sample/twenty-one/moments/play" },
  { name: "twenty-one-split", path: "/sample/twenty-one/moments/split" },
  { name: "twenty-one-end", path: "/sample/twenty-one/moments/end" },
  { name: "twenty-one-refill", path: "/sample/twenty-one/moments/refill" },
  { name: "twenty-one-next", path: "/sample/twenty-one/moments/next" },
  { name: "twenty-one-watch", path: "/sample/twenty-one/moments/watch" },
  { name: "twenty-one-away", path: "/sample/twenty-one/moments/away" },
  { name: "twenty-one-wait", path: "/sample/twenty-one/moments/wait" },
  { name: "sign-in", path: "/sample/signin" },
  { name: "forgot-password", path: "/sample/forgot-password" },
  { name: "link-sent", path: "/sample/link-sent" },
  { name: "new-password", path: "/sample/reset-password" },
  { name: "sign-up", path: "/sample/join" },
  { name: "guest", path: "/sample/guest" },
  { name: "admin", path: "/sample/admin" },
  { name: "gallery", path: "/gallery" },
  // The samples of larger cards in the middle: a trick of 4 and of 2.
  ...["today", "1", "2", "3"].flatMap((size) =>
    ["two", "four"].map((cards) => ({
      name: `middle-${size}-trick-${cards}`,
      path: `/sample/middle/${size}/moments/trick-${cards}`,
    })),
  ),
  // The samples of a larger hand: every layout, hand and state.
  ...["now", "a", "b", "c"].flatMap((layout) =>
    ["13", "12", "8"].flatMap((cards) =>
      ["rest", "lifted", "follow"].map((state) => ({
        name: `hand-${layout}-${cards}-${state}`,
        path: `/sample/hand/${layout}/${cards}/${state}`,
      })),
    ),
  ),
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

    // A hand of 13 cards, and larger cards in the middle, are tight on
    // a small phone: 320 px wide.
    if (name.startsWith("hand-") || name.startsWith("middle-")) {
      test(`${name}, small phone, ${lang}`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 568 });
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.goto(`${path}?lang=${lang}`);
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({
          path: `shots/${name}-small-${lang}.png`,
          fullPage: true,
        });
      });
    }
  }
}
