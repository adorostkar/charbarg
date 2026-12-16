import {
  createRng,
  shelem,
  shelemBot,
  type ShelemEvent,
  type ShelemState,
} from "@charbarg/engine";
import { dealMs, SHELEM_ALL_PASSED } from "@charbarg/protocol";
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
import { sampleHand12Only } from "../../../src/sample/hand/game.ts";
import { sampleMe } from "../../../src/sample/people.ts";
import { sampleMessageOf } from "../../../src/sample/sampleGame.ts";
import {
  sampleShelemBidding,
  sampleShelemChat,
  sampleShelemLastCall,
  sampleShelemPlay,
  sampleShelemTable,
} from "../../../src/sample/shelem/game.ts";
import { SAMPLE_SITE } from "../../../src/sample/site.ts";
import {
  HAND_RESULT_MS,
  TRICK_HOLD_MS,
} from "../../../src/screens/table/hokmTable.ts";
import { TIMEOUT_SLIP_MS } from "../../../src/screens/table/moments/Timeout.tsx";
import { type ShelemGameMessage } from "../../../src/screens/table/shelem/shelemTable.ts";
import { ShelemTableScreen } from "../../../src/screens/table/shelem/ShelemTableScreen.tsx";
import { ToastProvider } from "../../../src/ui/Toast.tsx";

type Props = Parameters<typeof ShelemTableScreen>[0];

/** The message my seat gets for a state. */
function message(
  state: ShelemState,
  events: ShelemEvent[] = [],
  seq = 0,
  turnSeconds: number | null = null,
  now = 0,
): ShelemGameMessage {
  return sampleMessageOf(
    shelem,
    { id: "g", state, seq, events, now },
    turnSeconds,
  );
}

/** Let the bots play on from a state until `stop` says so. */
function playOn(
  from: ShelemState,
  stop: (events: ShelemEvent[]) => boolean,
): { before: ShelemState; state: ShelemState; events: ShelemEvent[] } {
  let state = from;
  for (let step = 0; step < 400; step++) {
    const [seat] = shelem.seatsToAct(state);
    if (seat === undefined) break;
    const action = shelemBot(shelem.view(state, seat), createRng(state.rng));
    const next = shelem.apply(state, seat, action);
    if (stop(next.events)) return { before: state, ...next };
    state = next.state;
  }
  throw new Error("the game never got there");
}
const has = (type: ShelemEvent["type"]) => (events: ShelemEvent[]) =>
  events.some((event) => event.type === type);

function table(
  over: Partial<Props> = {},
  layout: LayoutMode = "desktop",
  lang: Lang = "en",
) {
  const props: Props = {
    me: sampleMe(lang),
    table: sampleShelemTable(lang),
    game: message(sampleShelemPlay()),
    connected: true,
    keptUntil: null,
    chat: sampleShelemChat(lang),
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
            <ShelemTableScreen {...props} />
          </MemoryRouter>
        </ToastProvider>
      </LayoutProvider>
    </I18nProvider>
  );
}

const cloth = () => within(document.querySelector<HTMLElement>(".cloth")!);
const layer = () => within(document.querySelector<HTMLElement>(".result")!);
const card = (name: string) => screen.getByRole("button", { name });

afterEach(() => vi.useRealTimers());

