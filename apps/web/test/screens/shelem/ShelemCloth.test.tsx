import {
  shelem,
  type ShelemHandSummary,
  type ShelemState,
} from "@charbarg/engine";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { I18nProvider } from "../../../src/i18n/I18n.tsx";
import type { Lang } from "../../../src/i18n/format.ts";
import { LayoutProvider } from "../../../src/layout/LayoutMode.tsx";
import { sampleMessageOf } from "../../../src/sample/sampleGame.ts";
import {
  sampleShelemBidding,
  sampleShelemLead,
  sampleShelemPlay,
  sampleShelemWidow,
} from "../../../src/sample/shelem/game.ts";
import { SAMPLE_SITE } from "../../../src/sample/site.ts";
import { HAND_RESULT_MS } from "../../../src/screens/table/hokmTable.ts";
import { personFace } from "../../../src/screens/table/seats.ts";
import { useTeamWords } from "../../../src/screens/table/teams.ts";
import { ShelemCloth } from "../../../src/screens/table/shelem/ShelemCloth.tsx";
import {
  framesFor,
  type ShelemFrame,
} from "../../../src/screens/table/shelem/shelemTable.ts";

const NAMES = ["Ali", "Roya", "Kaveh", "Farhad"];

/** The live picture of a state, for a seat or for a person who watches. */
function frameOf(
  state: ShelemState,
  viewer: number | "spectator" = 0,
): ShelemFrame {
  const message = sampleMessageOf(
    shelem,
    { id: "g", state, seq: 0, events: [], now: 0 },
    null,
    viewer,
  );
  return framesFor(null, message).at(-1)!;
}

/** The cloth with the words of the two teams, as the screen gives them. */
function Cloth(props: { frame: ShelemFrame; onAction: () => void }) {
  const words = useTeamWords(props.frame.view.viewer === "spectator", [
    ["Ali", "Kaveh"],
    ["Roya", "Farhad"],
  ]);
  return (
    <ShelemCloth
      frame={props.frame}
      faceOf={(seat) => personFace(NAMES[seat]!)}
      words={words}
      secondsLeft={null}
      onAction={props.onAction}
    />
  );
}

