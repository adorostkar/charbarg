import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TOAST_MS, ToastProvider, useToast } from "../../src/ui/Toast.tsx";

function Probe() {
  const toast = useToast();
  return (
    <>
      <button onClick={() => toast("First")}>one</button>
      <button onClick={() => toast("Second")}>two</button>
    </>
  );
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test("a toast shows for a short time, and a new one starts the time again", () => {
  render(
    <ToastProvider>
      <Probe />
    </ToastProvider>,
  );
  const toast = screen.getByRole("status");
  expect(toast.classList.contains("is-on")).toBe(false);

  act(() => screen.getByText("one").click());
  expect(toast.textContent).toBe("First");
  expect(toast.classList.contains("is-on")).toBe(true);

  act(() => vi.advanceTimersByTime(TOAST_MS - 100));
  act(() => screen.getByText("two").click());
  expect(toast.textContent).toBe("Second");

  act(() => vi.advanceTimersByTime(TOAST_MS - 100));
  expect(toast.classList.contains("is-on")).toBe(true);
  act(() => vi.advanceTimersByTime(100));
  expect(toast.classList.contains("is-on")).toBe(false);
});