describe("the Shelem table in a hand", () => {
  test("shows the game, the score, the seats and the bid of the declarer", () => {
    render(table());
    expect(screen.getByText("Shelem · Open to all · 1 watching")).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "We: 60 points in this hand" })
        .textContent,
    ).toBe("We60/120");
    expect(
      within(document.querySelector<HTMLElement>(".score-line")!).getByRole(
        "img",
        { name: "Points: We 480, They 130" },
      ),
    ).toBeTruthy();
    // I am the declarer: my star is gold and its tag says my bid.
    const mine = document.querySelector<HTMLElement>(".my-seat")!;
    expect(within(mine).getByText("Bid 120").className).toBe("hakem-tag");
    expect(mine.querySelector(".seat-mark.is-hakem")).toBeTruthy();
    expect(cloth().getAllByText("Bid 120")).toHaveLength(1);
    // Kaveh is my partner, Roya plays after me.
    expect(document.querySelector(".seat--n .seat__name")!.textContent).toBe(
      "Kaveh",
    );
    expect(document.querySelector(".seat--e .seat__name")!.textContent).toBe(
      "Roya",
    );
    // The side box has the score sheet of Shelem.
    expect(
      screen.getAllByText("Match to 1165 points · Stake €30"),
    ).toHaveLength(2);
    expect(
      screen.getAllByRole("columnheader", { name: "Declarer" }),
    ).toHaveLength(2);
  });

  test("the dealer is named while the seats call", () => {
    render(table({ game: message(sampleShelemBidding()) }));
    expect(cloth().getByText("You · Dealer")).toBeTruthy();
    expect(
      cloth().queryByText(/^Bid 1/, { selector: ".hakem-tag" }),
    ).toBeNull();
    // No card is played yet: the score line has only the match score.
    expect(document.querySelector(".hand-points")).toBeNull();
  });

  test("the seats of the game can be other seats of the table", () => {
    // Game seat 0 (me) sits in table seat 2, and so on around the table.
    const base = sampleShelemTable("en");
    const turned = {
      ...base,
      seats: [2, 3, 0, 1].map((seat) => base.seats[seat]!),
      you: { ...base.you, seat: 2 },
    };
    const game = { ...message(sampleShelemPlay()), seatMap: [2, 3, 0, 1] };
    render(table({ table: turned, game }));
    expect(document.querySelector(".seat--n .seat__name")!.textContent).toBe(
      "Kaveh",
    );
    expect(document.querySelector(".seat--w .seat__name")!.textContent).toBe(
      "Farhad",
    );
    // The score sheet names the declarer of the hand in play: me.
    const current = document.querySelector(".score-box tr.is-current")!;
    expect(current.textContent).toContain("Ali");
  });

  test("my action goes out, and not while a finished trick is held", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onAction = vi.fn();
    const before = sampleShelemPlay();
    const { rerender } = render(table({ game: message(before), onAction }));
    await userEvent.dblClick(card("K Clubs"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith({
      type: "playCard",
      card: "KC",
    });

    // The server played my card: the trick is over and Kaveh leads next.
    const step = shelem.apply(before, 0, { type: "playCard", card: "KC" });
    rerender(table({ game: message(step.state, step.events, 1), onAction }));
    expect(cloth().getByText("Kaveh takes the trick")).toBeTruthy();
    expect(cloth().getByText("This trick: 25 points")).toBeTruthy();
    expect(document.querySelectorAll(".trick .playing-card")).toHaveLength(4);
    expect(
      screen.getByRole("img", { name: "We: 85 points in this hand" }),
    ).toBeTruthy();

    act(() => vi.advanceTimersByTime(TRICK_HOLD_MS));
    expect(document.querySelectorAll(".trick .playing-card")).toHaveLength(0);
    expect(cloth().getByText("Kaveh’s turn")).toBeTruthy();
  });

  test("the result of a hand stays for a moment, then the next hand is dealt", () => {
    vi.useFakeTimers();
    const end = playOn(sampleShelemPlay(), has("handEnded"));
    const { rerender } = render(table({ game: message(end.before) }));
    rerender(table({ game: message(end.state, end.events, 1) }));
    act(() => vi.advanceTimersByTime(TRICK_HOLD_MS));
    expect(layer().getByText("Hand 6")).toBeTruthy();
    expect(layer().getByText(/You bid 120 · Trump: Hearts/)).toBeTruthy();
    // The hand that ended is a finished row of the score sheet now.
    expect(document.querySelector(".score-box tr.is-current")).toBeNull();

    act(() => vi.advanceTimersByTime(HAND_RESULT_MS));
    expect(document.querySelector(".result")).toBeNull();
    expect(cloth().getByText("Bidding")).toBeTruthy();
    expect(document.querySelectorAll(".hand .playing-card")).toHaveLength(12);
  });

  test("the countdown shows only in the last 8 seconds of my turn", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    render(table({ game: message(sampleShelemPlay(), [], 0, 20, 1_000_000) }));
    const row = document.querySelector(".my-seat")!;
    act(() => vi.advanceTimersByTime(11_000));
    expect(row.classList.contains("is-count")).toBe(false);
    act(() => vi.advanceTimersByTime(1_000));
    expect(row.querySelector(".my-seat__seconds")!.textContent).toBe("8");
  });

  test("with no connection nothing can be sent", async () => {
    const onAction = vi.fn();
    render(table({ connected: false, onAction }));
    expect(document.querySelector(".hand .is-ok")).toBeNull();
    await userEvent.click(card("K Clubs"));
    expect(onAction).not.toHaveBeenCalled();
  });
});

