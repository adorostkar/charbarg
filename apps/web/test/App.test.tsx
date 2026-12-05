import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { App } from "../src/App.tsx";

test("the app starts and shows the gallery", () => {
  render(<App />);
  expect(screen.getByRole("heading", { name: "Design system" })).toBeTruthy();
});
