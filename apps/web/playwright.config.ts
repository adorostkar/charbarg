import { defineConfig, devices } from "@playwright/test";
import { API_URL, WEB_PORT, WEB_URL } from "./e2e/server.ts";

/**
 * Checks in a real browser. They are not part of `npm test`.
 *
 * - `npm run e2e`: the checks. `checks` looks at the gallery and the
 *   sample pages. `site` plays the real site against the real server
 *   with a fresh database. `play` is live play: two people, two bots and
 *   a watcher play a hand of Hokm.
 * - `npm run e2e:match`: two people play a whole match of Hokm. It takes
 *   some minutes.
 * - `npm run shots`: saves pictures of every sample page in `shots/`, for
 *   review. The pictures are not compared with anything.
 *
 * Both start the web app and the server on their own ports. Set
 * WEB_E2E_PORT and API_E2E_PORT to use other ports.
 */
export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results",
  fullyParallel: true,
  reporter: "list",
  use: { ...devices["Desktop Chrome"], baseURL: WEB_URL },
  projects: [
    { name: "checks", testMatch: "checks.spec.ts" },
    // One story after the other: they share the database of the run.
    { name: "site", testMatch: "site.spec.ts", fullyParallel: false },
    // A page whose live connection hangs. It runs after `site`, which
    // counts the members of the site. The second one is the same story
    // in Firefox: it has its own command, `e2e:firefox`, and needs
    // `npx playwright install firefox` once.
    { name: "waiting", testMatch: "waiting.spec.ts", dependencies: ["site"] },
    {
      name: "waiting-firefox",
      testMatch: "waiting.spec.ts",
      use: { ...devices["Desktop Firefox"], baseURL: WEB_URL },
      dependencies: ["site"],
    },
    // My account: a new name, a new password, the other devices.
    { name: "account", testMatch: "account.spec.ts", dependencies: ["site"] },
    // Invites per person: a number of their own, a renewal, and 0.
    { name: "invites", testMatch: "invites.spec.ts", dependencies: ["site"] },
    // Members invited from a list: the note, the mail, the mark.
    { name: "members", testMatch: "members.spec.ts", dependencies: ["site"] },
    // The host arranges the seats before a match: a swap, a mix.
    { name: "seats", testMatch: "seats.spec.ts", dependencies: ["site"] },
    // Live play. It runs after `site`: both use the one server of the run.
    // Then a Hokm table with a light shuffle.
    {
      name: "play",
      testMatch: ["play.spec.ts", "shuffle.spec.ts"],
      fullyParallel: false,
      dependencies: ["site"],
    },
    // Charbarg, live: two people, a watcher, and a table of three.
    {
      name: "charbarg",
      testMatch: "charbarg.spec.ts",
      fullyParallel: false,
      dependencies: ["play"],
    },
    // 21, live: one person alone, a second who sits down in a round,
    // and a watcher. Then rounds with cards that are known before: out
    // of chips, a double, insurance, a split, five people.
    {
      name: "twenty-one",
      testMatch: ["twenty-one.spec.ts", "twenty-one-cards.spec.ts"],
      fullyParallel: false,
      dependencies: ["site"],
    },
    // A whole match of Charbarg. It takes minutes: its own command.
    {
      name: "charbarg-match",
      testMatch: ["charbarg-match.spec.ts", "charbarg-per-shodam.spec.ts"],
      dependencies: ["site"],
    },
    // A whole match. It takes minutes, so it has its own command.
    { name: "match", testMatch: "match.spec.ts", dependencies: ["play"] },
    // A turn that takes very long at a table with no turn timer. It
    // needs a server with a short limit: its own command sets it.
    { name: "idle", testMatch: "idle.spec.ts" },
    // Shelem: its sample pages, and a hand of live play on the server.
    // A whole match takes minutes, so it has its own command.
    {
      name: "shelem",
      testMatch: [
        "shelem.spec.ts",
        "shelem-sample.spec.ts",
        "shelem-stories.spec.ts",
      ],
      fullyParallel: false,
      dependencies: ["site"],
    },
    {
      name: "shelem-match",
      testMatch: "shelem-match.spec.ts",
      dependencies: ["site"],
    },
    // Poker: its sample pages, and live play on the server.
    {
      name: "poker",
      testMatch: [
        "poker.spec.ts",
        "poker-more.spec.ts",
        "poker-pots.spec.ts",
        "poker-debts.spec.ts",
        "poker-sample.spec.ts",
      ],
      fullyParallel: false,
      dependencies: ["site"],
    },
    // Spades: the same as for Shelem.
    {
      name: "spades",
      testMatch: [
        "spades.spec.ts",
        "spades-sample.spec.ts",
        "spades-stories.spec.ts",
      ],
      fullyParallel: false,
      dependencies: ["site"],
    },
    {
      name: "spades-match",
      testMatch: "spades-match.spec.ts",
      dependencies: ["site"],
    },
    { name: "shots", testMatch: "shots.spec.ts" },
  ],
  webServer: [
    {
      command: "node e2e/start-server.ts",
      url: `${API_URL}/api/session`,
      reuseExistingServer: false,
    },
    {
      // A developer may have the dev server open. This one runs beside it.
      command: `npm run dev -- --port ${WEB_PORT} --strictPort --bypass-lock`,
      url: WEB_URL,
      env: { API_TARGET: API_URL },
      reuseExistingServer: false,
    },
  ],
});
