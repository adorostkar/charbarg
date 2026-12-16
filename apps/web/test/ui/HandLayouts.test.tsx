import type { Card } from "@charbarg/engine";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import { LayoutProvider } from "../../src/layout/LayoutMode.tsx";
import type { HandLayout } from "@charbarg/protocol";
import {
  handRows,
  HandLayoutContext,
  HandLiftContext,
} from "../../src/ui/handLayout.ts";
import { Hand } from "../../src/ui/PlayingCard.tsx";

const euro = { code: "EUR", decimals: 2 };
/** 13 cards as the table shows them: 4 spades, then 3 of each other suit. */
// prettier-ignore
const THIRTEEN: Card[] = [
  "AS", "KS", "9S", "4S", "QH", "TH", "5H", "AC", "TC", "7C", "JD", "6D", "3D",
];

/** How a table asks for a layout, and what a sample page lifts. */
interface Asked {
  layout: HandLayout;
  lift?: Card;
}

function hand(
  sample: Asked,
  more: {
    onPlay?: (card: Card) => void;
    cards?: readonly Card[];
    desktop?: boolean;
    picked?: readonly Card[];
  } = {},
) {
  const cards = more.cards ?? THIRTEEN;
  return (
    <I18nProvider currency={euro} lang="en">
      <LayoutProvider force={more.desktop ? "desktop" : "phone"}>
        <HandLayoutContext.Provider value={sample.layout}>
          <HandLiftContext.Provider value={sample.lift ?? null}>
            <Hand
              cards={cards}
              playable={cards}
              picked={more.picked}
              onPlay={more.onPlay ?? (() => {})}
            />
          </HandLiftContext.Provider>
        </HandLayoutContext.Provider>
      </LayoutProvider>
    </I18nProvider>
  );
}

const card = (name: string) => screen.getByRole("button", { name });
const row = () => document.querySelector<HTMLElement>(".hand")!;
const lifted = () =>
  [...document.querySelectorAll(".hand .is-picked")].map((one) =>
    one.getAttribute("aria-label"),
  );
/** How many cards lie in each row of the layout with two rows. */
const rowSizes = () =>
  [...document.querySelectorAll(".hand__row")].map(
    (one) => one.querySelectorAll(".playing-card").length,
  );

describe("the rows of a hand in the layout with two rows", () => {
  test("9 cards or fewer are one row", () => {
    expect(handRows(THIRTEEN.slice(0, 9))).toEqual([THIRTEEN.slice(0, 9)]);
    expect(handRows([])).toEqual([[]]);
  });

  test("the second row starts with a suit, at the place nearest to the middle", () => {
    // Spades and hearts, then clubs and diamonds.
    expect(handRows(THIRTEEN)).toEqual([
      THIRTEEN.slice(0, 7),
      THIRTEEN.slice(7),
    ]);
    // 4 spades, 6 hearts, a club and a diamond: the spades are a row.
    // prettier-ignore
    const twelve: Card[] = [
      "AS", "JS", "6S", "4S", "AH", "QH", "TH", "9H", "7H", "5H", "KC", "KD",
    ];
    expect(handRows(twelve).map((one) => one.length)).toEqual([4, 8]);
  });

  test("a suit is cut in two only when a row would be longer than 9 cards", () => {
    // prettier-ignore
    const long: Card[] = [
      "AS", "KS", "QS", "JS", "TS", "9S", "8S", "7S", "6S", "5S", "AH", "KH", "QH",
    ];
    expect(handRows(long).map((one) => one.length)).toEqual([7, 6]);
    expect(handRows(long).flat()).toEqual(long);
  });
});

test("with no table around it, a hand lies as a new person gets it: in two rows", () => {
  render(
    <I18nProvider currency={euro} lang="en">
      <Hand cards={THIRTEEN} playable={THIRTEEN} onPlay={() => {}} />
    </I18nProvider>,
  );
  expect(row().className).toBe("hand hand--rows");
  expect(rowSizes()).toEqual([7, 6]);
});

test.each(["big", "fan", "rows"] as const)(
  "the layout %s keeps the two taps and the order of the cards",
  async (layout) => {
    const onPlay = vi.fn();
    render(hand({ layout }, { onPlay }));
    expect(row().classList.contains(`hand--${layout}`)).toBe(true);
    const names = screen
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label"));
    expect(names.slice(0, 5)).toEqual([
      "A Spades",
      "K Spades",
      "9 Spades",
      "4 Spades",
      "Q Hearts",
    ]);
    expect(names).toHaveLength(13);

    await userEvent.click(card("10 Hearts"));
    expect(onPlay).not.toHaveBeenCalled();
    expect(lifted()).toEqual(["10 Hearts"]);
    // A tap on another card lifts that one.
    await userEvent.click(card("7 Clubs"));
    expect(lifted()).toEqual(["7 Clubs"]);
    await userEvent.click(card("7 Clubs"));
    expect(onPlay).toHaveBeenCalledExactlyOnceWith("7C");
    expect(lifted()).toEqual([]);
  },
);

test("one row tells its styles the number of cards, and a fan the place of each", () => {
  const page = render(hand({ layout: "big" }));
  expect(row().style.getPropertyValue("--n")).toBe("13");
  page.rerender(hand({ layout: "fan" }));
  expect(row().style.getPropertyValue("--n")).toBe("13");
  const places = [...document.querySelectorAll<HTMLElement>(".hand__slot")].map(
    (slot) => slot.style.getPropertyValue("--i"),
  );
  expect(places).toEqual(THIRTEEN.map((_, at) => String(at)));
});

test("two rows: more than 9 cards on the phone, the plain row on desktop", () => {
  const page = render(hand({ layout: "rows" }));
  expect(rowSizes()).toEqual([7, 6]);
  // Each row knows its own number of cards.
  const counts = [...document.querySelectorAll<HTMLElement>(".hand__row")].map(
    (one) => one.style.getPropertyValue("--n"),
  );
  expect(counts).toEqual(["7", "6"]);
  page.rerender(hand({ layout: "rows" }, { cards: THIRTEEN.slice(0, 9) }));
  expect(rowSizes()).toEqual([9]);
  // On desktop this layout is the plain row.
  page.rerender(hand({ layout: "rows" }, { desktop: true }));
  expect(rowSizes()).toEqual([]);
  expect(row().className).toBe("hand");
});

test("a sample page can open with one card lifted: one tap then plays it", async () => {
  const onPlay = vi.fn();
  render(hand({ layout: "big", lift: "TH" }, { onPlay }));
  expect(lifted()).toEqual(["10 Hearts"]);
  await userEvent.click(card("10 Hearts"));
  expect(onPlay).toHaveBeenCalledExactlyOnceWith("TH");
});

test("a hand to choose several cards from keeps its own layout", () => {
  render(hand({ layout: "rows", lift: "TH" }, { picked: ["AS"] }));
  expect(row().className).toBe("hand hand--choose");
  expect(document.querySelectorAll(".hand__row")).toHaveLength(0);
  expect(lifted()).toEqual(["A Spades"]);
});
