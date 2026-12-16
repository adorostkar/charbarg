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
  onLift?: (card: Card | null) => void,
  held: readonly Card[] = cards,
) {
  return (
    <I18nProvider currency={euro} lang={lang}>
      <Hand cards={held} playable={playable} onPlay={onPlay} onLift={onLift} />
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

const lifted = () =>
  [...document.querySelectorAll(".hand .is-picked")].map((one) =>
    one.getAttribute("aria-label"),
  );

test("the first tap lifts a card and plays nothing, the second tap on it plays it", async () => {
  const onPlay = vi.fn();
  const onLift = vi.fn();
  render(hand(["AC", "7C"], onPlay, "en", onLift));
  // Nothing is lifted before I touch a card.
  expect(lifted()).toEqual([]);
  expect(card("7 Clubs").getAttribute("aria-pressed")).toBe("false");

  // A card I may not play is not lifted.
  await userEvent.click(card("K Spades"));
  expect(lifted()).toEqual([]);

  await userEvent.click(card("7 Clubs"));
  expect(onPlay).not.toHaveBeenCalled();
  expect(lifted()).toEqual(["7 Clubs"]);
  expect(card("7 Clubs").getAttribute("aria-pressed")).toBe("true");
  expect(onLift).toHaveBeenLastCalledWith("7C");

  await userEvent.click(card("7 Clubs"));
  expect(onPlay).toHaveBeenCalledExactlyOnceWith("7C");
  expect(lifted()).toEqual([]);
  expect(onLift).toHaveBeenLastCalledWith(null);
});

test("a tap on another card moves the lift, and only the lifted card is played", async () => {
  const onPlay = vi.fn();
  render(hand(["AC", "7C"], onPlay));
  await userEvent.click(card("7 Clubs"));
  await userEvent.click(card("A Clubs"));
  expect(lifted()).toEqual(["A Clubs"]);
  expect(onPlay).not.toHaveBeenCalled();
  await userEvent.click(card("A Clubs"));
  expect(onPlay).toHaveBeenCalledExactlyOnceWith("AC");
});

test("two quick taps on one card play it at once", async () => {
  const onPlay = vi.fn();
  render(hand(["AC", "7C"], onPlay));
  await userEvent.dblClick(card("7 Clubs"));
  expect(onPlay).toHaveBeenCalledExactlyOnceWith("7C");
});

test("a tap beside the cards I may play, or Escape, puts the card back", async () => {
  const onPlay = vi.fn();
  render(
    <>
      <p>the cloth</p>
      {hand(["AC", "7C"], onPlay)}
    </>,
  );
  await userEvent.click(card("7 Clubs"));
  await userEvent.click(screen.getByText("the cloth"));
  expect(lifted()).toEqual([]);
  // A card I may not play is beside them too.
  await userEvent.click(card("7 Clubs"));
  await userEvent.click(card("K Spades"));
  expect(lifted()).toEqual([]);
  await userEvent.click(card("7 Clubs"));
  await userEvent.keyboard("{Escape}");
  expect(lifted()).toEqual([]);
  // After it the card needs two taps again.
  await userEvent.click(card("7 Clubs"));
  expect(onPlay).not.toHaveBeenCalled();
});

test("on a table, a tap outside the cloth leaves the lifted card alone", async () => {
  render(
    <>
      <button type="button">Chat</button>
      <div className="cloth">
        <p>the cloth</p>
        {hand(["AC", "7C"])}
      </div>
    </>,
  );
  await userEvent.click(card("7 Clubs"));
  // The chat, a reaction, the microphone: about something else.
  await userEvent.click(screen.getByRole("button", { name: "Chat" }));
  expect(lifted()).toEqual(["7 Clubs"]);
  // A tap on the cloth beside the cards puts it back.
  await userEvent.click(screen.getByText("the cloth"));
  expect(lifted()).toEqual([]);
});

test("the keyboard works the same: Enter lifts the card, Enter again plays it", async () => {
  const onPlay = vi.fn();
  render(hand(["AC", "7C"], onPlay));
  card("A Clubs").focus();
  await userEvent.keyboard("{Enter}");
  expect(onPlay).not.toHaveBeenCalled();
  expect(lifted()).toEqual(["A Clubs"]);
  await userEvent.keyboard("{Enter}");
  expect(onPlay).toHaveBeenCalledExactlyOnceWith("AC");
});

test("a lifted card is forgotten when the turn is over or the hand is another one", async () => {
  const onPlay = vi.fn();
  const page = render(hand(["AC", "7C"], onPlay));
  await userEvent.click(card("7 Clubs"));
  // The turn ends, and comes again with the same cards.
  page.rerender(hand(null, onPlay));
  expect(lifted()).toEqual([]);
  page.rerender(hand(["AC", "7C"], onPlay));
  expect(lifted()).toEqual(["7 Clubs"]);
  // The game played another card for me: the hand is another one, and
  // the card I lifted before lies in the row again.
  page.rerender(
    hand(["7C", "TD"], onPlay, "en", undefined, ["KS", "QH", "7C", "TD"]),
  );
  expect(lifted()).toEqual([]);
  await userEvent.click(card("7 Clubs"));
  expect(onPlay).not.toHaveBeenCalled();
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

test("when it is not my turn the cards have no pressed state", () => {
  render(hand(null));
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
