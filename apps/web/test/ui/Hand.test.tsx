import type { Card } from "@charbarg/engine";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import type { Lang } from "../../src/i18n/format.ts";
import { CardBack, Hand } from "../../src/ui/PlayingCard.tsx";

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

test("a game that asks to choose first marks the card I chose", () => {
  render(
    <I18nProvider currency={euro} lang="en">
      <Hand
        cards={["4C", "7D", "KS"]}
        playable={["4C", "7D", "KS"]}
        picked="7D"
        apart
        onPlay={() => {}}
      />
    </I18nProvider>,
  );
  expect(card("7 Diamonds").getAttribute("aria-pressed")).toBe("true");
  expect(card("7 Diamonds").classList.contains("is-picked")).toBe(true);
  expect(card("4 Clubs").getAttribute("aria-pressed")).toBe("false");
  expect(
    document.querySelector(".hand")!.classList.contains("hand--apart"),
  ).toBe(true);
});

test("a game that asks to choose several marks each card I chose", async () => {
  const onPlay = vi.fn();
  render(
    <I18nProvider currency={euro} lang="en">
      <Hand
        cards={["4C", "7D", "KS"]}
        playable={["4C", "7D", "KS"]}
        picked={["4C", "KS"]}
        label="My cards"
        className="two-rows"
        cardClass={(one) => one === "7D" && "is-new"}
        onPlay={onPlay}
      />
    </I18nProvider>,
  );
  const pressed = ["4 Clubs", "7 Diamonds", "K Spades"].map((name) =>
    card(name).getAttribute("aria-pressed"),
  );
  expect(pressed).toEqual(["true", "false", "true"]);
  expect(card("K Spades").classList.contains("is-picked")).toBe(true);
  expect(card("7 Diamonds").classList.contains("is-new")).toBe(true);
  // The row says that it is for choosing, and takes the extras.
  const row = screen.getByRole("group", { name: "My cards" });
  expect(row.className).toBe("hand hand--choose two-rows");
  // A tap on a chosen card goes out like any other: the game puts it back.
  await userEvent.click(card("K Spades"));
  expect(onPlay).toHaveBeenCalledWith("KS");
});

test("a hand with no choosing has no pressed state", () => {
  render(hand(["AC"]));
  expect(card("A Clubs").hasAttribute("aria-pressed")).toBe(false);
});

test("a card that lies face down carries what is put on it", () => {
  render(
    <I18nProvider currency={euro} lang="en">
      <CardBack>
        <b>28</b>
      </CardBack>
    </I18nProvider>,
  );
  const back = document.querySelector(".playing-card--back")!;
  expect(back.textContent).toBe("28");
});
