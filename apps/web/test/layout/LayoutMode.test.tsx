import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { LayoutProvider, useLayoutMode } from "../../src/layout/LayoutMode.tsx";

function Probe() {
  return <p>{useLayoutMode()}</p>;
}

/** A stand-in for the window width check, which jsdom does not have. */
function fakeWindow(wide: boolean) {
  const listeners = new Set<() => void>();
  const query = {
    matches: wide,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  };
  vi.stubGlobal("matchMedia", () => query);
  return (next: boolean) => {
    query.matches = next;
    listeners.forEach((fn) => fn());
  };
}

afterEach(() => vi.unstubAllGlobals());

test("the layout follows the window: desktop at 900 px and wider", () => {
  const resize = fakeWindow(true);
  const { container } = render(
    <LayoutProvider>
      <Probe />
    </LayoutProvider>,
  );
  expect(screen.getByText("desktop")).toBeTruthy();
  expect(container.querySelector(".layout.is-desktop")).toBeTruthy();

  act(() => resize(false));
  expect(screen.getByText("phone")).toBeTruthy();
  expect(container.querySelector(".layout.is-phone")).toBeTruthy();
  expect(container.querySelector(".is-desktop")).toBeNull();
});

test("a forced phone layout stays in a wide window", () => {
  fakeWindow(true);
  const { container } = render(
    <LayoutProvider force="phone">
      <Probe />
    </LayoutProvider>,
  );
  expect(screen.getByText("phone")).toBeTruthy();
  expect(container.querySelector(".is-desktop")).toBeNull();
});