describe("the only card I can play", () => {
  test("it stands lifted by itself, and with Auto-play on the page plays it and says so", () => {
    vi.useFakeTimers();
    const onAction = vi.fn();
    const me = sampleMe("en");
    const mine = { ...me, preferences: { ...me.preferences, autoPlay: true } };
    const state = sampleHand12Only();
    const page = render(table({ me: mine, game: message(state), onAction }));
    // I must follow spades, and I hold one spade.
    expect(card("4 Spades").classList.contains("is-picked")).toBe(true);
    expect(cloth().getByText("You must follow Spades")).toBeTruthy();
    act(() => vi.advanceTimersByTime(2000));
    const action = { type: "playCard", card: "4S" } as const;
    expect(onAction).toHaveBeenCalledExactlyOnceWith(action);
    const step = shelem.apply(state, 0, action);
    page.rerender(
      table({ me: mine, game: message(step.state, step.events, 1), onAction }),
    );
    expect(cloth().getByText("Auto-play: your only card")).toBeTruthy();
  });
});

describe("all three before the dealer pass", () => {
  // Roya and Kaveh passed, Farhad calls, and I am the dealer.
  const last = sampleShelemLastCall();
  const step = shelem.apply(last, 3, { type: "pass" });
  const rows = () =>
    cloth()
      .getAllByRole("row")
      .map((row) => row.textContent);
  const myCards = () =>
    [...document.querySelectorAll(".hand .playing-card")].map((one) =>
      one.getAttribute("aria-label"),
    );
  const stage = () => document.querySelector(".table-stage");
  const pass = () => screen.queryByRole("button", { name: "Pass" });
  const mine = () => document.querySelector(".my-seat")!.textContent;

  test("the person who calls before the dealer may pass too: the page says what that pass does", () => {
    // The table as Farhad sees it.
    const game = sampleMessageOf(
      shelem,
      { id: "g", state: last, seq: 0, events: [], now: 0 },
      null,
      3,
    );
    render(table({ game }));
    expect(rows()).toEqual(["RoyaPass", "KavehPass", "You", "Ali"]);
    expect(pass()!.getAttribute("aria-disabled")).toBeNull();
    expect(mine()).toContain(
      "Your callIf you pass too, the cards are dealt again",
    );
  });

  test("the dealer waits, and reads no hint about a pass", () => {
    render(table({ game: message(last) }));
    expect(rows()).toEqual(["RoyaPass", "KavehPass", "Farhad", "You"]);
    expect(pass()).toBeNull();
    expect(mine()).toContain("Farhad is calling");
    expect(mine()).not.toContain("dealt again");
  });

  test("the pad shows the three passes and nothing for the dealer, the cloth says the cards are dealt again, and the bidding starts anew", () => {
    vi.useFakeTimers();
    const { rerender } = render(table({ game: message(last) }));
    const dealt = myCards();
    expect(dealt).toHaveLength(12);

    // Farhad passes as the third of three. The pad shows the three
    // passes, on the cards of this deal. My row, the dealer's, has no
    // call: I was not asked. Nobody can call.
    rerender(table({ game: message(step.state, step.events, 1) }));
    expect(rows()).toEqual(["RoyaPass", "KavehPass", "FarhadPass", "You"]);
    expect(myCards()).toEqual(dealt);
    expect(pass()).toBeNull();
    expect(stage()).toBeNull();
    expect(mine()).toContain("All three passedThe cards are dealt again");

    // Then the cloth says what happens, in the place of the pad. The
    // cards are gathered, and I am still the dealer.
    act(() => vi.advanceTimersByTime(SHELEM_ALL_PASSED.callsMs));
    expect(stage()!.textContent).toBe(
      "All three passedThe same dealer deals the cards again.",
    );
    expect(document.querySelector(".calls")).toBeNull();
    expect(myCards()).toHaveLength(0);
    expect(mine()).toContain("You · Dealer");
    expect(pass()).toBeNull();

    // Then the new cards go out in packets: three rounds to the four
    // seats, and one packet to the middle. Nobody can call meanwhile.
    act(() => vi.advanceTimersByTime(SHELEM_ALL_PASSED.noteMs));
    expect(stage()).toBeNull();
    expect(document.querySelectorAll(".deal .deal__packet")).toHaveLength(13);
    expect(myCards()).toHaveLength(12);
    expect(myCards()).not.toEqual(dealt);
    expect(document.querySelectorAll(".hand .is-dealt")).toHaveLength(12);
    expect(pass()).toBeNull();

    // Then the bidding of the same hand starts anew: an empty pad, and
    // the seat after the dealer calls first.
    act(() => vi.advanceTimersByTime(dealMs(3)));
    expect(document.querySelector(".deal")).toBeNull();
    expect(rows()).toEqual(["Roya", "Kaveh", "Farhad", "You"]);
    expect(mine()).toContain("Roya is calling");
    expect(mine()).toContain("You · Dealer");
    // No hand was played: the score sheet has no new row.
    expect(document.querySelectorAll(".score-box tbody tr")).toHaveLength(5);
  });

  test("in Persian", () => {
    vi.useFakeTimers();
    const { rerender } = render(table({ game: message(last) }, "phone", "fa"));
    rerender(
      table({ game: message(step.state, step.events, 1) }, "phone", "fa"),
    );
    expect(mine()).toContain("هر سه نفر پاس دادندبرگ‌ها دوباره پخش می‌شوند");
    act(() => vi.advanceTimersByTime(SHELEM_ALL_PASSED.callsMs));
    expect(stage()!.textContent).toBe(
      "هر سه نفر پاس دادندهمان پخش‌کننده دوباره برگ‌ها را پخش می‌کند.",
    );
  });

  test("in Persian, the hint for the person who calls before the dealer", () => {
    const game = sampleMessageOf(
      shelem,
      { id: "g", state: last, seq: 0, events: [], now: 0 },
      null,
      3,
    );
    render(table({ game }, "phone", "fa"));
    expect(mine()).toContain("با پاس شما برگ‌ها دوباره پخش می‌شوند");
  });

  test("the time of the person before the dealer ran out: the slip says the game passed for them", () => {
    const game = {
      ...message(step.state, step.events, 1),
      timedOut: [3],
    };
    render(table({ game }));
    expect(document.querySelector(".slip")!.textContent).toBe(
      "Farhad ran out of timeThe game passed for Farhad.",
    );
  });

  test("after three redeals the game bids 90 for them, and the dealer is asked", () => {
    // The hand was dealt again three times, and two have passed.
    const stuck = { ...last, redeals: 3 };
    const action = shelem.defaultAction(stuck, 3);
    expect(action).toEqual({ type: "bid", bid: 90 });
    const bid = shelem.apply(stuck, 3, action);
    const game = { ...message(bid.state, bid.events, 1), timedOut: [3] };
    render(table({ game }));
    expect(document.querySelector(".slip")!.textContent).toBe(
      "Farhad ran out of timeThe game bid 90 for Farhad.",
    );
    // Now I am asked, as after any bid: I may pass or bid higher.
    expect(rows()).toEqual(["RoyaPass", "KavehPass", "Farhad90", "You"]);
    expect(pass()!.getAttribute("aria-disabled")).toBeNull();
    expect(screen.getByRole("button", { name: "Bid 95" })).toBeTruthy();
    expect(stage()).toBeNull();
  });
});

