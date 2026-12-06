import { twentyOne, type TwentyOneState } from "@charbarg/engine";
import type { TableInfo } from "@charbarg/protocol";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { I18nProvider } from "../../../src/i18n/I18n.tsx";
import type { Lang } from "../../../src/i18n/format.ts";
import {
  LayoutProvider,
  type LayoutMode,
} from "../../../src/layout/LayoutMode.tsx";
import { sampleMe, samplePeople } from "../../../src/sample/people.ts";
import { SAMPLE_SITE } from "../../../src/sample/site.ts";
import {
  ME,
  sampleBetState,
  sampleEndState,
  sampleInsuranceState,
  sampleMessage,
  samplePlayState,
  sampleRefillState,
  sampleRound,
  sampleSeatUsers,
  sampleSplitState,
  sampleStep,
} from "../../../src/sample/twenty-one/game.ts";
import {
  asGone,
  asWatcher,
  sampleNewTwentyOneTable,
  sampleTwentyOneTable,
} from "../../../src/sample/twenty-one/tables.ts";
import { TwentyOneTableScreen } from "../../../src/screens/table/twenty-one/TwentyOneTableScreen.tsx";
import type { TwentyOneGameMessage } from "../../../src/screens/table/twenty-one/twentyOneTable.ts";
import { ToastProvider } from "../../../src/ui/Toast.tsx";

type Props = Parameters<typeof TwentyOneTableScreen>[0];

/** The table and the message of a round of the sample, for a viewer. */
function roundOf(
  state: TwentyOneState,
  number: number,
  viewer: number | "spectator" = ME,
  lang: Lang = "en",
): { table: TableInfo; game: TwentyOneGameMessage } {
  return {
    table: sampleTwentyOneTable(lang, number, state),
    game: sampleMessage(
      sampleRound(state, number),
      null,
      viewer,
      sampleSeatUsers(lang),
    ),
  };
}

