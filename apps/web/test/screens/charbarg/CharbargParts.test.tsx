import type { CharbargView } from "@charbarg/engine";
import { render, screen, within as inside } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, test, vi } from "vitest";
import { Filled } from "../../../src/i18n/Filled.tsx";
import { I18nProvider } from "../../../src/i18n/I18n.tsx";
import type { Lang } from "../../../src/i18n/format.ts";
import {
  FOUR_THIRD,
  sampleFourState,
  sampleGame,
  sampleMessage,
  sampleThreeState,
  sampleTwoState,
} from "../../../src/sample/charbarg/game.ts";
import { CardName } from "../../../src/ui/PlayingCard.tsx";
import { CharbargCount } from "../../../src/screens/table/charbarg/CharbargCount.tsx";
import {
  DeckMark,
  PlayControls,
  SurStamp,
  TableCards,
} from "../../../src/screens/table/charbarg/CharbargParts.tsx";
import {
  CharbargScoreLine,
  CharbargScoreSheet,
} from "../../../src/screens/table/charbarg/CharbargScore.tsx";

const euro = { code: "EUR", decimals: 2 };
const page = (ui: ReactNode, lang: Lang = "en") => (
  <I18nProvider currency={euro} lang={lang}>
    {ui}
  </I18nProvider>
);
const FOUR = ["Ali", "Kaveh", "Leila", "Babak"];
const nameOf = (seat: number) => FOUR[seat]!;
const viewOf = (
  state = sampleFourState(),
  viewer: number | "spectator" = 0,
): CharbargView => sampleMessage(sampleGame(state), null, viewer).view;

describe("the score line", () => {
  test("two teams: We and They, the cards each won, and the match points", () => {
    render(page(<CharbargScoreLine view={viewOf()} nameOf={nameOf} />));
    expect(
      screen.getByRole("img", { name: "We: 9 cards won, 0 surs" }).textContent,
    ).toBe("We9 cards");
    expect(
      screen.getByRole("img", { name: "They: 6 cards won, 0 surs" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "Points: We 23, They 22" }).textContent,
    ).toBe("23–22");
  });

  test("the other team sees the same match from its side", () => {
    render(
      page(<CharbargScoreLine view={viewOf(undefined, 1)} nameOf={nameOf} />),
    );
    expect(
      screen.getByRole("img", { name: "Points: We 22, They 23" }),
    ).toBeTruthy();
  });

  test("a sur is one saffron diamond beside the name", () => {
    const state = sampleFourState();
    state.surs = [0, 2];
    render(page(<CharbargScoreLine view={viewOf(state)} nameOf={nameOf} />));
    const they = screen.getByRole("img", { name: "They: 6 cards won, 2 surs" });
    expect(they.querySelectorAll(".cb-surs i")).toHaveLength(2);
    const we = screen.getByRole("img", { name: "We: 9 cards won, 0 surs" });
    expect(we.querySelector(".cb-surs")).toBeNull();
  });

  test("two players: You and the name of the other", () => {
    render(
      page(
        <CharbargScoreLine
          view={viewOf(sampleTwoState())}
          nameOf={(seat) => ["Ali", "Golnar"][seat]!}
        />,
      ),
    );
    expect(
      screen.getByRole("img", { name: "Points: You 12, Golnar 8" }),
    ).toBeTruthy();
  });

  test("three players: three names, each with its points", () => {
    const state = sampleThreeState();
    state.score = [30, 12, 41];
    render(
      page(
        <CharbargScoreLine
          view={viewOf(state, 1)}
          nameOf={(seat) => ["Ali", "Mina", "Omid"][seat]!}
        />,
      ),
    );
    const sides = document.querySelectorAll(".cb-line__side");
    expect([...sides].map((side) => side.textContent)).toEqual([
      "You12",
      "Omid41",
      "Ali30",
    ]);
  });

  test("a person who watches gets the names of the teams", () => {
    render(
      page(
        <CharbargScoreLine
          view={viewOf(undefined, "spectator")}
          nameOf={nameOf}
        />,
      ),
    );
    expect(
      screen.getByRole("img", {
        name: "Points: Ali & Leila 23, Kaveh & Babak 22",
      }),
    ).toBeTruthy();
  });

  test("Persian shows Persian digits", () => {
    render(page(<CharbargScoreLine view={viewOf()} nameOf={nameOf} />, "fa"));
    expect(
      screen.getByRole("img", { name: "امتیاز: ما ۲۳، حریف ۲۲" }).textContent,
    ).toBe("۲۳–۲۲");
  });
});

