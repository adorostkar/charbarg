import {
  shelem,
  type ShelemHandSummary,
  type ShelemState,
} from "@charbarg/engine";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, test, vi } from "vitest";
import { I18nProvider } from "../../../src/i18n/I18n.tsx";
import type { Lang } from "../../../src/i18n/format.ts";
import {
  sampleShelemBidding,
  sampleShelemDeal,
  sampleShelemPlay,
} from "../../../src/sample/shelem/game.ts";
import { SAMPLE_SITE } from "../../../src/sample/site.ts";
import {
  BidControls,
  BiddingPad,
} from "../../../src/screens/table/shelem/ShelemBidding.tsx";
import { ShelemHandEnd } from "../../../src/screens/table/shelem/ShelemHandEnd.tsx";
import {
  ShelemScoreLine,
  ShelemScoreSheet,
} from "../../../src/screens/table/shelem/ShelemScore.tsx";
import {
  bidChoices,
  sheetHands,
} from "../../../src/screens/table/shelem/shelemTable.ts";
import { useTeamWords } from "../../../src/screens/table/teams.ts";

const NAMES = ["Ali", "Roya", "Kaveh", "Farhad"];
const nameOf = (seat: number) => NAMES[seat]!;

function show(part: ReactNode, lang: Lang = "en") {
  render(
    <I18nProvider currency={SAMPLE_SITE.currency} lang={lang}>
      {part}
    </I18nProvider>,
  );
}
const button = (name: string) => screen.getByRole("button", { name });
const row = (name: string) =>
  screen.getByRole("rowheader", { name }).closest("tr")!;
const cells = (of: HTMLElement) =>
  within(of)
    .getAllByRole("cell")
    .map((cell) => cell.textContent);

describe("the bidding pad", () => {
  test("lists every call of every seat, and marks the highest bid and whose call it is", () => {
    show(
      <BiddingPad
        view={shelem.view(sampleShelemBidding(), 0)}
        nameOf={nameOf}
      />,
    );
    expect(
      screen.getAllByRole("rowheader").map((head) => head.textContent),
    ).toEqual(["Roya", "Kaveh", "Farhad", "Ali"]);
    expect(cells(row("Roya"))).toEqual(["100", "115"]);
    expect(cells(row("Kaveh"))).toEqual(["105", "Pass"]);
    expect(within(row("Roya")).getByText("115").className).toBe("is-highest");
    expect(screen.getByText("Kaveh").closest("tr")!.className).toBe("is-out");
    expect(screen.getByText("Ali").closest("tr")!.className).toBe("is-current");
  });
});

