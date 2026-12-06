import { spades, type SpadesState } from "@charbarg/engine";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, test, vi } from "vitest";
import { I18nProvider } from "../../../src/i18n/I18n.tsx";
import type { Lang } from "../../../src/i18n/format.ts";
import { LayoutProvider } from "../../../src/layout/LayoutMode.tsx";
import { SAMPLE_SITE } from "../../../src/sample/site.ts";
import {
  sampleSpadesBidding,
  sampleSpadesHistory,
  sampleSpadesPlay,
  type PastSpadesHand,
} from "../../../src/sample/spades/game.ts";
import {
  BidControls,
  BidsPad,
  BlindControls,
  SpadeMark,
} from "../../../src/screens/table/spades/SpadesBidding.tsx";
import { SpadesHandEnd } from "../../../src/screens/table/spades/SpadesHandEnd.tsx";
import {
  SpadesScoreLine,
  SpadesScoreSheet,
} from "../../../src/screens/table/spades/SpadesScore.tsx";
import {
  bidChoices,
  sheetHands,
} from "../../../src/screens/table/spades/spadesTable.ts";
import { useTeamWords } from "../../../src/screens/table/teams.ts";

const NAMES = ["Ali", "Saman", "Nasrin", "Bot"];
const nameOf = (seat: number) => NAMES[seat]!;

function show(part: ReactNode, lang: Lang = "en") {
  render(
    <I18nProvider currency={SAMPLE_SITE.currency} lang={lang}>
      <LayoutProvider force="desktop">{part}</LayoutProvider>
    </I18nProvider>,
  );
}
const button = (name: string) => screen.getByRole("button", { name });
const cells = (of: HTMLElement) =>
  within(of)
    .getAllByRole("cell")
    .map((cell) => cell.textContent);

describe("the pad with the bids", () => {
  test("has a row for each seat in bidding order, and marks who bids now", () => {
    show(
      <BidsPad view={spades.view(sampleSpadesBidding(), 0)} nameOf={nameOf} />,
    );
    expect(screen.getAllByRole("row").map((row) => row.textContent)).toEqual([
      "Nasrin3",
      "Bot2",
      "Ali",
      "Saman",
    ]);
    expect(screen.getByText("Ali").closest("tr")!.className).toBe("is-current");
  });
});