function page(
  over: Partial<Props> = {},
  layout: LayoutMode = "desktop",
  lang: Lang = "en",
) {
  const props: Props = {
    me: sampleMe(lang),
    ...roundOf(sampleBetState(), 8, ME, lang),
    connected: true,
    chat: [],
    reaction: null,
    voice: { micOn: true, talking: [0], muted: [] },
    onAction: () => {},
    onSendChat: () => {},
    onReact: () => {},
    onToggleMic: () => {},
    onToggleMute: () => {},
    onSendInvite: () => {},
    onStart: () => {},
    onFillBots: null,
    onSit: null,
    end: null,
    onPlayAgain: () => {},
    onSeeAccounts: () => {},
    onLeave: () => {},
    ...over,
  };
  return (
    <I18nProvider currency={SAMPLE_SITE.currency} lang={lang}>
      <LayoutProvider force={layout}>
        <ToastProvider>
          <MemoryRouter>
            <TwentyOneTableScreen {...props} />
          </MemoryRouter>
        </ToastProvider>
      </LayoutProvider>
    </I18nProvider>
  );
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const cloth = () => within(document.querySelector<HTMLElement>(".cloth")!);
/** The words of a part of the cloth, without its stars and its cards. */
function words(part: Element | null | undefined): string {
  if (!part) return "";
  const copy = part.cloneNode(true) as Element;
  for (const mark of copy.querySelectorAll(
    ".monogram, .playing-card, .voice-btn, .empty-seat",
  )) {
    mark.remove();
  }
  return copy.textContent;
}
const now = () => words(document.querySelector(".t21-now"));
/** The seats of the other players, by the text they show. */
const seats = () => [...document.querySelectorAll(".t21-seat")].map(words);
const dealer = () => document.querySelector(".t21-dealer")!;
const me = () => words(document.querySelector(".t21-me"));
const myHands = () => [...document.querySelectorAll(".t21-col")];
const cards = (within_: Element) =>
  [...within_.querySelectorAll(".playing-card[aria-label]")].map((card) =>
    card.getAttribute("aria-label"),
  );
const sheet = () => within(document.querySelector<HTMLElement>(".score-box")!);
const rows = (table: HTMLElement) =>
  within(table)
    .getAllByRole("row")
    .slice(1)
    .map((row) => row.textContent);

afterEach(() => vi.useRealTimers());

describe("betting", () => {
  test("the cloth shows the dealer, the other seats with what they do, and my chips", () => {
    render(page());
    expect(words(dealer())).toBe("Dealer");
    expect(seats()).toEqual([
      "Yasaman1210Bet 100",
      "Kian460Choosing a bet",
      "Leila950Bet 50",
      "Empty",
    ]);
    // Kian must still choose: his star has the turn mark.
    expect(
      document.querySelectorAll(".t21-seat .seat-mark.is-turn"),
    ).toHaveLength(1);
    expect(me()).toBe("Ali940 chips");
    expect(now()).toBe("Place your betEveryone bets at the same time.");
    expect(screen.getByText("21", { selector: ".score-line b" })).toBeTruthy();
    expect(screen.getByText("Bets 10 to 500")).toBeTruthy();
    expect(screen.getByText("Round 8")).toBeTruthy();
    expect(screen.getByText("21 · Open to all · No stake")).toBeTruthy();
  });

  test("a quick amount or the stepper sets the bet, and the bet goes out", async () => {
    const onAction = vi.fn();
    render(page({ onAction }));
    // The bet starts at the lowest of the table, not at an amount the
    // page picked.
    expect(button("Bet 10")).toBeTruthy();
    expect(button("10").getAttribute("aria-pressed")).toBe("true");
    expect(button("50").getAttribute("aria-pressed")).toBe("false");

    await userEvent.click(button("100"));
    expect(button("Bet 100")).toBeTruthy();
    await userEvent.click(button("More"));
    await userEvent.click(button("More"));
    expect(
      within(screen.getByRole("group", { name: "Bet" })).getByText("120"),
    ).toBeTruthy();
    await userEvent.click(button("Less"));
    expect(onAction).not.toHaveBeenCalled();
    await userEvent.click(button("Bet 110"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith({
      type: "bet",
      amount: 110,
    });
  });

  test("the bet never leaves the range the server gives", async () => {
    const poor = sampleBetState();
    poor.seats[ME] = { ...poor.seats[ME]!, stack: 75 };
    render(page(roundOf(poor, 8)));
    // 100 and 500 are more than my chips allow.
    expect(button("100").getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(button("100"));
    expect(button("Bet 10")).toBeTruthy();
    await userEvent.click(button("50"));
    await userEvent.click(button("More"));
    await userEvent.click(button("More"));
    await userEvent.click(button("More"));
    expect(button("Bet 70")).toBeTruthy();
    expect(button("More").getAttribute("aria-disabled")).toBe("true");
    for (let step = 0; step < 8; step++) await userEvent.click(button("Less"));
    expect(button("Bet 10")).toBeTruthy();
  });

  test("I can sit out", async () => {
    const onAction = vi.fn();
    render(page({ onAction }));
    await userEvent.click(button("Sit out"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ type: "sitOut" });
  });

  test("after my bet I wait for the others, with no buttons", () => {
    const bet = sampleStep(sampleRound(sampleBetState(), 8), ME, {
      type: "bet",
      amount: 50,
    });
    render(
      page({
        table: sampleTwentyOneTable("en", 8, bet.state),
        game: sampleMessage(bet, null),
      }),
    );
    expect(now()).toBe("You bet 50Waiting for the other bets");
    expect(me()).toBe("Ali890 chips");
    expect(screen.queryByRole("button", { name: /^Bet/ })).toBeNull();
  });

  test("with no connection there are no buttons", () => {
    render(page({ connected: false }));
    expect(screen.queryByRole("button", { name: /^Bet/ })).toBeNull();
    // The frame lays a layer over the cloth.
    expect(
      screen.getByRole("heading", { name: "Connection lost" }),
    ).toBeTruthy();
  });

  test("the last seconds of the time to bet count down", () => {
    vi.useFakeTimers();
    const { table, game } = roundOf(sampleBetState(), 8);
    render(page({ table, game: { ...game, now: Date.now() } }));
    // Seats that act together have 30 seconds, also with no turn timer.
    expect(document.querySelector(".t21-now__sec")).toBeNull();
    act(() => vi.advanceTimersByTime(23_000));
    expect(document.querySelector(".t21-now__sec")!.textContent).toBe("7");
  });
});

describe("insurance", () => {
  test("the dealer shows an ace and a card face down, and I am asked", async () => {
    const onAction = vi.fn();
    render(page({ ...roundOf(sampleInsuranceState(), 9), onAction }));
    expect(cards(dealer())).toEqual(["A Spades"]);
    expect(
      within(dealer() as HTMLElement).getByRole("img", {
        name: "one card face down",
      }),
    ).toBeTruthy();
    expect(dealer().querySelector(".t21-total")!.textContent).toBe("11");
    expect(seats()).toEqual([
      "Yasaman126020Insured",
      "Kian38011Deciding",
      "Leila1075Sits out this round",
      "Empty",
    ]);
    expect(now()).toBe("Insurance?");
    expect(
      cloth().getByText(
        "The dealer shows an ace. Insurance costs 25, half your bet. It pays 2 to 1 if the dealer has a Blackjack.",
      ),
    ).toBeTruthy();
    await userEvent.click(button("Insurance · 25"));
    expect(onAction).toHaveBeenLastCalledWith({
      type: "insurance",
      take: true,
    });
    await userEvent.click(button("No insurance"));
    expect(onAction).toHaveBeenLastCalledWith({
      type: "insurance",
      take: false,
    });
  });
});

describe("my turn", () => {
  test("two eights: hit, stand, double and split, and each goes out", async () => {
    const onAction = vi.fn();
    render(page({ ...roundOf(samplePlayState(), 14), onAction }));
    expect(now()).toBe("Your turn");
    const [hand] = myHands();
    expect(cards(hand!)).toEqual(["8 Spades", "8 Hearts"]);
    expect(hand!.classList.contains("is-act")).toBe(true);
    expect(words(hand)).toBe("16Bet 50");
    for (const [name, type] of [
      ["Hit", "hit"],
      ["Stand", "stand"],
      ["Double", "double"],
      ["Split", "split"],
    ] as const) {
      await userEvent.click(button(name));
      expect(onAction).toHaveBeenLastCalledWith({ type });
    }
  });

  test("four hands after splits: the one in turn is marked, the next one waits", () => {
    render(page(roundOf(sampleSplitState(), 14)));
    expect(now()).toBe("Your turnHand 3 of 4");
    const hands = myHands();
    expect(hands).toHaveLength(4);
    expect(hands.map((hand) => hand.className)).toEqual([
      "t21-col",
      "t21-col",
      "t21-col is-act",
      "t21-col is-wait",
    ]);
    expect(document.querySelector(".t21-cols--4")).not.toBeNull();
    // With chips for one more bet and four hands, there is no split.
    expect(screen.queryByRole("button", { name: "Split" })).toBeNull();
    expect(button("Double")).toBeTruthy();
  });

  test("a soft hand shows both totals", () => {
    const state = samplePlayState();
    state.seats[ME]!.hands[0]!.cards = ["AS", "6H"];
    render(page(roundOf(state, 14)));
    expect(words(myHands()[0])).toBe("7 or 17Bet 50");
  });

  test("a card that I get slides in", () => {
    const before = sampleRound(samplePlayState(), 14);
    const hit = sampleStep(before, ME, { type: "hit" });
    const table = sampleTwentyOneTable("en", 14, hit.state);
    const { rerender } = render(
      page({ table, game: sampleMessage(before, null) }),
    );
    rerender(page({ table, game: sampleMessage(hit, null) }));
    const [hand] = myHands();
    expect(hand!.querySelectorAll(".playing-card")).toHaveLength(3);
    expect(hand!.querySelectorAll(".playing-card.is-new")).toHaveLength(1);
  });

  test("another player's turn: I read how my hand stands and whose turn it is", () => {
    const state = samplePlayState();
    state.seats[ME]!.hands[0]!.done = true;
    state.seats[1]!.hands[0]!.done = false;
    state.turn = { seat: 1, hand: 0 };
    render(page(roundOf(state, 14)));
    expect(now()).toBe("Stand · 16Kian’s turn");
    expect(screen.queryByRole("button", { name: "Hit" })).toBeNull();
    expect(
      document.querySelectorAll(".t21-seat .seat-mark.is-turn"),
    ).toHaveLength(1);
  });
});

describe("the end of a round", () => {
  test("every hand has its outcome, and the dealer shows all cards", async () => {
    const { table, game } = roundOf(sampleEndState(), 8);
    render(page({ table: { ...table, nextHandAt: game.now + 5000 }, game }));
    expect(cards(dealer())).toEqual(["7 Clubs", "10 Diamonds"]);
    expect(dealer().querySelector(".t21-total")!.textContent).toBe("17");
    expect(seats()).toEqual([
      "Yasaman1410Win +100",
      "Kian420Bust −40",
      "Leila1075Blackjack +75",
      "Empty",
    ]);
    expect(me()).toBe("Ali1040 chipsThis round: +100");
    expect(words(myHands()[0])).toBe("Win +100Bet 100 · doubled");
    expect(now()).toBe("Next round in 5 seconds");
    // The score sheet has what the round gave to each player.
    const [players] = sheet().getAllByRole("table");
    expect(rows(players!)).toEqual([
      "Ali1040+100",
      "Yasaman1410+100",
      "Kian420−40",
      "Leila1075+75",
    ]);
    expect(within(players!).getByRole("row", { name: /^Ali/ }).className).toBe(
      "is-current",
    );
  });

  test("the seconds to the next round count down on the clock of the server", () => {
    vi.useFakeTimers();
    const { table, game } = roundOf(sampleEndState(), 8);
    const at = Date.now();
    render(
      page({
        table: { ...table, nextHandAt: at + 4000 },
        game: { ...game, now: at },
      }),
    );
    expect(now()).toBe("Next round in 4 seconds");
    act(() => vi.advanceTimersByTime(3000));
    expect(now()).toBe("Next round in 1 second");
  });

  test("a player who ran out of chips reads about the free chips", () => {
    render(page(roundOf(sampleRefillState(), 14)));
    expect(now()).toBe(
      "You ran out of chipsYou get 1000 free chips for the next round.",
    );
    expect(me()).toBe("Ali1000 chipsThis round: −250");
    expect(myHands().map(words)).toEqual([
      "Lose −50Bet 50",
      "Lose −50Bet 50",
      "Lose −100Bet 100 · doubled",
      "Lose −50Bet 50",
    ]);
    // Kian split too: both of his hands show.
    expect(seats()[1]).toBe("Kian380Lose −40Bust −40");
  });

  test("the button on the cloth opens the leave question, with my chips", async () => {
    const onLeave = vi.fn();
    render(page({ ...roundOf(sampleEndState(), 8), onLeave }));
    await userEvent.click(
      cloth().getByRole("button", { name: "Leave the table" }),
    );
    const question = within(
      screen.getByRole("dialog", { name: "Leave the table?" }),
    );
    expect(question.getByText("Your seat becomes free")).toBeTruthy();
    expect(
      question.getByText(
        "You leave with 1040 chips. 21 is played for fun: nothing is added to who owes whom.",
      ),
    ).toBeTruthy();
    await userEvent.click(
      question.getByRole("button", { name: "Leave the table" }),
    );
    expect(onLeave).toHaveBeenCalledOnce();
  });

  test("leaving with a bet on the table says that the game finishes the round", async () => {
    render(page(roundOf(samplePlayState(), 14)));
    await userEvent.click(button("Leave the table"));
    const question = within(
      screen.getByRole("dialog", { name: "Leave the table?" }),
    );
    expect(
      question.getByText(
        "A round is in play. If you leave now, the game finishes it for you: it stands on your hands.",
      ),
    ).toBeTruthy();
  });
});

describe("the score sheet", () => {
  test("the players with their chips, and my last rounds, newest first", () => {
    render(page());
    expect(
      sheet().getByText(
        "Each player against the dealer · Play chips, no stake",
      ),
    ).toBeTruthy();
    const [players, mine] = sheet().getAllByRole("table");
    expect(rows(players!)).toEqual([
      "Ali940",
      "Yasaman1210",
      "Kian460",
      "Leila950",
    ]);
    expect(sheet().getByText("Your last rounds")).toBeTruthy();
    expect(rows(mine!)).toEqual(["7150+75", "62100−100", "5130+30", "41300"]);
  });

  test("a player who left stays on the sheet, with what they left with", () => {
    const { table, game } = roundOf(sampleBetState(), 8);
    const omid = samplePeople("en").omid;
    const sheetOf = table.sheet!;
    render(
      page({
        game,
        table: {
          ...table,
          sheet: {
            ...sheetOf,
            players: [
              ...sheetOf.players,
              {
                user: omid,
                seat: null,
                buyIns: 1,
                boughtIn: 1000,
                chips: null,
                leftWith: 1320,
                net: 320,
              },
            ],
          },
        },
      }),
    );
    const [players] = sheet().getAllByRole("table");
    expect(rows(players!).at(-1)).toBe("Omid · left1320");
  });
});

describe("people who come and go", () => {
  /** A table where a person sat down in the empty seat after the round began. */
  const withOmid = (table: TableInfo): TableInfo => ({
    ...table,
    seats: table.seats.map((seat, index) =>
      index === 3
        ? {
            kind: "person",
            user: samplePeople("en").omid,
            guest: false,
            connected: true,
            keptUntil: null,
            chips: 1000,
          }
        : seat,
    ),
  });

  test("a person who sat down in a round plays from the next one", () => {
    const { table, game } = roundOf(samplePlayState(), 14);
    render(page({ table: withOmid(table), game }));
    expect(seats()[3]).toBe("Omid1000Plays from the next round");
    expect(
      document.querySelectorAll(".t21-seat")[3]!.classList.contains("is-idle"),
    ).toBe(true);
  });

  test("I sat down in a round: I see it, hold no cards and have no buttons", () => {
    const state = samplePlayState();
    // The round began without me: my seat was empty then.
    state.seats[ME] = null;
    state.seats[1]!.hands[0]!.done = false;
    state.turn = { seat: 1, hand: 0 };
    const { table, game } = roundOf(state, 14, "spectator");
    const seated: TableInfo = {
      ...table,
      seats: table.seats.map((seat, index) =>
        index === ME && seat.kind === "person"
          ? { ...seat, chips: 1000 }
          : seat,
      ),
    };
    render(page({ table: seated, game }));
    expect(now()).toBe(
      "You play from the next roundThis round goes on without you.",
    );
    expect(me()).toBe("Ali1000 chips");
    expect(myHands()).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Hit" })).toBeNull();
    // I have a seat: I can write and react.
    expect(screen.getByPlaceholderText("Write a message")).toBeTruthy();
  });

  test("a player with no connection says so, also with cards on the table", () => {
    const { table, game } = roundOf(samplePlayState(), 14);
    const away: TableInfo = {
      ...table,
      seats: table.seats.map((seat, index) =>
        index === 0 && seat.kind === "person"
          ? { ...seat, connected: false }
          : seat,
      ),
    };
    render(page({ table: away, game }));
    expect(seats()[0]).toBe("Yasaman121019Reconnecting");
  });

  test("a player who left keeps their name on their cards, and the person who took the seat waits", () => {
    const { table, game } = roundOf(samplePlayState(), 14);
    // Kian left in the round. Omid took his seat.
    const left: TwentyOneGameMessage = {
      ...game,
      players: game.players.map((player, seat) =>
        seat === 1 && player ? { ...player, left: true } : player,
      ),
    };
    const omid = samplePeople("en").omid;
    const taken: TableInfo = {
      ...table,
      seats: table.seats.map((seat, index) =>
        index === 1 && seat.kind === "person"
          ? { ...seat, user: omid, chips: 1000 }
          : seat,
      ),
    };
    render(page({ table: taken, game: left }));
    // The cards are Kian's, with the chips he has in the round. The
    // stamp on his star says that he left.
    expect(seats()[1]).toBe("LeftKian42014");
    expect(
      document.querySelectorAll(".t21-seat")[1]!.querySelector(".left-stamp"),
    ).not.toBeNull();
    expect(seats().join()).not.toContain("Omid");
  });

  test("a person who watches sees all five seats, holds nothing, and can sit down", async () => {
    const onSit = vi.fn();
    const state = samplePlayState();
    state.seats[ME] = null;
    state.seats[1]!.hands[0]!.done = false;
    state.turn = { seat: 1, hand: 0 };
    const { table, game } = roundOf(state, 14, "spectator");
    render(
      page({
        table: asWatcher(table, samplePeople("en").ali),
        game,
        onSit,
      }),
    );
    expect(seats()).toEqual([
      "Yasaman121019",
      "Kian42014",
      "Leila1000Sits out this round",
      "Empty",
      "Empty",
    ]);
    expect(document.querySelector(".t21-me")).toBeNull();
    expect(now()).toBe("Kian’s turn");
    expect(cloth().getByText("You are watching")).toBeTruthy();
    expect(screen.queryByPlaceholderText("Write a message")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Leave the table" }),
    ).toBeNull();
    // The sheet has no rounds of mine.
    expect(sheet().queryByText("Your last rounds")).toBeNull();
    await userEvent.click(button("Sit down"));
    expect(onSit).toHaveBeenCalledOnce();
    // A free seat takes me too.
    await userEvent.click(
      screen.getAllByRole("button", { name: "Empty seat. Sit here" })[0]!,
    );
    expect(onSit).toHaveBeenCalledTimes(2);
  });

  /** Round 9 goes on without me: my seat is free. */
  function without(why: "away" | "left", gameId: string | null = "round-8") {
    const state = sampleBetState();
    state.seats[ME] = null;
    const next = roundOf(state, 9, "spectator");
    return {
      table: asGone(next.table, samplePeople("en").ali, 940, why, gameId),
      game: next.game,
    };
  }

  test("my seat was given up while I was away: the layer says so, with my chips, also on a page that comes back", async () => {
    const onSit = vi.fn();
    // The server says why the seat is free: the page does not guess.
    render(page({ ...without("away"), onSit }));
    const layer = within(document.querySelector<HTMLElement>(".result")!);
    expect(
      layer.getByRole("heading", { name: "You were away too long" }),
    ).toBeTruthy();
    expect(
      layer.getByText(
        "The round in play was finished for you: the game stood on your hands.",
      ),
    ).toBeTruthy();
    expect(
      layer.getByText(
        "Your connection was lost for more than 2 minutes. Your seat is free again.",
      ),
    ).toBeTruthy();
    expect(layer.getByText("You left with 940 chips")).toBeTruthy();
    expect(
      layer.getByText(
        "21 is played for fun: nothing is added to who owes whom.",
      ),
    ).toBeTruthy();
    await userEvent.click(
      layer.getByRole("button", { name: "Sit down again" }),
    );
    expect(onSit).toHaveBeenCalledOnce();
  });

  test("away between two rounds: the layer does not speak of a round that was finished for me", () => {
    // This site keeps a seat for 90 seconds: the layer says that time.
    render(page({ ...without("away", null), seatGraceSeconds: 90 }));
    const layer = within(document.querySelector<HTMLElement>(".result")!);
    expect(
      layer.getByText(
        "Your connection was lost for more than 90 seconds. Your seat is free again.",
      ),
    ).toBeTruthy();
    expect(
      layer.getByRole("heading", { name: "You were away too long" }),
    ).toBeTruthy();
    expect(layer.queryByText(/^The round in play was finished/)).toBeNull();
  });

  test("a person who left the table by hand and looks at it again reads nothing about being away", () => {
    render(page(without("left")));
    expect(document.querySelector(".result")).toBeNull();
    expect(screen.queryByText("You were away too long")).toBeNull();
    expect(cloth().getByText("You are watching")).toBeTruthy();
  });

  test("when I sit at the table, an old leaving shows no layer", () => {
    const seated = roundOf(sampleBetState(), 8);
    render(
      page({
        ...seated,
        table: {
          ...seated.table,
          you: {
            ...seated.table.you,
            left: { at: 0, why: "away", gameId: null },
          },
        },
      }),
    );
    expect(document.querySelector(".result")).toBeNull();
  });
});

describe("a turn that ran out", () => {
  const slip = () => document.querySelector(".cloth .slip")?.textContent;
  /** Round 14 a moment after the game stood for a seat. */
  function stoodFor(seat: number, lang: Lang = "en") {
    const state = samplePlayState();
    if (seat !== ME) {
      state.seats[seat]!.hands[0]!.done = false;
      state.turn = { seat, hand: 0 };
    }
    const round = sampleStep(
      sampleRound(state, 14),
      seat,
      { type: "stand" },
      true,
    );
    return {
      table: sampleTwentyOneTable(lang, 14, round.state),
      game: sampleMessage(round, null, ME, sampleSeatUsers(lang)),
    };
  }

  test("my time: the slip says what the game did for me, and goes away", () => {
    vi.useFakeTimers();
    render(page(stoodFor(ME)));
    expect(slip()).toBe("You ran out of timeThe game stood for you.");
    act(() => vi.advanceTimersByTime(6000));
    expect(slip()).toBeUndefined();
  });

  test("the time of another player: the slip names them", () => {
    render(page(stoodFor(1)));
    expect(slip()).toBe("Kian ran out of timeThe game stood for Kian.");
    // It is my turn now, and my buttons are there.
    expect(button("Stand")).toBeTruthy();
  });

  test("no bet in time: the player sits out, and I read my own slip when others ran out too", () => {
    const state = sampleBetState();
    const late = twentyOne.seatsToAct(state);
    expect(late).toContain(ME);
    const other = late.find((seat) => seat !== ME)!;
    const table = sampleTwentyOneTable("en", 8, state);
    const users = sampleSeatUsers("en");
    const mine = sampleStep(
      sampleRound(state, 8),
      ME,
      { type: "sitOut" },
      true,
    );
    const theirs = sampleStep(mine, other, { type: "sitOut" }, true);
    const { rerender, unmount } = render(
      page({ table, game: sampleMessage(mine, null, ME, users) }),
    );
    expect(slip()).toBe("You ran out of timeYou sit out this round.");
    rerender(page({ table, game: sampleMessage(theirs, null, ME, users) }));
    expect(slip()).toBe("You ran out of timeYou sit out this round.");
    // A person who watches reads the newest one, by name.
    const name = users[other]!.name;
    const watched = asWatcher(table, samplePeople("en").ali);
    unmount();
    render(
      page({
        table: watched,
        game: sampleMessage(theirs, null, "spectator", users),
      }),
    );
    expect(slip()).toBe(`${name} ran out of time${name} sits out this round.`);
  });

  test("no answer about insurance in time", () => {
    const state = sampleInsuranceState();
    const round = sampleStep(
      sampleRound(state, 9),
      ME,
      { type: "insurance", take: false },
      true,
    );
    render(
      page({
        table: sampleTwentyOneTable("en", 9, round.state),
        game: sampleMessage(round, null, ME, sampleSeatUsers("en")),
      }),
    );
    expect(slip()).toBe(
      "You ran out of timeThe game took no insurance for you.",
    );
  });

  test("in Persian", () => {
    render(page(stoodFor(1, "fa"), "phone", "fa"));
    expect(slip()).toBe("وقت کیان تمام شدبازی به جای کیان ایستاد.");
  });
});

describe("before the first round", () => {
  test("one player is enough: the host reads what the game is and starts it", async () => {
    const onStart = vi.fn();
    render(page({ table: sampleNewTwentyOneTable("en"), game: null, onStart }));
    expect(words(dealer())).toBe("Dealer");
    expect(seats()).toEqual(["Empty", "Empty", "Empty", "Empty"]);
    expect(now()).toBe("Before the game4 seats are free");
    expect(cloth().getByText("Each player against the dealer")).toBeTruthy();
    expect(
      cloth().getByText(
        "Play chips, no stake. Everyone starts with 1000 chips. One player is enough. A new player joins at the next round.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Round 1")).toBeTruthy();
    expect(
      sheet().getByText("You have not played a round here yet."),
    ).toBeTruthy();
    await userEvent.click(button("Start the game"));
    expect(onStart).toHaveBeenCalledOnce();
  });

  test("an old round is not shown at a table that waits", () => {
    const { game } = roundOf(sampleEndState(), 8);
    render(page({ table: sampleNewTwentyOneTable("en"), game }));
    expect(myHands()).toHaveLength(0);
    expect(now()).toBe("Before the game4 seats are free");
  });
});

describe("Persian and the phone", () => {
  test("Persian words and digits, Latin ranks, and the sign in front of a number", () => {
    render(page(roundOf(sampleEndState(), 8, ME, "fa"), "phone", "fa"));
    expect(words(dealer())).toBe("دیلر۱۷");
    expect(seats()[1]).toBe("کیان۴۲۰سوخت −۴۰");
    expect(me()).toBe("علی۱۰۴۰ ژتوناین دور: +۱۰۰");
    expect(cards(dealer())).toEqual(["7 گشنیز", "10 خشت"]);
    // The cloth and the cards do not mirror.
    expect(document.querySelector(".cloth")!.getAttribute("dir")).toBe("ltr");
    expect(screen.getAllByText("شرط از ۱۰ تا ۵۰۰").length).toBeGreaterThan(0);
  });

  test("in a short window the cards get smaller, and then the seats of the others, to fit their place", () => {
    // The seats ask for 240 px, and their place has 180.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    const height = (name: "offsetHeight" | "clientHeight", px: number) =>
      vi.spyOn(HTMLElement.prototype, name, "get").mockReturnValue(px);
    const asked = height("offsetHeight", 240);
    const place = height("clientHeight", 180);
    const fit = () =>
      document
        .querySelector<HTMLElement>(".t21-seats")!
        .style.getPropertyValue("--fit");
    const tight = () =>
      document
        .querySelector<HTMLElement>(".t21-cloth")!
        .style.getPropertyValue("--tight");
    const { unmount } = render(page({}, "phone"));
    expect(tight()).toBe("1");
    expect(fit()).toBe("0.75");
    unmount();
    // With room enough everything keeps the size of the design.
    place.mockReturnValue(300);
    render(page({}, "phone"));
    expect(tight()).toBe("0");
    expect(fit()).toBe("1");
    asked.mockRestore();
    place.mockRestore();
    vi.unstubAllGlobals();
  });

  test("on the phone the score sheet is in the panel behind the handle", async () => {
    render(page({}, "phone"));
    await userEvent.click(button("Open the table panel"));
    const panel = within(document.querySelector<HTMLElement>(".table-panel")!);
    expect(panel.getByText("Your last rounds")).toBeTruthy();
    expect(panel.getByRole("button", { name: "Leave the table" })).toBeTruthy();
  });
});
