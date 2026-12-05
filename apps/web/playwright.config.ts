import { defineConfig, devices } from "@playwright/test";

/**
 * Browser checks for the web app. They are not part of `npm test`.
 *
 * - `npm run e2e`: a few light checks in a real browser.
 * - `npm run shots`: saves pictures of every page in `shots/`, for review.
 *   The pictures are not compared with anything.
 *
 * Both start the dev server on their own port. Set WEB_E2E_PORT to use
 * another port.
 */
const port = Number(process.env.WEB_E2E_PORT ?? 5199);
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results",
  fullyParallel: true,
  reporter: "list",
  use: { ...devices["Desktop Chrome"], baseURL },
  projects: [
    { name: "checks", testMatch: "checks.spec.ts" },
    { name: "shots", testMatch: "shots.spec.ts" },
  ],
  webServer: {
    // A developer may have the dev server open. This one runs beside it.
    command: `npm run dev -- --port ${port} --strictPort --bypass-lock`,
    url: baseURL,
    reuseExistingServer: true,
  },
});