describe("the score sheet", () => {
  test("the terms, both teams with what they won, and the hands, newest first", () => {
    render(
      page(<CharbargScoreSheet view={viewOf()} nameOf={nameOf} stake={500} />),
    );
    expect(screen.getByText("Match to 62 points · Stake €5")).toBeTruthy();
    expect(screen.getByText("Ali & Leila")).toBeTruthy();
    expect(screen.getByText("Kaveh & Babak")).toBeTruthy();
    expect(screen.getByText("9 cards · 0 surs")).toBeTruthy();
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      "2+141 sur+1123 – 22",
      "1+9+119 – 11",
    ]);
    // The side box has no large numbers. The phone panel has them.
    expect(screen.queryByRole("img", { name: /^Points:/ })).toBeNull();
  });

  test("the phone panel also has the match points in large numbers", () => {
    render(
      page(
        <CharbargScoreSheet view={viewOf()} nameOf={nameOf} stake={0} full />,
      ),
    );
    expect(screen.getByText("Match to 62 points · No stake")).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "Points: We 23, They 22" }),
    ).toBeTruthy();
  });

  test("two players have no team names", () => {
    render(
      page(
        <CharbargScoreSheet
          view={viewOf(sampleTwoState())}
          nameOf={(seat) => ["Ali", "Golnar"][seat]!}
          stake={500}
        />,
      ),
    );
    const heads = screen.getAllByRole("columnheader");
    expect(heads.map((head) => head.textContent)).toEqual([
      "Hand",
      "You",
      "Golnar",
      "Match",
    ]);
    expect(screen.getByText("4 cards · 0 surs")).toBeTruthy();
    expect(screen.queryByText(/&/)).toBeNull();
  });

  test("before the first hand is over it says so", () => {
    render(
      page(
        <CharbargScoreSheet
          view={viewOf(sampleThreeState())}
          nameOf={(seat) => ["Ali", "Mina", "Omid"][seat]!}
          stake={500}
        />,
      ),
    );
    expect(screen.getByText("No hand has been played yet.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  test("with no game it has only the terms", () => {
    render(
      page(<CharbargScoreSheet view={null} nameOf={nameOf} stake={500} />),
    );
    expect(screen.getByText("Match to 62 points · Stake €5")).toBeTruthy();
    expect(screen.getByText("No hand has been played yet.")).toBeTruthy();
  });
});

describe("the count at the end of a hand", () => {
  const count = (over: Partial<Parameters<typeof CharbargCount>[0]> = {}) => (
    <CharbargCount
      count={{
        hand: { handNumber: 3, dealer: 3, points: FOUR_THIRD, score: [41, 29] },
        taken: { seat: 1, cards: 3, lastCapture: true },
        next: true,
      }}
      labels={["We", "They"]}
      points={FOUR_THIRD}
      score={[41, 29]}
      takenBy="Kaveh"
      seconds={5}
      {...over}
    />
  );
  const rowOf = (name: string) =>
    screen.getByRole("row", { name: new RegExp(`^${name}`) }).textContent;

  test("one row for each thing that gives points, and the points of the hand", () => {
    render(page(count()));
    expect(screen.getByText("Hand 3")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "The count" })).toBeTruthy();
    expect(rowOf("Most clubs")).toBe("Most clubs78 clubs–5 clubs");
    expect(rowOf("Ten of diamonds")).toBe("Ten of diamonds–3");
    expect(rowOf("Two of clubs")).toBe("Two of clubs2–");
    expect(rowOf("Aces")).toBe("Aces31");
    expect(rowOf("Jacks")).toBe("Jacks13");
    expect(rowOf("Surs")).toBe("Surs51 sur–");
    expect(rowOf("Points")).toBe("Points+18+7");
    expect(
      screen.getByText(
        "Kaveh made the last capture and took the 3 cards left on the table.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "Points: We 41, They 29" }),
    ).toBeTruthy();
    expect(screen.getByText("Next hand in 5 seconds")).toBeTruthy();
  });

  test("when I took the cards that were left, it says so to me", () => {
    render(
      page(
        count({
          takenBy: null,
          count: {
            hand: {
              handNumber: 3,
              dealer: 3,
              points: FOUR_THIRD,
              score: [41, 29],
            },
            taken: { seat: 0, cards: 1, lastCapture: true },
            next: true,
          },
        }),
      ),
    );
    expect(
      screen.getByText(
        "You made the last capture and took the 1 card left on the table.",
      ),
    ).toBeTruthy();
  });

  test("the hand that ends the match has no next hand, and an empty table has no line", () => {
    render(
      page(
        count({
          count: {
            hand: {
              handNumber: 3,
              dealer: 3,
              points: FOUR_THIRD,
              score: [64, 50],
            },
            taken: null,
            next: false,
          },
        }),
      ),
    );
    expect(screen.queryByText(/Next hand/)).toBeNull();
    expect(screen.queryByText(/last capture/)).toBeNull();
  });

  test("Persian: natural words, Persian digits, the sign in front of the number", () => {
    render(page(count({ labels: ["ما", "حریف"], takenBy: "کاوه" }), "fa"));
    expect(screen.getByRole("heading", { name: "شمارش" })).toBeTruthy();
    expect(rowOf("بیشترین گشنیز")).toBe("بیشترین گشنیز۷۸ گشنیز–۵ گشنیز");
    expect(rowOf("امتیاز")).toBe("امتیاز+۱۸+۷");
    expect(
      screen.getByText(
        "آخرین برداشت با کاوه بود و ۳ برگِ مانده روی زمین را هم برداشت.",
      ),
    ).toBeTruthy();
  });
});

