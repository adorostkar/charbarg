import { render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { App } from "../../src/App.tsx";
import { fakeServer } from "../support/fakeServer.ts";

/** A wide window: without the preview this gives the desktop layout. */
function wideWindow() {
  fakeServer({ "GET /api/session": { user: null } });
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

test("an address under /phone shows the phone layout in a box, also in a wide window", () => {
  wideWindow();
  window.history.replaceState(null, "", "/phone/gallery");
  const { container } = render(<App />);
  const box = container.querySelector(".phone-box");
  expect(box).toBeTruthy();
  expect(box!.querySelector(".layout.is-phone")).toBeTruthy();
  expect(container.querySelector(".is-desktop")).toBeNull();
  // The page is in the same document as the box: there is no frame.
  expect(box!.querySelector("iframe")).toBeNull();
  expect(box!.querySelector("[data-scroll-root] .gallery")).toBeTruthy();
});

test("other addresses show the app in the whole window", () => {
  wideWindow();
  window.history.replaceState(null, "", "/gallery");
  const { container } = render(<App />);
  expect(container.querySelector(".phone-box")).toBeNull();
  expect(container.querySelector(".layout.is-desktop")).toBeTruthy();
});

test("links inside the preview stay inside the preview", () => {
  window.history.replaceState(null, "", "/phone/sample");
  const { container } = render(<App />);
  expect(container.querySelector("a.brand")?.getAttribute("href")).toBe(
    "/phone/sample",
  );
  expect(container.querySelector(".phone-box .lobby")).toBeTruthy();
});