describe("before the game", () => {
  test("the table says the terms of a Shelem match", () => {
    const base = sampleShelemTable("en");
    const waiting = { ...base, status: "waiting" as const };
    render(table({ table: waiting, game: null }));
    expect(
      cloth().getByText("Match to 1165 points · Stake €30 a player"),
    ).toBeTruthy();
    expect(screen.getAllByText("No hand has been played yet.")).toHaveLength(2);
    // The full shuffle is not named.
    expect(screen.queryByText(/shuffl/i)).toBeNull();
  });

  test("a table with less shuffle says so in its terms, before the game and on the score sheet", () => {
    const base = sampleShelemTable("en");
    const barely = {
      ...base,
      options: { ...base.options, shuffle: "barely" },
    };
    const page = render(
      table({ table: { ...barely, status: "waiting" }, game: null }),
    );
    expect(cloth().getByText("Barely shuffled")).toBeTruthy();
    expect(
      screen.getAllByText("Match to 1165 points · Stake €30 · Barely shuffled"),
    ).toHaveLength(2);
    // In a game the sheet still says it.
    page.rerender(table({ table: barely }));
    expect(
      screen.getAllByText("Match to 1165 points · Stake €30 · Barely shuffled"),
    ).toHaveLength(2);
  });

  test("a table with rules of its own names them in its terms, before the game and on the score sheet", () => {
    const base = sampleShelemTable("en");
    const own = {
      ...base,
      options: { strictMode: true, triplePenalty: false, shuffle: "light" },
    };
    const sheet =
      "Match to 1165 points · Stake €30 · Made bid: only the bid · Failed bid: double at most · Light shuffle";
    const page = render(
      table({ table: { ...own, status: "waiting" }, game: null }),
    );
    expect(
      cloth().getByText(
        "Made bid: only the bid · Failed bid: double at most · Light shuffle",
      ),
    ).toBeTruthy();
    expect(screen.getAllByText(sheet)).toHaveLength(2);
    // In a game the sheet still says it.
    page.rerender(table({ table: own }));
    expect(screen.getAllByText(sheet)).toHaveLength(2);
    // The rules of the game as it is are not named.
    page.rerender(table({ table: base }));
    expect(screen.queryByText(/Made bid|Failed bid/)).toBeNull();
  });
});

