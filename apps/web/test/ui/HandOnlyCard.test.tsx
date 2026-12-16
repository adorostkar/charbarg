import type { Card } from "@charbarg/engine";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import { AUTO_PLAY_WAIT_MS, AutoPlayContext } from "../../src/ui/autoPlay.ts";
import { Hand } from "../../src/ui/PlayingCard.tsx";

/*
 * The only card I can play: the hand lifts it by itself, and with
 * "Auto-play" on it also plays it after a short wait.
 */

const euro = { code: "EUR", decimals: 2 };
const cards: Card[] = ["KS", "QH", "AC", "7C", "TD"];

function hand(
  playable: readonly Card[] | null,
  calls: {
    onPlay?: (card: Card) => void;
    onLift?: (card: Card | null) => void;
    onAuto?: (card: Card) => void;
  } = {},
  held: readonly Card[] = cards,
  auto = false,
) {
  return (
    <I18nProvider currency={euro} lang="en">
      <AutoPlayContext.Provider value={auto}>
        <p>the cloth</p>
        <Hand
          cards={held}
          playable={playable}
          onPlay={calls.onPlay ?? (() => {})}
          onLift={calls.onLift}
          onAuto={calls.onAuto}
        />
      </AutoPlayContext.Provider>
    </I18nProvider>
  );
}

const card = (name: string) => screen.getByRole("button", { name });
const lifted = () =>
  [...document.querySelectorAll(".hand .is-picked")].map((one) =>
    one.getAttribute("aria-label"),
  );

describe("exactly one card can be played", () => {
  test("the hand lifts it by itself, and one tap plays it", async () => {
    const onPlay = vi.fn();
    const onLift = vi.fn();
    render(hand(["7C"], { onPlay, onLift }));
    expect(lifted()).toEqual(["7 Clubs"]);
    expect(card("7 Clubs").getAttribute("aria-pressed")).toBe("true");
    // I did not tap yet: the game hears of no lifted card, so its line
    // stays as it is at the start of my turn.
    expect(onLift).not.toHaveBeenCalledWith("7C");

    await userEvent.click(card("7 Clubs"));
    expect(onPlay).toHaveBeenCalledExactlyOnceWith("7C");
    // It lies down while the play is on its way: a second tap plays
    // nothing again.
    expect(lifted()).toEqual([]);
  });

  test("with two cards or more nothing is lifted", () => {
    render(hand(["AC", "7C"]));
    expect(lifted()).toEqual([]);
  });

  test("my last card is lifted too", () => {
    render(hand(["QH"], {}, ["QH"]));
    expect(lifted()).toEqual(["Q Hearts"]);
  });

  test("when it is not my turn nothing is lifted", () => {
    render(hand(null, {}, ["QH"]));
    expect(lifted()).toEqual([]);
  });

  test("a tap beside puts it back, and it is not lifted again in that turn by itself", async () => {
    const onPlay = vi.fn();
    const onLift = vi.fn();
    const page = render(hand(["7C"], { onPlay, onLift }));
    await userEvent.click(screen.getByText("the cloth"));
    expect(lifted()).toEqual([]);
    // The same turn goes on: a new picture of it lifts nothing.
    page.rerender(hand(["7C"], { onPlay, onLift }));
    expect(lifted()).toEqual([]);
    // Now it needs my two taps, and the game hears of the first one.
    await userEvent.click(card("7 Clubs"));
    expect(onPlay).not.toHaveBeenCalled();
    expect(lifted()).toEqual(["7 Clubs"]);
    expect(onLift).toHaveBeenLastCalledWith("7C");
    await userEvent.click(card("7 Clubs"));
    expect(onPlay).toHaveBeenCalledExactlyOnceWith("7C");
  });

  test("Escape puts it back too", async () => {
    render(hand(["7C"]));
    await userEvent.keyboard("{Escape}");
    expect(lifted()).toEqual([]);
  });

  test("it is forgotten when the turn is over: the next only card is lifted again", async () => {
    const page = render(hand(["7C"]));
    await userEvent.click(screen.getByText("the cloth"));
    expect(lifted()).toEqual([]);
    // My turn is over, and the 7 is gone. Later I hold one diamond.
    page.rerender(hand(null, {}, ["KS", "QH", "AC", "TD"]));
    expect(lifted()).toEqual([]);
    page.rerender(hand(["TD"], {}, ["KS", "QH", "AC", "TD"]));
    expect(lifted()).toEqual(["10 Diamonds"]);
  });

  test("a hand to choose from lifts nothing by itself", () => {
    const one = (picked: Card | readonly Card[] | null) => (
      <I18nProvider currency={euro} lang="en">
        <Hand
          cards={cards}
          playable={["7C"]}
          picked={picked}
          onPlay={() => {}}
        />
      </I18nProvider>
    );
    // A game that asks to choose a card first, and then a button.
    const page = render(one(null));
    expect(lifted()).toEqual([]);
    // A game that asks to choose several, as the cards put down in Shelem.
    page.rerender(one([]));
    expect(lifted()).toEqual([]);
  });
});

