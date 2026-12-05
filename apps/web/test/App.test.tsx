import { render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { App } from "../src/App.tsx";

afterEach(() => window.history.replaceState(null, "", "/"));

test("the app starts in the lobby", () => {
  render(<App />);
  expect(screen.getByRole("heading", { name: "Tables" })).toBeTruthy();
});

test("the gallery has its own address", () => {
  window.history.replaceState(null, "", "/gallery");
  render(<App />);
  expect(screen.getByRole("heading", { name: "Design system" })).toBeTruthy();
});
