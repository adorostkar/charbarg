import { afterEach, expect, test } from "vitest";
import { isHomeScreenApp, markHomeScreenApp } from "../src/homeScreenApp.ts";

/** A window as a phone gives it: opened from an icon, or in a browser. */
const win = (standalone: boolean | undefined, displayMode: boolean) =>
  ({
    navigator: { standalone },
    matchMedia: (query: string) => ({
      matches: query === "(display-mode: standalone)" && displayMode,
    }),
    document,
  }) as unknown as Window;

afterEach(() => document.documentElement.classList.remove("is-app"));

test("a page in a browser is no app, and gets no mark", () => {
  expect(isHomeScreenApp(win(false, false))).toBe(false);
  expect(isHomeScreenApp(win(undefined, false))).toBe(false);
  markHomeScreenApp(win(false, false));
  expect(document.documentElement.classList.contains("is-app")).toBe(false);
});

test("a page opened from the home screen is marked, so the styles keep it clear of the status bar", () => {
  // An icon made before the site had a manifest: only the phone says so.
  expect(isHomeScreenApp(win(true, false))).toBe(true);
  // An icon made with the manifest, on any phone.
  expect(isHomeScreenApp(win(undefined, true))).toBe(true);
  markHomeScreenApp(win(true, false));
  expect(document.documentElement.classList.contains("is-app")).toBe(true);
});

test("the real window of the tests is a browser", () => {
  markHomeScreenApp();
  expect(document.documentElement.classList.contains("is-app")).toBe(false);
});