function cloth(frame: ShelemFrame, onAction = vi.fn(), lang: Lang = "en") {
  render(
    <I18nProvider currency={SAMPLE_SITE.currency} lang={lang}>
      <LayoutProvider force="phone">
        <Cloth frame={frame} onAction={onAction} />
      </LayoutProvider>
    </I18nProvider>,
  );
  return onAction;
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const row = (name: string) =>
  within(screen.getByRole("rowheader", { name }).closest("tr")!);

describe("the bidding", () => {
  test("my own row of the pad says “You”, and my call goes out as an action", async () => {
    const onAction = cloth(frameOf(sampleShelemBidding()));
    expect(row("You").getByText("110")).toBeTruthy();
    expect(screen.getByText("Your call")).toBeTruthy();
    expect(screen.getByText("Highest: 115, by Roya")).toBeTruthy();
    await userEvent.click(button("Higher bid"));
    await userEvent.click(button("Bid 125"));
    await userEvent.click(button("Pass"));
    expect(onAction.mock.calls).toEqual([
      [{ type: "bid", bid: 125 }],
      [{ type: "pass" }],
    ]);
  });

  test("when another player calls, I have no controls", () => {
    cloth(frameOf(sampleShelemBidding(), 2));
    expect(screen.getByText("Ali is calling")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pass" })).toBeNull();
    expect(row("Ali").getByText("110")).toBeTruthy();
  });

  test("the highest bid can be my own", () => {
    const state = shelem.apply(sampleShelemBidding(), 0, {
      type: "bid",
      bid: 130,
    }).state;
    cloth(frameOf(state));
    expect(screen.getByText("Roya is calling")).toBeTruthy();
    expect(screen.getByText("Highest: 130, by you")).toBeTruthy();
  });
});

describe("the 4 cards", () => {
  const picks = () =>
    screen
      .getAllByRole("button", { pressed: true })
      .map((one) => one.getAttribute("aria-label") ?? one.textContent);

  test("I choose 4 of my 16 cards and put them down", async () => {
    const onAction = cloth(frameOf(sampleShelemWidow()));
    expect(screen.getByText("You won the bidding with 120")).toBeTruthy();
    expect(screen.getByText("0 of 4 chosen")).toBeTruthy();
    // Every card can be chosen, and none is chosen yet.
    expect(
      document.querySelectorAll('.hand .playing-card[aria-pressed="false"]'),
    ).toHaveLength(16);
    // The cards that came from the 4 cards are marked.
    expect(
      [...document.querySelectorAll(".hand .playing-card.is-widow")].map(
        (card) => card.getAttribute("aria-label"),
      ),
    ).toEqual(["6 Spades", "7 Hearts", "2 Clubs", "K Diamonds"]);

    const go = button("Put these 4 down");
    expect(go.getAttribute("aria-disabled")).toBe("true");
    for (const name of ["5 Clubs", "2 Clubs", "10 Diamonds"]) {
      await userEvent.click(button(name));
    }
    expect(screen.getByText("3 of 4 chosen")).toBeTruthy();
    await userEvent.click(go);
    expect(onAction).not.toHaveBeenCalled();

    // A second tap puts a card back. A fifth card is not taken.
    await userEvent.click(button("2 Clubs"));
    await userEvent.click(button("2 Clubs"));
    await userEvent.click(button("3 Diamonds"));
    await userEvent.click(button("A Hearts"));
    expect(picks()).toHaveLength(4);
    expect(screen.getByText("4 of 4 chosen")).toBeTruthy();
    // A five and a ten: 15 points.
    expect(screen.getByText(/15 points in these cards/)).toBeTruthy();

    await userEvent.click(go);
    expect(onAction).toHaveBeenCalledExactlyOnceWith({
      type: "discard",
      cards: ["5C", "TD", "2C", "3D"],
    });
  });

  test("the others see who puts cards down, and no card of the 4", () => {
    cloth(frameOf(sampleShelemWidow(), 1));
    expect(screen.getByText("Ali won the bidding with 120")).toBeTruthy();
    expect(screen.getByText("Ali is putting 4 cards down")).toBeTruthy();
    expect(document.querySelector(".hand [aria-pressed]")).toBeNull();
    expect(document.querySelectorAll(".hand .playing-card")).toHaveLength(12);
  });
});

describe("play", () => {
  test("my first card makes the trump: every card may be led", async () => {
    const onAction = cloth(frameOf(sampleShelemLead()));
    expect(screen.getByText("No trump yet")).toBeTruthy();
    expect(screen.getByText("Your lead")).toBeTruthy();
    expect(screen.getByText("Your first card makes the trump")).toBeTruthy();
    expect(document.querySelectorAll(".hand .is-ok")).toHaveLength(12);
    // One tap lifts the card and plays nothing. The second plays it.
    await userEvent.click(button("A Hearts"));
    expect(onAction).not.toHaveBeenCalled();
    expect(screen.getByText("Tap the card again to play it")).toBeTruthy();
    await userEvent.click(button("A Hearts"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith({
      type: "playCard",
      card: "AH",
    });
  });

  test("the others read whose first card makes the trump", () => {
    cloth(frameOf(sampleShelemLead(), 3));
    expect(
      screen.getByText("The suit of Ali’s first card becomes trump."),
    ).toBeTruthy();
    expect(screen.getByText("Ali’s turn")).toBeTruthy();
  });

  test("I must follow the suit, and the trick says what it is worth", async () => {
    const onAction = cloth(frameOf(sampleShelemPlay()));
    expect(screen.getByText("You must follow Clubs")).toBeTruthy();
    expect(screen.getByText("This trick: 25 points")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Trump: Hearts" })).toBeTruthy();
    expect(button("K Clubs").classList.contains("is-ok")).toBe(true);
    expect(button("Q Hearts").classList.contains("is-no")).toBe(true);
    await userEvent.click(button("Q Hearts"));
    await userEvent.dblClick(button("K Clubs"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith({
      type: "playCard",
      card: "KC",
    });
  });

  test("a person who watches sees no card of a hand and has no controls", () => {
    cloth(frameOf(sampleShelemPlay(), "spectator"));
    expect(document.querySelector(".hand .playing-card")).toBeNull();
    expect(document.querySelectorAll(".trick .playing-card")).toHaveLength(3);
    cloth(frameOf(sampleShelemBidding(), "spectator"));
    expect(screen.queryByRole("button", { name: "Pass" })).toBeNull();
  });
});

describe("the end of a hand", () => {
  test("the result lies over the cloth, with my name as “You”", () => {
    const hand: ShelemHandSummary = {
      handNumber: 6,
      dealer: 0,
      redeals: 0,
      declarer: 0,
      bid: 120,
      trump: "H",
      made: [130, 35],
      success: true,
      points: [130, 35],
      score: [610, 165],
    };
    cloth({
      ...frameOf(sampleShelemPlay()),
      handEnded: hand,
      holdMs: HAND_RESULT_MS,
      live: false,
    });
    const result = within(document.querySelector<HTMLElement>(".result")!);
    expect(result.getByText("Your team made the bid")).toBeTruthy();
    expect(result.getByText("You bid 120 · Trump: Hearts")).toBeTruthy();
    expect(result.getByText("Next hand in 4 seconds")).toBeTruthy();
  });
});

describe("in Persian", () => {
  test("the turn line reads naturally, with Persian numbers", () => {
    cloth(frameOf(sampleShelemBidding()), vi.fn(), "fa");
    expect(screen.getByText("نوبت خواندن شماست")).toBeTruthy();
    expect(screen.getByText("بالاترین: ۱۱۵، Roya")).toBeTruthy();
  });
});