describe("with Auto-play on", () => {
  afterEach(() => vi.useRealTimers());
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  test("the hand plays the only card after a short wait, once, and tells it", () => {
    vi.useFakeTimers();
    const onPlay = vi.fn();
    const onAuto = vi.fn();
    render(hand(["7C"], { onPlay, onAuto }, cards, true));
    expect(lifted()).toEqual(["7 Clubs"]);
    // Not at once: that would tell the others it was my only card.
    wait(AUTO_PLAY_WAIT_MS.least - 1);
    expect(onPlay).not.toHaveBeenCalled();
    wait(AUTO_PLAY_WAIT_MS.most - AUTO_PLAY_WAIT_MS.least + 1);
    expect(onPlay).toHaveBeenCalledExactlyOnceWith("7C");
    expect(onAuto).toHaveBeenCalledExactlyOnceWith("7C");
    expect(lifted()).toEqual([]);
    wait(5000);
    expect(onPlay).toHaveBeenCalledTimes(1);
  });

  test("the wait is not always the same", () => {
    vi.useFakeTimers();
    const waits = [0, 0.5, 0.999].map((luck) => {
      vi.spyOn(Math, "random").mockReturnValue(luck);
      const onPlay = vi.fn();
      const page = render(hand(["7C"], { onPlay }, cards, true));
      let ms = 0;
      while (onPlay.mock.calls.length === 0 && ms < 5000) {
        wait(10);
        ms += 10;
      }
      page.unmount();
      return ms;
    });
    vi.restoreAllMocks();
    expect(waits[0]).toBeLessThan(waits[1]!);
    expect(waits[1]).toBeLessThan(waits[2]!);
    expect(waits[0]).toBeGreaterThanOrEqual(AUTO_PLAY_WAIT_MS.least);
    expect(waits[2]).toBeLessThanOrEqual(AUTO_PLAY_WAIT_MS.most + 10);
  });

  test("if I tap the card first, that is my play, and nothing is played twice", () => {
    vi.useFakeTimers();
    const onPlay = vi.fn();
    const onAuto = vi.fn();
    render(hand(["7C"], { onPlay, onAuto }, cards, true));
    wait(300);
    fireEvent.click(card("7 Clubs"));
    expect(onPlay).toHaveBeenCalledExactlyOnceWith("7C");
    // The server has not answered yet: the hand is the same.
    wait(5000);
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(onAuto).not.toHaveBeenCalled();
  });

  test("with two cards or more nothing is played", () => {
    vi.useFakeTimers();
    const onPlay = vi.fn();
    render(hand(["AC", "7C"], { onPlay }, cards, true));
    wait(5000);
    expect(onPlay).not.toHaveBeenCalled();
  });

  test("when my turn ends before the wait is over, nothing is played", () => {
    vi.useFakeTimers();
    const onPlay = vi.fn();
    const page = render(hand(["7C"], { onPlay }, cards, true));
    wait(300);
    // My time ran out, and the game played for me.
    page.rerender(hand(null, { onPlay }, ["KS", "QH", "AC", "TD"], true));
    wait(5000);
    expect(onPlay).not.toHaveBeenCalled();
  });

  test("a hand to choose from is never played", () => {
    vi.useFakeTimers();
    const onPlay = vi.fn();
    render(
      <I18nProvider currency={euro} lang="en">
        <AutoPlayContext.Provider value={true}>
          <Hand cards={cards} playable={["7C"]} picked={[]} onPlay={onPlay} />
        </AutoPlayContext.Provider>
      </I18nProvider>,
    );
    wait(5000);
    expect(onPlay).not.toHaveBeenCalled();
  });

  test("with Auto-play off the card only stands lifted", () => {
    vi.useFakeTimers();
    const onPlay = vi.fn();
    render(hand(["7C"], { onPlay }));
    wait(5000);
    expect(onPlay).not.toHaveBeenCalled();
    expect(lifted()).toEqual(["7 Clubs"]);
  });
});