describe("my bid", () => {
  const controls = (state: SpadesState, lang: Lang = "en") => {
    const onBid = vi.fn();
    show(
      <BidControls choices={bidChoices(spades.view(state, 0))} onBid={onBid} />,
      lang,
    );
    return onBid;
  };

  test("starts at the lowest bid, whatever my cards are: the page gives no advice", async () => {
    // This hand counts to 4 by the careful count of the rules.
    const onBid = controls(sampleSpadesBidding());
    expect(button("Bid 1")).toBeTruthy();
    await userEvent.click(button("One more"));
    await userEvent.click(button("One more"));
    await userEvent.click(button("One less"));
    await userEvent.click(button("Bid 2"));
    await userEvent.click(button("Nil"));
    expect(onBid.mock.calls).toEqual([[2], ["nil"]]);
  });

  test("stops at 1 and at 13", async () => {
    controls(sampleSpadesBidding());
    expect(button("One less").getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(button("One less"));
    expect(button("Bid 1")).toBeTruthy();
    for (let step = 0; step < 14; step++) {
      await userEvent.click(button("One more"));
    }
    expect(button("Bid 13")).toBeTruthy();
    expect(button("One more").getAttribute("aria-disabled")).toBe("true");
  });

  test("in Persian the numbers are Persian", async () => {
    controls(sampleSpadesBidding(), "fa");
    await userEvent.click(button("یکی بیشتر"));
    expect(button("۲ می‌خوانم")).toBeTruthy();
    expect(button("نیل")).toBeTruthy();
  });

  test("with my cards face down I look, or I bid Blind Nil", async () => {
    const onLook = vi.fn();
    const onBlindNil = vi.fn();
    show(<BlindControls onLook={onLook} onBlindNil={onBlindNil} />);
    await userEvent.click(button("Look at my cards"));
    await userEvent.click(button("Blind Nil"));
    expect(onLook).toHaveBeenCalledOnce();
    expect(onBlindNil).toHaveBeenCalledOnce();
  });
});

describe("the spade mark", () => {
  test("says if spades are broken", () => {
    show(<SpadeMark broken={false} />);
    const shut = screen.getByRole("img", { name: "Spades are not broken yet" });
    expect(shut.classList.contains("trump--shut")).toBe(true);
    expect(within(shut).getByText("Not broken")).toBeTruthy();
    show(<SpadeMark broken />);
    const open = screen.getByRole("img", { name: "Spades are broken" });
    expect(open.classList.contains("trump--shut")).toBe(false);
    expect(within(open).getByText("Broken")).toBeTruthy();
  });
});

/** The end of a hand, with the words of the two teams of this page. */
function HandEnd(props: {
  hand: PastSpadesHand;
  we: 0 | 1;
  past: number;
  watching: boolean;
}) {
  const { we, watching } = props;
  const teams = [
    ["Ali", "Nasrin"],
    ["Saman", "Bot"],
  ] as const;
  const words = useTeamWords(watching, [teams[we], teams[1 - we]!]);
  return (
    <SpadesHandEnd
      hand={sampleSpadesHistory(props.past, [props.hand]).at(-1)!}
      we={we}
      words={words}
      whoOf={(seat) =>
        !watching && seat % 2 === we && seat < 2 ? "You" : nameOf(seat)
      }
      seconds={4}
    />
  );
}

describe("the end of a hand", () => {
  const end = (
    hand: PastSpadesHand,
    we: 0 | 1 = 0,
    past = 4,
    watching = false,
  ) => show(<HandEnd hand={hand} we={we} past={past} watching={watching} />);
  const rows = () =>
    Object.fromEntries(
      screen
        .getAllByRole("row")
        .slice(1)
        .map((row) => [
          within(row).getByRole("rowheader").textContent,
          cells(row),
        ]),
    );

  test("a plain hand: the bid, the tricks, the bags and the points of both teams", () => {
    end([
      [4, 4, 3, 2],
      [5, 3, 3, 2],
    ]);
    expect(screen.getByText("Hand 5")).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Your team made its bid" }),
    ).toBeTruthy();
    expect(rows()).toEqual({
      Bid: ["7", "6"],
      "Tricks won": ["8", "5"],
      Bags: ["+15 now", "05 now"],
      Points: ["+71", "−60"],
    });
    expect(
      screen.getByRole("img", { name: "Points: We 275, They 125" }),
    ).toBeTruthy();
    expect(screen.getByText("Next hand in 4 seconds")).toBeTruthy();
  });

  test("a Nil that was made, and the tenth bag that costs 100", () => {
    end([
      [2, "nil", 2, 3],
      [6, 0, 4, 3],
    ]);
    expect(rows()).toEqual({
      Bid: ["4", "3 + Nil"],
      "Tricks won": ["10", "3"],
      Nil: ["–", "Saman made it+100"],
      Bags: ["+60 now", "05 now"],
      "10 bags": ["−100", "–"],
      Points: ["−54", "+130"],
    });
  });

  test("my own failed Blind Nil, seen with my team first", () => {
    // I bid Blind Nil and won a trick. Nasrin bid 4 and won 4.
    end(
      [
        ["blindNil", 3, 4, 3],
        [1, 3, 4, 5],
      ],
      0,
      2,
    );
    expect(
      screen.getByRole("heading", { name: "Your team made its bid" }),
    ).toBeTruthy();
    expect(rows()).toMatchObject({
      Bid: ["4 + Blind Nil", "6"],
      Nil: ["You failed−200", "–"],
      Points: ["−159", "+62"],
    });
  });

  test("a person who watches reads the teams by their players", () => {
    end(
      [
        [2, "nil", 2, 3],
        [6, 0, 4, 3],
      ],
      0,
      4,
      true,
    );
    expect(
      screen.getByRole("heading", { name: "Ali & Nasrin made the bid" }),
    ).toBeTruthy();
    expect(
      screen.getAllByRole("columnheader").map((head) => head.textContent),
    ).toEqual(["", "Team 1", "Team 2"]);
    // Nobody is "You" for a person who watches.
    expect(rows().Nil).toEqual(["–", "Saman made it+100"]);
  });

  test("the other team reads the same hand from its side", () => {
    end(
      [
        [4, 4, 3, 2],
        [5, 3, 3, 2],
      ],
      1,
    );
    expect(
      screen.getByRole("heading", { name: "Your team did not make its bid" }),
    ).toBeTruthy();
    expect(rows()).toMatchObject({ Bid: ["6", "7"], Points: ["−60", "+71"] });
  });
});

