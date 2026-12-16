import {
  createRng,
  spades,
  spadesBot,
  type SpadesEvent,
  type SpadesState,
} from "@charbarg/engine";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { I18nProvider } from "../../../src/i18n/I18n.tsx";
import type { Lang } from "../../../src/i18n/format.ts";
import {
  LayoutProvider,
  type LayoutMode,
} from "../../../src/layout/LayoutMode.tsx";
import { sampleMe } from "../../../src/sample/people.ts";
import { sampleMessageOf } from "../../../src/sample/sampleGame.ts";
import { SAMPLE_SITE } from "../../../src/sample/site.ts";
import {
  sampleSpadesBidding,
  sampleSpadesBlind,
  sampleSpadesChat,
  sampleSpadesLead,
  sampleSpadesPlay,
  sampleSpadesTable,
} from "../../../src/sample/spades/game.ts";
import {
  HAND_RESULT_MS,
  TRICK_HOLD_MS,
} from "../../../src/screens/table/hokmTable.ts";
import { TIMEOUT_SLIP_MS } from "../../../src/screens/table/moments/Timeout.tsx";
import type { SpadesGameMessage } from "../../../src/screens/table/spades/spadesTable.ts";
import { SpadesTableScreen } from "../../../src/screens/table/spades/SpadesTableScreen.tsx";
import { ToastProvider } from "../../../src/ui/Toast.tsx";

type Props = Parameters<typeof SpadesTableScreen>[0];

/** The message a seat, or a person who watches, gets for a state. */
function message(
  state: SpadesState,
  events: SpadesEvent[] = [],
  seq = 0,
  viewer: number | "spectator" = 0,
): SpadesGameMessage {
  return sampleMessageOf(
    spades,
    { id: "g", state, seq, events, now: 0 },
    null,
    viewer,
  );
}

/** Let the bots play on from a state until `stop` says so. */
function playOn(
  from: SpadesState,
  stop: (events: SpadesEvent[]) => boolean,
): { before: SpadesState; state: SpadesState; events: SpadesEvent[] } {
  let state = from;
  for (let step = 0; step < 400; step++) {
    const [seat] = spades.seatsToAct(state);
    if (seat === undefined) break;
    const action = spadesBot(spades.view(state, seat), createRng(state.rng));
    const next = spades.apply(state, seat, action);
    if (stop(next.events)) return { before: state, ...next };
    state = next.state;
  }
  throw new Error("the game never got there");
}
const has = (type: SpadesEvent["type"]) => (events: SpadesEvent[]) =>
  events.some((event) => event.type === type);

function table(
  over: Partial<Props> = {},
  layout: LayoutMode = "desktop",
  lang: Lang = "en",
) {
  const props: Props = {
    me: sampleMe(lang),
    table: sampleSpadesTable(lang),
    game: message(sampleSpadesPlay()),
    connected: true,
    chat: sampleSpadesChat(lang),
    reaction: null,
    voice: null,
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
            <SpadesTableScreen {...props} />
          </MemoryRouter>
        </ToastProvider>
      </LayoutProvider>
    </I18nProvider>
  );
}

const cloth = () => within(document.querySelector<HTMLElement>(".cloth")!);
const layer = () => within(document.querySelector<HTMLElement>(".result")!);
const button = (name: string) => screen.getByRole("button", { name });
const seatText = (side: string) =>
  document.querySelector(`.seat--${side} .seat__who`)!.textContent;

afterEach(() => vi.useRealTimers());

