import { render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { App } from "../../src/App.tsx";

/*
 * The samples of larger cards in the middle, at
 * /sample/middle/<size>/<a sample table>.
 */

afterEach(() => window.history.replaceState(null, "", "/"));

function open(path: string) {
  window.history.replaceState(null, "", `/sample/middle/${path}`);
  render(<App />);
}
const played = () =>
  [...document.querySelectorAll(".trick .trick__card")].map((card) =>
    card.getAttribute("aria-label"),
  );

test.each(["1", "2", "3"])(
  "size %s is the same table in a box that asks for that size",
  (size) => {
    open(`${size}/moments/trick-four`);
    const box = document.querySelector(`.middle-${size}`)!;
    expect(box.querySelector(".trick")).toBeTruthy();
    // Four cards, in the order they were played, and my ace won.
    expect(played()).toEqual(["10 Clubs", "K Clubs", "4 Clubs", "A Clubs"]);
    expect(
      document.querySelector(".trick__card.is-won")!.getAttribute("aria-label"),
    ).toBe("A Clubs");
  },
);

test("`today` is the table as the site has it, with no box that asks for a size", () => {
  open("today/moments/trick-two");
  expect(document.querySelector('[class^="middle-"]')).toBeNull();
  expect(played()).toEqual(["Q Hearts", "A Hearts"]);
});

test("the other sample tables are there in each size too", () => {
  open("2/shelem/moments/play");
  expect(document.querySelectorAll(".middle-2 .trick__card")).toHaveLength(3);
});

test("an address that names no size leads to the sample lobby", () => {
  open("9/moments/trick-four");
  expect(screen.getByRole("heading", { name: "Tables" })).toBeTruthy();
});