describe("the score line", () => {
  test("shows tricks won and bid for each team, and the bags", () => {
    show(
      <SpadesScoreLine
        sides={[
          { count: { won: 3, bid: 7 }, bags: 4 },
          { count: { won: 3, bid: 6 }, bags: 1 },
        ]}
        score={[204, 185]}
      />,
    );
    expect(
      screen.getByRole("img", { name: "We: 3 tricks won, bid 7" }).textContent,
    ).toBe("We3/74 bags");
    expect(
      screen.getByRole("img", { name: "They: 3 tricks won, bid 6" })
        .textContent,
    ).toBe("They3/61 bag");
  });

  test("has no tricks while the seats bid", () => {
    show(
      <SpadesScoreLine
        sides={[
          { count: null, bags: 1 },
          { count: null, bags: 3 },
        ]}
        score={[-19, 93]}
      />,
    );
    expect(document.querySelector(".hand-points")).toBeNull();
    expect(
      screen.getByRole("img", { name: "Points: We −19, They 93" }),
    ).toBeTruthy();
  });
});

describe("the score sheet", () => {
  const sheet = (withScore: boolean, lang: Lang = "en") =>
    show(
      <SpadesScoreSheet
        stake={1000}
        hands={sheetHands(spades.view(sampleSpadesPlay(), 0))}
        teams={{ we: ["Ali", "Nasrin"], they: ["Saman", "Bot"], bags: [4, 5] }}
        score={withScore ? [204, 185] : undefined}
      />,
      lang,
    );

  test("names both teams with their bags and lists the hands, newest first", () => {
    sheet(false);
    expect(screen.getByText("Match to 500 points · Stake €10")).toBeTruthy();
    expect(screen.getByText("Ali & Nasrin")).toBeTruthy();
    expect(screen.getByText("4 bags")).toBeTruthy();
    expect(screen.getByText("5 bags")).toBeTruthy();
    expect(
      screen
        .getAllByRole("row")
        .slice(1)
        .map((row) => cells(row)),
    ).toEqual([
      ["4", "9/7", "72", "4/3", "31"],
      ["3", "6/5 + Nil", "151", "7/6", "61"],
      ["2", "7/8", "−80", "6/4", "42"],
      ["1", "7/6", "61", "6/5", "51"],
    ]);
    // The side box has no large score. The phone panel has it.
    expect(screen.queryByRole("img", { name: /^Points:/ })).toBeNull();
  });

  test("the phone panel also has the score of the match", () => {
    sheet(true);
    expect(
      screen.getByRole("img", { name: "Points: We 204, They 185" }),
    ).toBeTruthy();
  });

  test("in Persian a cell reads “9 of 7”", () => {
    sheet(false, "fa");
    expect(cells(screen.getAllByRole("row")[1]!)[1]).toBe("۹\u00a0از ۷");
  });
});