describe("the end of the match", () => {
  const end = playOn(
    { ...sampleShelemPlay(), score: [2000, -150] },
    has("matchEnded"),
  );
  const game = message(end.state, end.events, 99);
  const debts = [
    {
      from: { id: "roya", name: "Roya" },
      to: { id: "ali", name: "Ali" },
      amount: 3000,
    },
  ];

  test("says who won and the score, and the buttons lead on", async () => {
    const onPlayAgain = vi.fn();
    render(
      table({
        game,
        end: { reason: "finished", debts, leftBy: null },
        onPlayAgain,
      }),
    );
    expect(
      layer().getByRole("heading", { name: "Your team won the match" }),
    ).toBeTruthy();
    expect(layer().getByText("Match over · 6 hands")).toBeTruthy();
    expect(layer().getByText("Roya owes you")).toBeTruthy();
    await userEvent.click(
      layer().getByRole("button", { name: "Play another match" }),
    );
    expect(onPlayAgain).toHaveBeenCalledTimes(1);
  });

  test("the last trick is held before the end shows", () => {
    vi.useFakeTimers();
    const { rerender } = render(table({ game: message(end.before, [], 98) }));
    rerender(table({ game }));
    expect(document.querySelector(".result")).toBeNull();
    act(() => vi.advanceTimersByTime(TRICK_HOLD_MS));
    expect(document.querySelector(".result")).toBeTruthy();
  });
});

