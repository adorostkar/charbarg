import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test } from "vitest";
import { DEFAULT_PREFERENCES } from "@charbarg/protocol";
import { App } from "../../src/App.tsx";
import { setSamplePreferences } from "../../src/sample/people.ts";

/*
 * Sample tables for the three layouts of my hand, at
 * /sample/hand/<layout>/<cards>/<state>. Each is a real table: the
 * rules run in the page.
 */

afterEach(() => {
  window.history.replaceState(null, "", "/");
  // The sample person chose a layout on each page: back to the start.
  setSamplePreferences(DEFAULT_PREFERENCES);
});

function open(path: string) {
  window.history.replaceState(null, "", `/sample/hand/${path}`);
  render(<App />);
}

const cards = () => document.querySelectorAll(".hand .playing-card");
const card = (name: string) => screen.getByRole("button", { name });

test.each([
  ["a/13", "hand--big", 13],
  ["b/12", "hand--fan", 12],
  ["c/8", "hand--rows", 8],
] as const)("%s is my hand in that layout", (path, layout, count) => {
  open(path);
  expect(document.querySelector(".hand")!.classList.contains(layout)).toBe(
    true,
  );
  expect(cards()).toHaveLength(count);
  // I lead: every card may be played, and none is lifted.
  expect(document.querySelectorAll(".hand .is-ok")).toHaveLength(count);
  expect(document.querySelectorAll(".hand .is-picked")).toHaveLength(0);
});

test("13 cards lie in two rows, and the two taps play a card", async () => {
  open("c/13/follow");
  const rows = [...document.querySelectorAll(".hand--rows .hand__row")];
  expect(
    rows.map((row) => row.querySelectorAll(".playing-card").length),
  ).toEqual([7, 6]);
  // I must follow clubs: my three clubs, and ten dimmed cards.
  expect(screen.getByText("You must follow Clubs")).toBeTruthy();
  expect(document.querySelectorAll(".hand .is-ok")).toHaveLength(3);
  expect(document.querySelectorAll(".hand .is-no")).toHaveLength(10);

  await userEvent.click(card("A Clubs"));
  expect(screen.getByText("Tap the card again to play it")).toBeTruthy();
  expect(cards()).toHaveLength(13);
  await userEvent.click(card("A Clubs"));
  await waitFor(() => expect(cards()).toHaveLength(12));
});

test("the Shelem hand of 12 cards: I must follow spades", () => {
  open("a/12/follow");
  expect(cards()).toHaveLength(12);
  const mine = [...document.querySelectorAll(".hand .is-ok")].map((one) =>
    one.getAttribute("aria-label"),
  );
  expect(mine).toEqual(["A Spades", "J Spades", "4 Spades"]);
});

test.each(["a/13", "b/12", "c/8"])(
  "%s/lifted opens with one card lifted",
  (path) => {
    open(`${path}/lifted`);
    expect(document.querySelectorAll(".hand .is-picked")).toHaveLength(1);
    expect(screen.getByText("Tap the card again to play it")).toBeTruthy();
  },
);

test("an address that names no sample leads to the sample lobby", () => {
  open("z/13");
  expect(screen.getByRole("heading", { name: "Tables" })).toBeTruthy();
});
