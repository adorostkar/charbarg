import type { Card } from "@charbarg/engine";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import type { Lang } from "../../src/i18n/format.ts";
import { Hand } from "../../src/ui/PlayingCard.tsx";

const euro = { code: "EUR", decimals: 2 };
const cards: Card[] = ["KS", "QH", "AC", "7C", "TD"];

function hand(
  playable: readonly Card[] | null,
  onPlay: (card: Card) => void = () => {},
  lang: Lang = "en",
) {
  return (
    <I18nProvider currency={euro} lang={lang}>
      <Hand cards={cards} playable={playable} onPlay={onPlay} />
    </I18nProvider>
  );
}

const card = (name: string) => screen.getByRole("button", { name });

test("cards I may play are marked and the others are blocked", () => {
  render(hand(["AC", "7C"]));
  for (const name of ["A Clubs", "7 Clubs"]) {
    expect(card(name).classList.contains("is-ok")).toBe(true);
    expect(card(name).getAttribute("aria-disabled")).toBe("false");
  }
  for (const name of ["K Spades", "Q Hearts", "10 Diamonds"]) {
    expect(card(name).classList.contains("is-no")).toBe(true);
    expect(card(name).getAttribute("aria-disabled")).toBe("true");
  }
});

test("only a card I may play is played, by click or by keyboard", async () => {
  const onPlay = vi.fn();
  render(hand(["AC", "7C"], onPlay));

  await userEvent.click(card("K Spades"));
  expect(onPlay).not.toHaveBeenCalled();

  await userEvent.click(card("7 Clubs"));
  expect(onPlay).toHaveBeenLastCalledWith("7C");

  card("A Clubs").focus();
  await userEvent.keyboard("{Enter}");
  expect(onPlay).toHaveBeenLastCalledWith("AC");
  expect(onPlay).toHaveBeenCalledTimes(2);
});

test("when it is not my turn no card is marked and none can be played", async () => {
  const onPlay = vi.fn();
  render(hand(null, onPlay));
  for (const button of screen.getAllByRole("button")) {
    expect(button.classList.contains("is-ok")).toBe(false);
    expect(button.classList.contains("is-no")).toBe(false);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(button);
  }
  expect(onPlay).not.toHaveBeenCalled();
});

test("the cards keep their order and their Latin ranks in Persian", () => {
  render(hand(cards, undefined, "fa"));
  const names = screen
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-label"));
  expect(names).toEqual(["K پیک", "Q دل", "A گشنیز", "7 گشنیز", "10 خشت"]);
  expect(card("10 خشت").textContent).toBe("1010");
});