describe("a match that ended because a player left", () => {
  test("says who left and the score, over the last picture of the game", () => {
    const base = sampleShelemTable("en");
    const without = {
      ...base,
      seats: base.seats.map((seat, at) =>
        at === 3 ? ({ kind: "empty" } as const) : seat,
      ),
    };
    render(
      table({
        table: without,
        end: { reason: "player_left", leftBy: "Farhad", debts: null },
      }),
    );
    expect(
      layer().getByRole("heading", { name: "Farhad left the table" }),
    ).toBeTruthy();
    expect(layer().getByText(/The score was/).textContent).toContain(
      "480 – 130",
    );
    // The score sheet keeps the name of the player who left.
    expect(
      screen.getAllByRole("cell", { name: "Farhad" }).length,
    ).toBeGreaterThan(0);
    expect(document.querySelector(".hand .is-ok")).toBeNull();
  });
});

describe("who plays, from the message of the server", () => {
  const base = sampleShelemTable("en");
  const people = base.seats.map((seat) =>
    seat.kind === "person" ? seat.user : null,
  );
  /** The players of the game: the four people who started it. */
  const players = (left: number | null) =>
    people.map((user, seat) => ({ user, left: seat === left }));

  test("a bot plays for a player who left: the seat says so, and the bidding and the sheet keep the name", () => {
    const withBot = {
      ...base,
      seats: base.seats.map((seat, at) =>
        at === 3
          ? ({ kind: "bot", standsInFor: people[3]!, chips: null } as const)
          : seat,
      ),
    };
    const game = { ...message(sampleShelemBidding()), players: players(3) };
    render(table({ table: withBot, game }));
    // The seat on the cloth is the bot that plays now, for Farhad.
    expect(document.querySelector(".seat--w .seat__who")!.textContent).toBe(
      "Botfor Farhad",
    );
    // The bidding names the player whose calls these are.
    expect(
      cloth()
        .getAllByRole("rowheader")
        .map((head) => head.textContent),
    ).toEqual(["Roya", "Kaveh", "Farhad", "You"]);
    // Hand 2 was declared by Farhad.
    const second = document.querySelectorAll(".score-box tbody tr")[3]!;
    expect(second.textContent).toContain("Farhad");
  });

  test("a player who left with no bot keeps the cards of the seat by name", () => {
    const without = {
      ...base,
      seats: base.seats.map((seat, at) =>
        at === 3 ? ({ kind: "empty" } as const) : seat,
      ),
    };
    const game = { ...message(sampleShelemBidding()), players: players(3) };
    render(table({ table: without, game }));
    expect(document.querySelector(".seat--w .seat__who")!.textContent).toBe(
      "Farhad",
    );
    expect(document.querySelector(".seat--w .left-stamp")!.textContent).toBe(
      "Left",
    );
    expect(cloth().getByRole("rowheader", { name: "Farhad" })).toBeTruthy();
  });

  test("two bots at the table are numbered, also in the bidding and on the sheet", () => {
    const bot = { kind: "bot", standsInFor: null, chips: null } as const;
    const withBots = {
      ...base,
      seats: base.seats.map((seat, at) => (at % 2 === 1 ? bot : seat)),
    };
    const game = {
      ...message(sampleShelemBidding()),
      players: people.map((user, seat) => ({
        user: seat % 2 === 1 ? null : user,
        left: false,
      })),
    };
    const view = render(table({ table: withBots, game }));
    expect(document.querySelector(".seat--e .seat__who")!.textContent).toBe(
      "Bot 1",
    );
    expect(document.querySelector(".seat--w .seat__who")!.textContent).toBe(
      "Bot 2",
    );
    expect(
      cloth()
        .getAllByRole("rowheader")
        .map((head) => head.textContent),
    ).toEqual(["Bot 1", "Kaveh", "Bot 2", "You"]);
    // Hand 2 of the score sheet was declared by the second bot.
    const second = document.querySelectorAll(".score-box tbody tr")[3]!;
    expect(second.textContent).toContain("Bot 2");
    view.unmount();

    // On the phone the sheet in the panel names both teams.
    render(table({ table: withBots, game }, "phone"));
    const sheet = document.querySelector<HTMLElement>(".table-panel__score")!;
    expect(within(sheet).getByText("Bot 1 & Bot 2")).toBeTruthy();
  });

  test("with no word about the players the table says who sits where", () => {
    const game = { ...message(sampleShelemBidding()), players: [] };
    render(table({ game }));
    expect(
      cloth()
        .getAllByRole("rowheader")
        .map((head) => head.textContent),
    ).toEqual(["Roya", "Kaveh", "Farhad", "You"]);
  });
});