describe("the bidding", () => {
  test("the pad, the bids of the seats, and my bid as an action", async () => {
    const onAction = vi.fn();
    render(table({ game: message(sampleSpadesBidding()), onAction }));
    expect(
      cloth()
        .getAllByRole("row")
        .map((row) => row.textContent),
    ).toEqual(["Nasrin3", "Bot2", "You", "Saman"]);
    // A seat that has bid says so under its name.
    expect(seatText("n")).toBe("NasrinPartnerBid 3");
    expect(seatText("w")).toBe("BotBid 2");
    expect(seatText("e")).toBe("Saman");
    expect(cloth().getByText("Your bid")).toBeTruthy();
    expect(cloth().getByText("Nasrin bid 3")).toBeTruthy();
    // No trick is played: no spade mark, and no tricks in the score line.
    expect(screen.queryByRole("img", { name: /^Spades are/ })).toBeNull();
    expect(document.querySelector(".score-line .hand-points")).toBeNull();

    // The controls start at the lowest bid, not at a count of my hand.
    expect(button("Bid 1")).toBeTruthy();
    await userEvent.click(button("One more"));
    await userEvent.click(button("One more"));
    await userEvent.click(button("Bid 3"));
    await userEvent.click(button("Nil"));
    expect(onAction.mock.calls).toEqual([
      [{ type: "bid", bid: 3 }],
      [{ type: "bid", bid: "nil" }],
    ]);
  });

  test("while another seat bids I see my own bid and no controls", () => {
    const state = spades.apply(sampleSpadesBidding(), 0, {
      type: "bid",
      bid: 4,
    }).state;
    render(table({ game: message(state) }));
    expect(document.querySelector(".my-seat__now")!.textContent).toBe(
      "Bid 4Saman is bidding",
    );
    expect(cloth().getByText("You · Bid 4")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Nil" })).toBeNull();
  });
});

describe("Blind Nil", () => {
  test("my cards are face down until I look, and looking shows them", async () => {
    const onAction = vi.fn();
    const blind = sampleSpadesBlind();
    const { rerender } = render(table({ game: message(blind), onAction }));
    expect(cloth().getByText("Your team is 112 points behind")).toBeTruthy();
    expect(cloth().getByText("Your cards are face down")).toBeTruthy();
    expect(document.querySelectorAll(".hand .playing-card--back")).toHaveLength(
      13,
    );
    expect(document.querySelector(".hand button")).toBeNull();
    expect(screen.queryByRole("button", { name: "Nil" })).toBeNull();
    await userEvent.click(button("Look at my cards"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ type: "look" });

    // The server turned my cards: now I bid like everyone else.
    const looked = spades.apply(blind, 0, { type: "look" });
    rerender(
      table({ game: message(looked.state, looked.events, 1), onAction }),
    );
    expect(document.querySelectorAll(".hand button")).toHaveLength(13);
    expect(cloth().getByText("How many tricks will you win?")).toBeTruthy();
    expect(button("Nil")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Blind Nil" })).toBeNull();
  });

  test("I bid Blind Nil, see my cards, and the table says what I bid", async () => {
    const onAction = vi.fn();
    const blind = sampleSpadesBlind();
    const { rerender } = render(table({ game: message(blind), onAction }));
    await userEvent.click(button("Blind Nil"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith({
      type: "bid",
      bid: "blindNil",
    });
    const bid = spades.apply(blind, 0, { type: "bid", bid: "blindNil" });
    rerender(table({ game: message(bid.state, bid.events, 1), onAction }));
    expect(document.querySelector(".my-seat__now")!.textContent).toBe(
      "You bid Blind NilSaman is bidding",
    );
    expect(cloth().getByText("You · Blind Nil")).toBeTruthy();
    expect(document.querySelectorAll(".hand button")).toHaveLength(13);
  });

  test("my partner waits with her cards face down", () => {
    render(table({ game: message(sampleSpadesBlind(), [], 0, 2) }));
    expect(cloth().getByText("Ali is bidding")).toBeTruthy();
    expect(cloth().getByText("Your cards are face down")).toBeTruthy();
    expect(document.querySelectorAll(".hand .playing-card--back")).toHaveLength(
      13,
    );
    expect(screen.queryByRole("button", { name: "Blind Nil" })).toBeNull();
  });
});

describe("play", () => {
  test("my lead before spades are broken: no spade may be led", async () => {
    const onAction = vi.fn();
    render(table({ game: message(sampleSpadesLead()), onAction }));
    expect(
      screen.getByRole("img", { name: "Spades are not broken yet" }),
    ).toBeTruthy();
    expect(document.querySelector(".my-seat__now")!.textContent).toBe(
      "Your leadNot spades yet",
    );
    expect(button("A Spades").classList.contains("is-no")).toBe(true);
    await userEvent.click(button("A Spades"));
    await userEvent.click(button("Q Diamonds"));
    expect(onAction).not.toHaveBeenCalled();
    expect(document.querySelector(".my-seat__now")!.textContent).toBe(
      "Your leadTap the card again to play it",
    );
    await userEvent.click(button("Q Diamonds"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith({
      type: "playCard",
      card: "QD",
    });
  });

  test("the seats say their tricks, the line says the tricks of the teams", () => {
    render(table());
    expect(screen.getByText("Spades · Open to all · 1 watching")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Spades are broken" })).toBeTruthy();
    expect(seatText("n")).toBe("NasrinPartnerWon 1 of 3");
    expect(seatText("e")).toBe("SamanWon 2 of 4");
    expect(cloth().getByText("You · Won 2 of 4")).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "We: 3 tricks won, bid 7" }),
    ).toBeTruthy();
    expect(cloth().getByText("You must follow Hearts")).toBeTruthy();
    expect(button("K Hearts").classList.contains("is-ok")).toBe(true);
    expect(button("K Spades").classList.contains("is-no")).toBe(true);
  });

  test("a seat that bid Nil says so with its tricks", () => {
    let state = sampleSpadesBidding();
    for (const [seat, bid] of [
      [0, 4],
      [1, "nil"],
    ] as const) {
      state = spades.apply(state, seat, { type: "bid", bid }).state;
    }
    render(table({ game: message(state) }));
    expect(seatText("e")).toBe("SamanNil · won 0");
  });

  test("a finished trick is held, and no card can be played meanwhile", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onAction = vi.fn();
    const before = sampleSpadesPlay();
    const mine = spades.apply(before, 0, { type: "playCard", card: "KH" });
    const last = spades.apply(mine.state, 1, { type: "playCard", card: "QS" });
    const { rerender } = render(table({ game: message(before), onAction }));
    rerender(table({ game: message(mine.state, mine.events, 1), onAction }));
    rerender(table({ game: message(last.state, last.events, 2), onAction }));
    expect(cloth().getByText("Saman takes the trick")).toBeTruthy();
    expect(document.querySelectorAll(".trick .playing-card")).toHaveLength(4);
    expect(seatText("e")).toBe("SamanWon 3 of 4");
    act(() => vi.advanceTimersByTime(TRICK_HOLD_MS));
    expect(document.querySelectorAll(".trick .playing-card")).toHaveLength(0);
    expect(cloth().getByText("Saman’s turn")).toBeTruthy();
  });

  test("a person who watches sees no card of a hand", () => {
    const base = sampleSpadesTable("en");
    render(
      table({
        table: { ...base, you: { ...base.you, seat: null } },
        game: message(sampleSpadesPlay(), [], 0, "spectator"),
      }),
    );
    expect(document.querySelector(".hand .playing-card")).toBeNull();
    expect(document.querySelectorAll(".trick .playing-card")).toHaveLength(2);
  });
});

describe("the only card I can play", () => {
  test("it stands lifted by itself, and with Auto-play on the page plays it and says so", () => {
    vi.useFakeTimers();
    const onAction = vi.fn();
    const me = sampleMe("en");
    const mine = { ...me, preferences: { ...me.preferences, autoPlay: true } };
    // I must follow hearts, and the king is my only heart.
    const base = sampleSpadesPlay();
    const state: SpadesState = {
      ...base,
      hands: base.hands.map((hand, seat) =>
        seat === 0
          ? hand.filter((one) => !one.endsWith("H") || one === "KH")
          : hand,
      ),
    };
    const page = render(table({ me: mine, game: message(state), onAction }));
    expect(button("K Hearts").classList.contains("is-picked")).toBe(true);
    expect(cloth().getByText("You must follow Hearts")).toBeTruthy();
    act(() => vi.advanceTimersByTime(2000));
    const action = { type: "playCard", card: "KH" } as const;
    expect(onAction).toHaveBeenCalledExactlyOnceWith(action);
    const step = spades.apply(state, 0, action);
    page.rerender(
      table({ me: mine, game: message(step.state, step.events, 1), onAction }),
    );
    expect(cloth().getByText("Auto-play: your only card")).toBeTruthy();
  });
});

describe("the end of a hand and of the match", () => {
  test("the result of a hand stays for a moment, then the next hand is dealt", () => {
    vi.useFakeTimers();
    const end = playOn(sampleSpadesPlay(), has("handEnded"));
    const { rerender } = render(table({ game: message(end.before) }));
    rerender(table({ game: message(end.state, end.events, 1) }));
    act(() => vi.advanceTimersByTime(TRICK_HOLD_MS));
    expect(layer().getByText("Hand 5")).toBeTruthy();
    expect(layer().getByRole("rowheader", { name: "Tricks won" })).toBeTruthy();
    // The hand is the first row of the score sheet now.
    expect(
      document.querySelectorAll(".score-box .score-sheet__hands tbody tr"),
    ).toHaveLength(5);

    act(() => vi.advanceTimersByTime(HAND_RESULT_MS));
    expect(document.querySelector(".result")).toBeNull();
    expect(cloth().getByText("Bids")).toBeTruthy();
    expect(screen.queryByRole("img", { name: /^Spades are/ })).toBeNull();
  });

  test("the end of the match says who won, after the last trick was shown", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onPlayAgain = vi.fn();
    const end = playOn(
      { ...sampleSpadesPlay(), score: [900, 0] },
      has("matchEnded"),
    );
    const over = { reason: "finished" as const, debts: null, leftBy: null };
    const { rerender } = render(table({ game: message(end.before, [], 98) }));
    rerender(
      table({
        game: message(end.state, end.events, 99),
        end: over,
        onPlayAgain,
      }),
    );
    expect(document.querySelector(".result")).toBeNull();
    act(() => vi.advanceTimersByTime(TRICK_HOLD_MS));
    expect(
      layer().getByRole("heading", { name: "Your team won the match" }),
    ).toBeTruthy();
    expect(layer().getByText("Match over · 5 hands")).toBeTruthy();
    await userEvent.click(
      layer().getByRole("button", { name: "Play another match" }),
    );
    expect(onPlayAgain).toHaveBeenCalledTimes(1);
  });
});

describe("who plays, from the message of the server", () => {
  const base = sampleSpadesTable("en");
  const saman = base.seats[1]!.kind === "person" ? base.seats[1]!.user : null;
  const players = base.seats.map((seat, at) => ({
    user: seat.kind === "person" ? seat.user : null,
    left: at === 1,
  }));
  const withSeat = (seat: (typeof base.seats)[number]) => ({
    ...base,
    seats: base.seats.map((old, at) => (at === 1 ? seat : old)),
  });

  test("a bot plays for a player who left: the seat says so, and the bids and the sheet keep the name", () => {
    const table1 = withSeat({ kind: "bot", standsInFor: saman, chips: null });
    const game = { ...message(sampleSpadesBidding()), players };
    render(table({ table: table1, game }));
    // Two bots sit at the table now: they are numbered by their seats.
    expect(seatText("e")).toBe("Bot 1for Saman");
    expect(
      cloth()
        .getAllByRole("row")
        .map((row) => row.textContent),
    ).toEqual(["Nasrin3", "Bot 22", "You", "Saman"]);
    // The team of the score sheet: Saman and the bot that held seat 3.
    expect(
      within(document.querySelector<HTMLElement>(".score-box")!).getByText(
        "Saman & Bot 2",
      ),
    ).toBeTruthy();
  });

  test("a player who left with no bot keeps the cards of the seat by name", () => {
    const game = { ...message(sampleSpadesBidding()), players };
    render(table({ table: withSeat({ kind: "empty" }), game }));
    expect(seatText("e")).toBe("Saman");
    expect(document.querySelector(".seat--e .left-stamp")!.textContent).toBe(
      "Left",
    );
    expect(cloth().getByRole("rowheader", { name: "Saman" })).toBeTruthy();
  });
});

describe("a player whose time ran out", () => {
  /** A step the server did for `seat`, because the time of its person ran out. */
  let steps = 0;
  const lateStep = (seat: number, events: SpadesEvent[]) => ({
    ...message(sampleSpadesBidding(), events, ++steps),
    timedOut: [seat],
  });
  const slip = () => document.querySelector(".slip");

  test("a slip says who, and what the game bid for them", () => {
    vi.useFakeTimers();
    const { rerender } = render(
      table({ game: message(sampleSpadesBidding()) }),
    );
    expect(slip()).toBeNull();

    rerender(table({ game: lateStep(1, [{ type: "bid", seat: 1, bid: 3 }]) }));
    expect(slip()!.textContent).toBe(
      "Saman ran out of timeThe game bid 3 for Saman.",
    );
    // A step of another player a moment later does not take it away.
    rerender(table({ game: message(sampleSpadesBidding(), [], 99) }));
    expect(slip()).not.toBeNull();
    act(() => vi.advanceTimersByTime(TIMEOUT_SLIP_MS));
    expect(slip()).toBeNull();
  });

  test("my own time: the slip speaks to me, for each thing the game can do", () => {
    const { rerender } = render(
      table({ game: lateStep(0, [{ type: "looked", seat: 0 }]) }),
    );
    expect(slip()!.textContent).toBe(
      "You ran out of timeThe game turned your cards face up.",
    );
    rerender(table({ game: lateStep(0, [{ type: "bid", seat: 0, bid: 2 }]) }));
    expect(slip()!.textContent).toBe(
      "You ran out of timeThe game bid 2 for you.",
    );
    rerender(
      table({
        game: lateStep(0, [
          { type: "cardPlayed", seat: 0, card: "2S" },
          { type: "spadesBroken", seat: 0 },
        ]),
      }),
    );
    expect(slip()!.textContent).toBe(
      "You ran out of timeThe game played 2 for you.",
    );
    expect(
      within(slip() as HTMLElement).getByRole("img", { name: "2 Spades" }),
    ).toBeTruthy();
  });

  test("another player whose cards the game turned up", () => {
    render(table({ game: lateStep(1, [{ type: "looked", seat: 1 }]) }));
    expect(slip()!.textContent).toBe(
      "Saman ran out of timeThe game turned the cards of Saman face up.",
    );
  });

  test("a step the server played for a player who left is no time-out", () => {
    const game = {
      ...lateStep(1, [{ type: "bid", seat: 1, bid: 3 }]),
      timedOut: [],
    };
    render(table({ game }));
    expect(slip()).toBeNull();
  });

  test("in Persian the slip reads naturally", () => {
    const game = lateStep(0, [{ type: "bid", seat: 0, bid: 2 }]);
    render(table({ game }, "phone", "fa"));
    expect(slip()!.textContent).toBe("وقت شما تمام شدبازی به جای شما ۲ خواند.");
  });
});

describe("a person who watches", () => {
  test("reads the name of a player whose time ran out, also of the first seat", () => {
    const base = sampleSpadesTable("en");
    const late = {
      ...message(
        sampleSpadesPlay(),
        [{ type: "looked", seat: 0 }],
        1,
        "spectator",
      ),
      timedOut: [0],
    };
    render(
      table({
        table: { ...base, you: { ...base.you, seat: null } },
        game: late,
      }),
    );
    expect(document.querySelector(".slip")!.textContent).toBe(
      "Ali ran out of timeThe game turned the cards of Ali face up.",
    );
  });

  test("has no cards, reads the teams by their players, and can take a seat", async () => {
    const onSit = vi.fn();
    const base = sampleSpadesTable("en");
    render(
      table({
        table: {
          ...base,
          you: { ...base.you, seat: null, canSit: true, canInvite: false },
        },
        game: message(sampleSpadesPlay(), [], 0, "spectator"),
        onSit,
      }),
    );
    expect(document.querySelector(".hand")).toBeNull();
    expect(cloth().getByText("You are watching")).toBeTruthy();
    expect(
      screen.getByRole("img", {
        name: "Ali & Nasrin: 3 tricks won, bid 7",
      }),
    ).toBeTruthy();
    const sheet = within(document.querySelector<HTMLElement>(".score-box")!);
    expect(
      sheet.getAllByRole("columnheader").map((head) => head.textContent),
    ).toEqual(["Hand", "Won / bid", "Team 1", "Won / bid", "Team 2"]);
    // The seat at the bottom is Ali's, with his tricks and no "You".
    expect(cloth().getByText("Won 2 of 4", { selector: ".my-seat i" }));
    await userEvent.click(cloth().getByRole("button", { name: "Sit down" }));
    expect(onSit).toHaveBeenCalledTimes(1);
  });
});

describe("before the game", () => {
  test("the table says the terms of a Spades match, and the sheet has no teams yet", () => {
    const base = sampleSpadesTable("en");
    render(table({ table: { ...base, status: "waiting" }, game: null }));
    expect(
      cloth().getByText("Match to 500 points · Stake €10 a player"),
    ).toBeTruthy();
    expect(screen.getAllByText("No hand has been played yet.")).toHaveLength(2);
    expect(document.querySelector(".score-sheet__teams")).toBeNull();
  });
});

describe("a bot plays in my seat", () => {
  test("the table is drawn from the seat that was mine, and the brief offers it back", async () => {
    const base = sampleSpadesTable("en");
    const me = sampleMe("en");
    // I sat in the second seat and was away too long: a bot holds it now.
    const held = {
      ...base,
      seats: base.seats.map((seat, at) =>
        at === 1
          ? ({
              kind: "bot",
              standsInFor: { id: me.id, name: me.name },
              chips: null,
            } as const)
          : seat,
      ),
      you: { ...base.you, seat: null, canSit: true },
    };
    const onSit = vi.fn();
    render(
      table({
        table: held,
        game: message(sampleSpadesPlay(), [], 0, "spectator"),
        onSit,
      }),
    );
    // My seat is at the bottom, with the bot in it.
    expect(document.querySelector(".my-seat")!.textContent).toContain(
      "Bot 1for you",
    );
    // The teams are still mine: my partner sits across, the score line
    // has my team first, and nothing says "Team 1".
    expect(document.querySelector(".seat--n")!.textContent).toContain(
      "Bot 2Partner",
    );
    expect(document.querySelector(".score-line")!.textContent).toMatch(
      /^We.*185–204.*They/,
    );
    expect(screen.queryByText("Team 1")).toBeNull();
    // In the place of a hand: what happened, and the way back.
    expect(document.querySelector(".hand")).toBeNull();
    expect(cloth().getByText("A bot plays in your seat")).toBeTruthy();
    await userEvent.click(
      screen.getByRole("button", { name: "Take my seat back" }),
    );
    expect(onSit).toHaveBeenCalledTimes(1);

    // In the bidding, the row of my seat says "You": the bid is mine, or
    // the bot made it for me.
    cleanup();
    render(
      table({
        table: held,
        game: message(sampleSpadesBidding(), [], 0, "spectator"),
      }),
    );
    expect(
      cloth()
        .getAllByRole("rowheader")
        .map((head) => head.textContent),
    ).toContain("You");
  });
});

describe("in Persian on the phone", () => {
  test("the table reads right to left with Persian numbers", () => {
    render(table({}, "phone", "fa"));
    expect(cloth().getByText("باید دل بازی کنید")).toBeTruthy();
    expect(cloth().getByText("شما · ۲ از ۴ دست")).toBeTruthy();
    expect(cloth().getByText("باز شد")).toBeTruthy();
    expect(document.querySelector(".my-seat")!.getAttribute("dir")).toBe("rtl");
  });
});