describe("my call", () => {
  const controls = (state: ShelemState, lang: Lang = "en", seat = 0) => {
    const onBid = vi.fn();
    const onPass = vi.fn();
    show(
      <BidControls
        choices={bidChoices(shelem.view(state, seat))}
        onBid={onBid}
        onPass={onPass}
      />,
      lang,
    );
    return { onBid, onPass };
  };

  test("starts at the lowest bid I may make and goes up and down in steps of 5", async () => {
    const { onBid } = controls(sampleShelemBidding());
    expect(button("Bid 120")).toBeTruthy();
    // 120 is the lowest: the button for a lower bid does nothing.
    expect(button("Lower bid").getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(button("Lower bid"));
    expect(button("Bid 120")).toBeTruthy();

    await userEvent.click(button("Higher bid"));
    await userEvent.click(button("Higher bid"));
    await userEvent.click(button("Lower bid"));
    await userEvent.click(button("Bid 125"));
    expect(onBid).toHaveBeenCalledExactlyOnceWith(125);
  });

  test("Pass, Shelem and Blind Shelem send their calls", async () => {
    const { onBid, onPass } = controls(sampleShelemBidding());
    await userEvent.click(button("Pass"));
    await userEvent.click(button("Shelem"));
    await userEvent.click(button("Blind Shelem"));
    expect(onPass).toHaveBeenCalledOnce();
    expect(onBid.mock.calls).toEqual([["shelem"], ["blindShelem"]]);
  });

  test("the seat before the dealer may pass too, when the two others passed", async () => {
    let state = sampleShelemDeal();
    for (const seat of [1, 2]) {
      state = shelem.apply(state, seat, { type: "pass" }).state;
    }
    const { onPass } = controls(state, "en", 3);
    expect(button("Bid 90")).toBeTruthy();
    expect(button("Pass").getAttribute("aria-disabled")).toBeNull();
    await userEvent.click(button("Pass"));
    expect(onPass).toHaveBeenCalledOnce();
  });

  test("after a bid of 165 only the two special bids are left", () => {
    let state = sampleShelemBidding();
    state = shelem.apply(state, 0, { type: "bid", bid: 165 }).state;
    state = { ...state, turn: 0 };
    controls(state);
    expect(screen.queryByRole("group", { name: "Bid" })).toBeNull();
    expect(button("Shelem").getAttribute("aria-disabled")).toBeNull();
  });

  test("in Persian the numbers are Persian", () => {
    controls(sampleShelemBidding(), "fa");
    expect(button("۱۲۰ می‌خوانم")).toBeTruthy();
    expect(button("شلم کور")).toBeTruthy();
  });
});

/** The end of a hand, with the words of the two teams of this page. */
function HandEnd(props: {
  hand: ShelemHandSummary;
  we: 0 | 1;
  watching: boolean;
}) {
  const { hand, we } = props;
  const teams = [
    ["Ali", "Kaveh"],
    ["Roya", "Farhad"],
  ] as const;
  const words = useTeamWords(props.watching, [teams[we], teams[1 - we]!]);
  return (
    <ShelemHandEnd
      hand={hand}
      we={we}
      words={words}
      declarer={{
        name: nameOf(hand.declarer),
        mine: !props.watching && hand.declarer === we,
      }}
      seconds={4}
    />
  );
}

describe("the end of a hand", () => {
  const end = (
    over: Partial<ShelemHandSummary>,
    we: 0 | 1 = 0,
    watching = false,
  ) => {
    const hand: ShelemHandSummary = {
      handNumber: 6,
      dealer: 0,
      redeals: 0,
      declarer: 1,
      bid: 125,
      trump: "C",
      made: [90, 75],
      success: false,
      points: [90, -250],
      score: [570, -120],
      ...over,
    };
    show(<HandEnd hand={hand} we={we} watching={watching} />);
  };

  test("a person who watches reads which team did not make the bid, by its players", () => {
    end({}, 0, true);
    expect(
      screen.getByRole("heading", {
        name: "Roya & Farhad did not make the bid",
      }),
    ).toBeTruthy();
    expect(screen.getByText("Roya bid 125 · Trump: Clubs")).toBeTruthy();
    expect(
      [...document.querySelectorAll(".result__numbers i")].map(
        (one) => one.textContent,
      ),
    ).toEqual(["Team 1", "Team 2"]);
    expect(
      screen.getByRole("img", { name: "Points: Team 1 570, Team 2 −120" }),
    ).toBeTruthy();
  });

  test("a person who watches reads a made bid of the first team", () => {
    end(
      {
        declarer: 0,
        bid: 120,
        made: [130, 35],
        success: true,
        points: [130, 35],
      },
      0,
      true,
    );
    expect(
      screen.getByRole("heading", { name: "Ali & Kaveh made the bid" }),
    ).toBeTruthy();
    // The declarer is named, not "You".
    expect(screen.getByText("Ali bid 120 · Trump: Clubs")).toBeTruthy();
  });

  test("a failed bid of the others: what each team made and scored, and why it cost double", () => {
    end({});
    expect(screen.getByText("Hand 6")).toBeTruthy();
    expect(screen.getByText("They did not make their bid")).toBeTruthy();
    expect(screen.getByText("Roya bid 125 · Trump: Clubs")).toBeTruthy();
    expect(screen.getByText("+90")).toBeTruthy();
    expect(screen.getByText("−250")).toBeTruthy();
    expect(
      screen.getByText("It costs double: the other team made 85 or more."),
    ).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "Points: We 570, They −120" }),
    ).toBeTruthy();
    expect(screen.getByText("Next hand in 4 seconds")).toBeTruthy();
  });

  test("my own made bid", () => {
    end({
      declarer: 0,
      bid: 120,
      trump: "H",
      made: [130, 35],
      success: true,
      points: [130, 35],
      score: [610, 165],
    });
    expect(screen.getByText("Your team made the bid")).toBeTruthy();
    expect(screen.getByText("You bid 120 · Trump: Hearts")).toBeTruthy();
    expect(screen.queryByText(/It costs/)).toBeNull();
  });

  test("a lost Shelem of the other team, with the numbers turned to my side", () => {
    // Kaveh (team 0) bid Shelem. Roya (team 1) reads it.
    end(
      {
        declarer: 2,
        bid: "shelem",
        made: [40, 125],
        points: [-330, 125],
        score: [150, 255],
      },
      1,
    );
    expect(screen.getByText("They did not make their bid")).toBeTruthy();
    expect(screen.getByText("Kaveh bid Shelem · Trump: Clubs")).toBeTruthy();
    expect(
      [...document.querySelectorAll(".result__numbers u")].map(
        (one) => one.textContent,
      ),
    ).toEqual(["+125", "−330"]);
    // A lost Shelem is not a multiple of a bid.
    expect(screen.queryByText(/It costs/)).toBeNull();
    expect(
      screen.getByRole("img", { name: "Points: We 255, They 150" }),
    ).toBeTruthy();
  });

  test("a team above 1000 that did not declare scores nothing", () => {
    end({
      declarer: 0,
      bid: 100,
      trump: "S",
      made: [110, 55],
      success: true,
      points: [110, 0],
      score: [700, 1040],
    });
    expect(
      [...document.querySelectorAll(".result__numbers u")].map(
        (one) => one.textContent,
      ),
    ).toEqual(["+110", "+0"]);
  });

  test("a bid of 120 that lost 360 cost triple", () => {
    end({ bid: 120, made: [130, 35], points: [130, -360], score: [610, -230] });
    expect(
      screen.getByText("It costs triple: the other team made 125 or more."),
    ).toBeTruthy();
  });
});