describe("a player whose time ran out", () => {
  /** A step the server did for `seat`, because the time of its person ran out. */
  let steps = 0;
  const lateStep = (seat: number, events: ShelemEvent[]) => ({
    ...message(sampleShelemBidding(), events, ++steps),
    timedOut: [seat],
  });
  const slip = () => document.querySelector(".slip");

  test("a slip says who, and that the game passed for them", () => {
    vi.useFakeTimers();
    const { rerender } = render(
      table({ game: message(sampleShelemBidding()) }),
    );
    expect(slip()).toBeNull();

    rerender(table({ game: lateStep(3, [{ type: "passed", seat: 3 }]) }));
    expect(slip()!.textContent).toBe(
      "Farhad ran out of timeThe game passed for Farhad.",
    );
    // A step of another player a moment later does not take it away.
    rerender(table({ game: message(sampleShelemBidding(), [], 99) }));
    expect(slip()).not.toBeNull();
    act(() => vi.advanceTimersByTime(TIMEOUT_SLIP_MS));
    expect(slip()).toBeNull();
  });

  test("my own time: the slip speaks to me, for each thing the game can do", () => {
    const { rerender } = render(
      table({ game: lateStep(0, [{ type: "passed", seat: 0 }]) }),
    );
    expect(slip()!.textContent).toBe(
      "You ran out of timeThe game passed for you.",
    );
    // A hand that was dealt again three times: the game does not pass
    // for the seat before the dealer once more, it makes the lowest bid.
    rerender(table({ game: lateStep(0, [{ type: "bid", seat: 0, bid: 90 }]) }));
    expect(slip()!.textContent).toBe(
      "You ran out of timeThe game bid 90 for you.",
    );
    rerender(
      table({ game: lateStep(0, [{ type: "discarded", seat: 0, count: 4 }]) }),
    );
    expect(slip()!.textContent).toBe(
      "You ran out of timeThe game put 4 cards down for you.",
    );
    rerender(
      table({
        game: lateStep(0, [
          { type: "cardPlayed", seat: 0, card: "7C" },
          { type: "trumpChosen", seat: 0, suit: "C" },
        ]),
      }),
    );
    expect(slip()!.textContent).toBe(
      "You ran out of timeThe game played 7 for you.",
    );
    expect(
      within(slip() as HTMLElement).getByRole("img", { name: "7 Clubs" }),
    ).toBeTruthy();
  });

  test("another player: the sentences name them", () => {
    const { rerender } = render(
      table({ game: lateStep(3, [{ type: "bid", seat: 3, bid: 105 }]) }),
    );
    expect(slip()!.textContent).toBe(
      "Farhad ran out of timeThe game bid 105 for Farhad.",
    );
    rerender(
      table({ game: lateStep(3, [{ type: "discarded", seat: 3, count: 4 }]) }),
    );
    expect(slip()!.textContent).toBe(
      "Farhad ran out of timeThe game put 4 cards down for Farhad.",
    );
  });

  test("a step the server played for a player who left is no time-out", () => {
    const game = {
      ...lateStep(3, [{ type: "passed", seat: 3 }]),
      timedOut: [],
    };
    render(table({ game }));
    expect(slip()).toBeNull();
  });

  test("in Persian the slip reads naturally", () => {
    const game = lateStep(0, [{ type: "discarded", seat: 0, count: 4 }]);
    render(table({ game }, "phone", "fa"));
    expect(slip()!.textContent).toBe(
      "وقت شما تمام شدبازی به جای شما ۴ برگ کنار گذاشت.",
    );
  });
});

