import { render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { App } from "../src/App.tsx";
import { fakeServer } from "./support/fakeServer.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

test("the sample pages need no server", () => {
  window.history.replaceState(null, "", "/sample");
  render(<App />);
  expect(screen.getByRole("heading", { name: "Tables" })).toBeTruthy();
  // Links inside the sample pages stay inside them.
  expect(
    screen
      .getByRole("link", { name: "Back to your seat" })
      .getAttribute("href"),
  ).toBe("/sample/tables/t1");
});

test("the gallery has its own address and asks the server nothing", () => {
  const server = fakeServer({});
  window.history.replaceState(null, "", "/gallery");
  render(<App />);
  expect(screen.getByRole("heading", { name: "Design system" })).toBeTruthy();
  expect(server.calls).toEqual([]);
});