describe("the score line", () => {
  test("shows the points of the hand, with the bid beside the team that made it", () => {
    show(
      <ShelemScoreLine
        handPoints={[60, 25]}
        bid={{ ours: true, points: 120 }}
        score={[480, 130]}
      />,
    );
    const we = screen.getByRole("img", { name: "We: 60 points in this hand" });
    expect(we.textContent).toBe("We60/120");
    const they = screen.getByRole("img", {
      name: "They: 25 points in this hand",
    });
    expect(they.textContent).toBe("They25");
    expect(screen.getByRole("img", { name: "Points: We 480, They 130" }));
  });

  test("shows only the match score before play", () => {
    show(<ShelemScoreLine handPoints={null} bid={null} score={[570, -120]} />);
    expect(document.querySelector(".hand-points")).toBeNull();
    expect(
      screen.getByRole("img", { name: "Points: We 570, They −120" }),
    ).toBeTruthy();
  });

  test("a person who watches reads the players of each team", () => {
    show(
      <ShelemScoreLine
        handPoints={[60, 25]}
        bid={{ ours: true, points: 120 }}
        score={[480, 130]}
        names={["Ali & Kaveh", "Roya & Farhad"]}
        labels={["Team 1", "Team 2"]}
      />,
    );
    expect(
      screen.getByRole("img", { name: "Ali & Kaveh: 60 points in this hand" })
        .textContent,
    ).toBe("Ali & Kaveh60/120");
    expect(
      screen.getByRole("img", { name: "Points: Team 1 480, Team 2 130" }),
    ).toBeTruthy();
  });

  test("in Persian the points read “60 of 120”", () => {
    show(
      <ShelemScoreLine
        handPoints={[60, 25]}
        bid={{ ours: true, points: 120 }}
        score={[480, 130]}
      />,
      "fa",
    );
    expect(document.querySelector(".hand-points")!.textContent).toBe(
      "۶۰\u00a0از ۱۲۰",
    );
  });
});

describe("the score sheet", () => {
  const sheet = (
    state: ShelemState,
    teams = false,
    labels?: readonly [string, string],
  ) =>
    show(
      <ShelemScoreSheet
        stake={3000}
        hands={sheetHands(shelem.view(state, 0))}
        nameOf={nameOf}
        labels={labels}
        teams={
          teams
            ? {
                we: ["Ali", "Kaveh"],
                they: ["Roya", "Farhad"],
                score: [480, 130],
              }
            : undefined
        }
      />,
    );
  const rows = () =>
    screen
      .getAllByRole("row")
      .slice(1)
      .map((one) => cells(one));

  test("lists the hands newest first: declarer, bid with trump, and the points scored", () => {
    sheet(sampleShelemPlay());
    expect(screen.getByText("Match to 1165 points · Stake €30")).toBeTruthy();
    expect(rows()).toEqual([
      ["6", "Ali", "120 ", "", ""],
      ["5", "Kaveh", "105 ", "140", "25"],
      ["4", "Roya", "120 ", "70", "−120"],
      ["3", "Ali", "115 ", "120", "45"],
      ["2", "Farhad", "110 ", "40", "125"],
      ["1", "Kaveh", "100 ", "110", "55"],
    ]);
    // The hand in play is the marked row, and it shows its trump.
    const current = screen.getAllByRole("row")[1]!;
    expect(current.className).toBe("is-current");
    expect(within(current).getByRole("img", { name: "Hearts" })).toBeTruthy();
    expect(screen.getByText("−120").closest(".points")!.className).toBe(
      "points is-neg",
    );
    // The side box has no team names.
    expect(screen.queryByText("Ali & Kaveh")).toBeNull();
  });

  test("the phone panel also names both teams, with the score of the match", () => {
    sheet(sampleShelemPlay(), true);
    expect(screen.getByText("Ali & Kaveh")).toBeTruthy();
    expect(screen.getByText("Roya & Farhad")).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "Points: We 480, They 130" }),
    ).toBeTruthy();
  });

  test("for a person who watches the columns are the two teams", () => {
    sheet(sampleShelemPlay(), true, ["Team 1", "Team 2"]);
    expect(
      screen.getAllByRole("columnheader").map((head) => head.textContent),
    ).toEqual(["Hand", "Declarer", "Bid", "Team 1", "Team 2"]);
    expect(
      screen.getByRole("img", { name: "Points: Team 1 480, Team 2 130" }),
    ).toBeTruthy();
  });

  test("says so when no hand has been played", () => {
    sheet({ ...sampleShelemDeal(), history: [], score: [0, 0] }, true);
    expect(screen.getByText("No hand has been played yet.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });
});