describe("a person who watches", () => {
  const base = sampleShelemTable("en");
  const watched = {
    ...base,
    you: { ...base.you, seat: null, canSit: true, canInvite: false },
  };
  const game = () => ({
    ...sampleMessageOf(
      shelem,
      { id: "g", state: sampleShelemPlay(), seq: 0, events: [], now: 0 },
      null,
      "spectator",
    ),
  });

  test("reads the name of a player whose time ran out, also of the first seat", () => {
    const late = {
      ...game(),
      seq: 1,
      events: [{ type: "passed", seat: 0 }] satisfies ShelemEvent[],
      timedOut: [0],
    };
    render(table({ table: watched, game: late }));
    expect(document.querySelector(".slip")!.textContent).toBe(
      "Ali ran out of timeThe game passed for Ali.",
    );
  });

  test("has no cards, reads the teams by their players, and can take a seat", async () => {
    const onSit = vi.fn();
    render(table({ table: watched, game: game(), onSit }));
    expect(document.querySelector(".hand")).toBeNull();
    expect(cloth().getByText("You are watching")).toBeTruthy();
    // The score line names the players of each team.
    expect(
      screen.getByRole("img", {
        name: "Ali & Kaveh: 60 points in this hand",
      }),
    ).toBeTruthy();
    // The score sheet says "Team 1" and "Team 2", and who is in each.
    const sheet = within(document.querySelector<HTMLElement>(".score-box")!);
    expect(
      sheet.getAllByRole("columnheader").map((head) => head.textContent),
    ).toEqual(["Hand", "Declarer", "Bid", "Team 1", "Team 2"]);
    expect(sheet.getByText("Roya & Farhad")).toBeTruthy();
    // Nobody is "You": the gold tag of the declarer is on Ali's seat.
    expect(cloth().queryByText("You")).toBeNull();

    await userEvent.click(cloth().getByRole("button", { name: "Sit down" }));
    expect(onSit).toHaveBeenCalledTimes(1);
  });
});

describe("a bot plays in my seat", () => {
  test("the table is drawn from the seat that was mine, and the brief offers it back", async () => {
    const base = sampleShelemTable("en");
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
    const game = sampleMessageOf(
      shelem,
      { id: "g", state: sampleShelemPlay(), seq: 0, events: [], now: 0 },
      null,
      "spectator",
    );
    const onSit = vi.fn();
    render(table({ table: held, game, onSit }));
    // My seat is at the bottom, with the bot in it.
    expect(document.querySelector(".my-seat")!.textContent).toContain(
      "Botfor you",
    );
    // The teams are still mine: my partner sits across, and the score
    // line and the sheet say "We" and "They" from that seat.
    expect(document.querySelector(".seat--n")!.textContent).toContain(
      "FarhadPartner",
    );
    expect(
      screen.getByRole("img", { name: "They: 60 points in this hand" }),
    ).toBeTruthy();
    expect(screen.queryByText("Team 1")).toBeNull();
    // In the place of a hand: what happened, and the way back.
    expect(document.querySelector(".hand")).toBeNull();
    expect(cloth().getByText("A bot plays in your seat")).toBeTruthy();
    await userEvent.click(
      screen.getByRole("button", { name: "Take my seat back" }),
    );
    expect(onSit).toHaveBeenCalledTimes(1);

    // In the bidding, the row of my seat says "You": the calls are mine,
    // or the bot made them for me.
    const bidding = sampleMessageOf(
      shelem,
      { id: "g", state: sampleShelemBidding(), seq: 0, events: [], now: 0 },
      null,
      "spectator",
    );
    cleanup();
    render(table({ table: held, game: bidding }));
    expect(
      cloth()
        .getAllByRole("rowheader")
        .map((head) => head.textContent),
    ).toEqual(["You", "Kaveh", "Farhad", "Ali"]);
  });
});

describe("in Persian on the phone", () => {
  test("the table reads right to left with Persian numbers", () => {
    render(table({}, "phone", "fa"));
    expect(cloth().getByText("خوانده: ۱۲۰")).toBeTruthy();
    expect(cloth().getByText("این دست: ۲۵ امتیاز")).toBeTruthy();
    expect(cloth().getByText("باید گشنیز بازی کنید")).toBeTruthy();
    expect(document.querySelector(".my-seat")!.getAttribute("dir")).toBe("rtl");
  });
});