describe("the parts on the cloth", () => {
  test("the deck says how many cards are left, and then that this is the last round", () => {
    const { rerender } = render(page(<DeckMark left={16} />));
    const deck = screen.getByRole("img", {
      name: "16 cards left in the deck",
    });
    expect(deck.textContent).toBe("16Deck");
    rerender(page(<DeckMark left={0} />));
    expect(
      screen.getByRole("img", { name: "Last round: the deck is empty" })
        .textContent,
    ).toBe("Last round");
  });

  test("the cards on the table, with the ones to take marked", () => {
    render(
      page(
        <TableCards
          cards={["7S", "5D", "KH"]}
          take={["5D"]}
          played={null}
          wide={false}
        />,
      ),
    );
    const table = inside(
      screen.getByRole("group", { name: "Cards on the table" }),
    );
    expect(
      table.getAllByRole("img").map((card) => card.getAttribute("aria-label")),
    ).toEqual(["7 Spades", "5 Diamonds", "K Hearts"]);
    expect(table.getByRole("img", { name: "5 Diamonds" }).classList).toContain(
      "is-take",
    );
    expect(
      table.getByRole("img", { name: "7 Spades" }).classList,
    ).not.toContain("is-take");
  });

  test("a card name reads the same in both languages, with the suit in words for screen readers", () => {
    render(page(<CardName card="TD" />, "fa"));
    const name = screen.getByRole("img", { name: "10 خشت" });
    expect(name.textContent).toBe("10");
    expect(name.getAttribute("dir")).toBe("ltr");
  });

  test("a text with a card in it keeps the order of the words of the language", () => {
    const line = (lang: Lang) =>
      page(
        <p data-testid="line">
          <Filled text="cb_ways" parts={[<CardName card="4C" />, "2"]} />
        </p>,
        lang,
      );
    const { unmount } = render(line("en"));
    expect(screen.getByTestId("line").textContent).toBe(
      "4 can capture in 2 ways",
    );
    unmount();
    render(line("fa"));
    expect(screen.getByTestId("line").textContent).toBe("4 به 2 شکل برمی‌دارد");
  });

  test("a sur says who cleared the table and what a sur is worth", () => {
    const sur = { seat: 0, card: "AC", captured: ["6D", "4S"] } as const;
    const { rerender } = render(
      page(
        <SurStamp
          play={{ ...sur, captured: [...sur.captured], sur: "scored" }}
          by={null}
        />,
      ),
    );
    expect(screen.getByRole("status").textContent).toBe(
      "SurYou cleared the table. A sur is 5 points at the end of the hand.",
    );
    rerender(
      page(
        <SurStamp
          play={{ ...sur, captured: [...sur.captured], sur: "cancelled" }}
          by="Kaveh"
        />,
      ),
    );
    expect(screen.getByRole("status").textContent).toBe(
      "Sur cancelledKaveh cleared the table. It cancels 1 sur of another side. Nobody gets a sur.",
    );
  });
});

describe("the controls for the card I chose", () => {
  test("a card that takes nothing can only be put on the table", async () => {
    const onPlay = vi.fn();
    render(
      page(
        <PlayControls
          ways={[]}
          chosen={0}
          onChoose={() => {}}
          onPlay={onPlay}
        />,
      ),
    );
    expect(
      screen.getByText("This card captures nothing. It stays on the table."),
    ).toBeTruthy();
    expect(screen.queryByRole("group")).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Put it on the table" }),
    );
    expect(onPlay).toHaveBeenCalledOnce();
  });

  test("one way to capture needs no choice", () => {
    render(
      page(
        <PlayControls
          ways={[["7S", "5D", "2C", "4H"]]}
          chosen={0}
          onChoose={() => {}}
          onPlay={() => {}}
        />,
      ),
    );
    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.getByRole("button", { name: "Take 4 cards" })).toBeTruthy();
  });

  test("more ways: one button for each, and the main button says how many cards", async () => {
    const onChoose = vi.fn();
    const ways = [["7S"], ["5D", "2C"]] as const;
    const controls = (chosen: number) =>
      page(
        <PlayControls
          ways={ways}
          chosen={chosen}
          onChoose={onChoose}
          onPlay={() => {}}
        />,
      );
    const { rerender } = render(controls(0));
    const group = inside(
      screen.getByRole("group", { name: "Choose what to take" }),
    );
    const [first, second] = group.getAllByRole("button");
    expect(first!.getAttribute("aria-pressed")).toBe("true");
    expect(second!.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("button", { name: "Take 1 card" })).toBeTruthy();

    await userEvent.click(
      group.getByRole("button", { name: "5 Diamonds, 2 Clubs" }),
    );
    expect(onChoose).toHaveBeenCalledExactlyOnceWith(1);
    rerender(controls(1));
    expect(screen.getByRole("button", { name: "Take 2 cards" })).toBeTruthy();
  });
});
