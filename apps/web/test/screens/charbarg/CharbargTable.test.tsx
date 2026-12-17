import {
  charbarg,
  type Card,
  type CharbargAction,
  type CharbargState,
} from "@charbarg/engine";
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
import {
  sampleFourState,
  sampleGame,
  sampleLevelState,
  sampleMessage,
  sampleNewGame,
  samplePerShodamState,
  sampleStep,
  sampleSurState,
  sampleThreeState,
  sampleTwoState,
  type SampleGame,
} from "../../../src/sample/charbarg/game.ts";
import {
  sampleCharbargDebts,
  sampleFourTable,
  sampleThreeTable,
  sampleTwoTable,
  sampleWaitingTable,
} from "../../../src/sample/charbarg/tables.ts";
import { sampleMe } from "../../../src/sample/people.ts";
import { SAMPLE_SITE } from "../../../src/sample/site.ts";
import { withBots } from "../../../src/sample/table.tsx";
import { CharbargTableScreen } from "../../../src/screens/table/charbarg/CharbargTableScreen.tsx";
import {
  CAPTURE_HOLD_MS,
  COUNT_MS,
  LAST_CARD_HOLD_MS,
  STOP_MS,
  type CharbargGameMessage,
} from "../../../src/screens/table/charbarg/charbargTable.ts";
import { CAPTURE_TAKE } from "../../../src/screens/table/motion.ts";
import { sounds } from "../../../src/sound/sounds.ts";
import { ToastProvider } from "../../../src/ui/Toast.tsx";

type Props = Parameters<typeof CharbargTableScreen>[0];

const messageOf = (
  state: CharbargState,
  viewer: number | "spectator" = 0,
): CharbargGameMessage => sampleMessage(sampleGame(state), 20, viewer);

function table(
  over: Partial<Props> = {},
  layout: LayoutMode = "desktop",
  lang: Lang = "en",
) {
  const props: Props = {
    me: sampleMe(lang),
    table: sampleFourTable(lang),
    game: messageOf(sampleFourState()),
    connected: true,
    keptUntil: null,
    chat: [],
    reaction: null,
    voice: { micOn: true, talking: [2], muted: [] },
    onAction: () => {},
    onSendChat: () => {},
    onReact: () => {},
    onToggleMic: () => {},
    onToggleMute: () => {},
    onSendInvite: () => {},
    onStart: () => {},
    onFillBots: () => {},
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
            <CharbargTableScreen {...props} />
          </MemoryRouter>
        </ToastProvider>
      </LayoutProvider>
    </I18nProvider>
  );
}

const play = (card: Card, ...capture: Card[]): CharbargAction => ({
  type: "play",
  card,
  capture,
});
const card = (name: string) => screen.getByRole("button", { name });
const cloth = () => within(document.querySelector<HTMLElement>(".cloth")!);
const onTable = () =>
  within(screen.getByRole("group", { name: "Cards on the table" }));
const taken = () =>
  [...document.querySelectorAll(".cb-table .is-take")].map((one) =>
    one.getAttribute("aria-label"),
  );
const line = () => document.querySelector(".my-seat__now")!.textContent;
/** The slim score line above the cloth. */
const scoreLine = () =>
  within(document.querySelector<HTMLElement>(".score-line")!);
/** A watcher of a table: nobody of the page sits at it. */
const watched = (base: TableInfo): TableInfo => ({
  ...base,
  you: { ...base.you, seat: null, canInvite: false },
});

afterEach(() => vi.useRealTimers());

describe("my turn", () => {
  test("a card is chosen first: it shows what it takes, and the action goes out on the main button", async () => {
    const onAction = vi.fn();
    render(table({ onAction }));
    expect(line()).toBe("Your turnTap a card");
    expect(screen.queryByRole("button", { name: /^Take/ })).toBeNull();

    await userEvent.click(card("4 Clubs"));
    expect(onAction).not.toHaveBeenCalled();
    expect(card("4 Clubs").getAttribute("aria-pressed")).toBe("true");
    expect(line()).toBe("Your turn4 can capture in 2 ways");
    // No way is chosen for me: nothing is marked on the table, and the
    // main button waits.
    expect(taken()).toEqual([]);
    const ways = within(
      screen.getByRole("group", { name: "Choose what to take" }),
    );
    expect(
      ways
        .getAllByRole("button")
        .map((way) => way.getAttribute("aria-pressed")),
    ).toEqual(["false", "false"]);
    const waits = screen.getByRole("button", { name: "Choose what to take" });
    expect(waits.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(waits);
    expect(onAction).not.toHaveBeenCalled();
    await userEvent.click(ways.getByRole("button", { name: "7 Spades" }));
    expect(taken()).toEqual(["7 Spades"]);
    expect(card("Take 1 card")).toBeTruthy();

    await userEvent.click(
      ways.getByRole("button", { name: "5 Diamonds, 2 Clubs" }),
    );
    expect(taken()).toEqual(["5 Diamonds", "2 Clubs"]);
    await userEvent.click(card("Take 2 cards"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith(play("4C", "5D", "2C"));
  });

  test("a card that takes nothing is put on the table", async () => {
    const onAction = vi.fn();
    render(table({ onAction }));
    await userEvent.click(card("Q Diamonds"));
    expect(line()).toBe("Your turnQ captures nothing");
    expect(taken()).toEqual([]);
    expect(
      cloth().getByText("This card captures nothing. It stays on the table."),
    ).toBeTruthy();
    await userEvent.click(card("Put it on the table"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith(play("QD"));
  });

  test("a jack takes all but the king, in one way", async () => {
    const onAction = vi.fn();
    render(table({ onAction }));
    await userEvent.click(card("J Hearts"));
    expect(line()).toBe("Your turnJ captures");
    expect(screen.queryByRole("group", { name: "Choose what to take" })).toBe(
      null,
    );
    expect(taken()).toEqual(["7 Spades", "5 Diamonds", "2 Clubs", "4 Hearts"]);
    await userEvent.click(card("Take 4 cards"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith(
      play("JH", "7S", "5D", "2C", "4H"),
    );
  });

  test("a second tap on the chosen card plays it, when it takes cards in one way", async () => {
    const onAction = vi.fn();
    render(table({ onAction }));
    await userEvent.click(card("J Hearts"));
    expect(onAction).not.toHaveBeenCalled();
    // The button is there as before. The second tap does the same.
    expect(card("Take 4 cards")).toBeTruthy();
    await userEvent.click(card("J Hearts"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith(
      play("JH", "7S", "5D", "2C", "4H"),
    );
    expect(screen.queryByRole("button", { name: /^Take/ })).toBeNull();
  });

  test("a second tap lays down a card that takes nothing, and two quick taps play at once", async () => {
    const onAction = vi.fn();
    render(table({ onAction }));
    await userEvent.dblClick(card("Q Diamonds"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith(play("QD"));
  });

  test("with more ways than one a second tap plays nothing and picks no way", async () => {
    const onAction = vi.fn();
    render(table({ onAction }));
    await userEvent.dblClick(card("4 Clubs"));
    await userEvent.click(card("4 Clubs"));
    expect(onAction).not.toHaveBeenCalled();
    // The card stays chosen, and I still choose what it takes.
    expect(card("4 Clubs").getAttribute("aria-pressed")).toBe("true");
    expect(taken()).toEqual([]);
    expect(
      within(screen.getByRole("group", { name: "Choose what to take" }))
        .getAllByRole("button")
        .map((way) => way.getAttribute("aria-pressed")),
    ).toEqual(["false", "false"]);
    expect(
      screen
        .getByRole("button", { name: "Choose what to take" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
    // With a way chosen the button plays it, as before. A tap on the
    // card still plays nothing.
    await userEvent.click(screen.getByRole("button", { name: "7 Spades" }));
    await userEvent.click(card("4 Clubs"));
    expect(onAction).not.toHaveBeenCalled();
    await userEvent.click(card("Take 1 card"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith(play("4C", "7S"));
  });

  test("a tap beside the cards, or Escape, puts the chosen card back, and another card takes its place", async () => {
    const onAction = vi.fn();
    render(table({ onAction }));
    await userEvent.click(card("4 Clubs"));
    await userEvent.click(document.querySelector(".my-seat__now")!);
    expect(card("4 Clubs").getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("button", { name: /^Take/ })).toBeNull();
    expect(line()).toBe("Your turnTap a card");

    await userEvent.click(card("Q Diamonds"));
    await userEvent.keyboard("{Escape}");
    expect(card("Q Diamonds").getAttribute("aria-pressed")).toBe("false");
    // A card that was put back is chosen again by the next tap, not
    // played.
    await userEvent.click(card("Q Diamonds"));
    expect(onAction).not.toHaveBeenCalled();

    await userEvent.click(card("9 Spades"));
    expect(card("9 Spades").getAttribute("aria-pressed")).toBe("true");
    expect(card("Q Diamonds").getAttribute("aria-pressed")).toBe("false");
    // The nine takes the two.
    expect(taken()).toEqual(["2 Clubs"]);
    // A tap on the controls puts nothing back.
    await userEvent.click(document.querySelector(".cb-ctl")!);
    expect(card("9 Spades").getAttribute("aria-pressed")).toBe("true");
    expect(onAction).not.toHaveBeenCalled();
  });

  test("a card I chose is not chosen any more when the game played another card for me", async () => {
    const onAction = vi.fn();
    const { rerender } = render(table({ onAction }));
    await userEvent.click(card("Q Diamonds"));
    // My time ran out, the game played the nine, and it is my turn again.
    const later = sampleFourState();
    later.hands[0] = later.hands[0]!.filter((one) => one !== "9S");
    rerender(table({ onAction, game: { ...messageOf(later), seq: 9 } }));
    expect(line()).toBe("Your turnTap a card");
    expect(card("Q Diamonds").getAttribute("aria-pressed")).toBe("false");
    // So one tap on it now is a first tap: it plays nothing.
    await userEvent.click(card("Q Diamonds"));
    expect(onAction).not.toHaveBeenCalled();
  });

  test("the countdown shows only in the last seconds of my turn", () => {
    vi.useFakeTimers();
    render(
      table({ game: { ...messageOf(sampleFourState()), now: Date.now() } }),
    );
    expect(document.querySelector(".my-seat.is-count")).toBeNull();
    act(() => vi.advanceTimersByTime(13_000));
    expect(document.querySelector(".my-seat__seconds")!.textContent).toBe("7");
  });

  test("with no connection no card can be chosen", () => {
    render(table({ connected: false }));
    expect(card("4 Clubs").getAttribute("aria-disabled")).toBe("true");
  });
});

describe("the last card of my hand, with nothing to choose", () => {
  /** The sample hand when I hold one card only. */
  const withOne = (one: Card, state = sampleFourState()): CharbargState => ({
    ...state,
    hands: state.hands.map((hand, seat) => (seat === 0 ? [one] : hand)),
  });
  const chosen = () =>
    [...document.querySelectorAll(".hand .is-picked")].map((one) =>
      one.getAttribute("aria-label"),
    );
  const autoOn = (lang: Lang = "en") => {
    const me = sampleMe(lang);
    return { ...me, preferences: { ...me.preferences, autoPlay: true } };
  };
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  test("a card that takes nothing is chosen by itself, and one tap lays it down", async () => {
    const onAction = vi.fn();
    render(table({ game: messageOf(withOne("QD")), onAction }));
    expect(chosen()).toEqual(["Q Diamonds"]);
    // The button is there, as after my first tap. The line beside my
    // name is the line of the start of my turn: I did not tap yet.
    expect(card("Put it on the table")).toBeTruthy();
    expect(line()).toBe("Your turnTap a card");
    await userEvent.click(card("Q Diamonds"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith(play("QD"));
    // The play is on its way: the card is not chosen again.
    expect(chosen()).toEqual([]);
  });

  test("a card that takes cards in one way is chosen by itself, with what it takes", async () => {
    const onAction = vi.fn();
    render(table({ game: messageOf(withOne("JH")), onAction }));
    expect(chosen()).toEqual(["J Hearts"]);
    expect(taken()).toEqual(["7 Spades", "5 Diamonds", "2 Clubs", "4 Hearts"]);
    await userEvent.click(card("J Hearts"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith(
      play("JH", "7S", "5D", "2C", "4H"),
    );
  });

  test("a card that takes cards in two ways is not chosen: I choose the way", () => {
    render(table({ game: messageOf(withOne("4C")) }));
    expect(chosen()).toEqual([]);
  });

  test("when I may say per shodam with it, it is not chosen", () => {
    const game = messageOf(withOne("QD", samplePerShodamState()));
    render(table({ game }));
    expect(line()).toBe("Your turnYou may say per shodam");
    expect(chosen()).toEqual([]);
  });

  test("with two cards in my hand nothing is chosen", () => {
    const state = sampleFourState();
    const two: CharbargState = {
      ...state,
      hands: state.hands.map((hand, seat) =>
        seat === 0 ? ["QD", "9S"] : hand,
      ),
    };
    render(table({ game: messageOf(two) }));
    expect(chosen()).toEqual([]);
  });

  test("a tap beside puts it back, and it is not chosen again in that turn by itself", async () => {
    const onAction = vi.fn();
    const game = messageOf(withOne("QD"));
    const page = render(table({ game, onAction }));
    // A tap outside the cloth is about something else: the card stays.
    await userEvent.click(scoreLine().getByText("We"));
    expect(chosen()).toEqual(["Q Diamonds"]);
    await userEvent.click(cloth().getByText("Partner"));
    expect(chosen()).toEqual([]);
    page.rerender(table({ game, onAction }));
    expect(chosen()).toEqual([]);
    // Now my tap chooses it, and the line says what it does.
    await userEvent.click(card("Q Diamonds"));
    expect(line()).toBe("Your turnQ captures nothing");
    expect(onAction).not.toHaveBeenCalled();
  });

  test("with Auto-play on the page plays it after a short wait, once, and says so", () => {
    vi.useFakeTimers();
    const onAction = vi.fn();
    const game = sampleGame(withOne("JH"));
    const page = render(
      table({ me: autoOn(), game: sampleMessage(game, 20), onAction }),
    );
    wait(800);
    expect(onAction).not.toHaveBeenCalled();
    wait(800);
    expect(onAction).toHaveBeenCalledExactlyOnceWith(
      play("JH", "7S", "5D", "2C", "4H"),
    );
    // The server took the play: the line beside my name says who played it.
    const after = sampleStep(game, 0, play("JH", "7S", "5D", "2C", "4H"));
    page.rerender(
      table({ me: autoOn(), game: sampleMessage(after, 20), onAction }),
    );
    wait(CAPTURE_HOLD_MS + 100);
    expect(line()).toContain("Auto-play: your only card");
    wait(6000);
    expect(line()).not.toContain("Auto-play: your only card");
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  test("with Auto-play on a card with something to choose is never played", () => {
    vi.useFakeTimers();
    const onAction = vi.fn();
    const page = render(
      table({ me: autoOn(), game: messageOf(withOne("4C")), onAction }),
    );
    wait(5000);
    page.rerender(
      table({
        me: autoOn(),
        game: messageOf(withOne("QD", samplePerShodamState())),
        onAction,
      }),
    );
    wait(5000);
    expect(onAction).not.toHaveBeenCalled();
  });
});

describe("the table of each size", () => {
  test("two teams: my partner is across, and the dealer is named", () => {
    render(table());
    const top = within(document.querySelector<HTMLElement>(".seat--n")!);
    expect(top.getByText("Leila")).toBeTruthy();
    expect(top.getByText("Partner")).toBeTruthy();
    const left = within(document.querySelector<HTMLElement>(".seat--w")!);
    expect(left.getByText("Babak")).toBeTruthy();
    expect(left.getByText("Dealer")).toBeTruthy();
    expect(
      within(document.querySelector<HTMLElement>(".seat--e")!).getByText(
        "Kaveh",
      ),
    ).toBeTruthy();
    // Every other seat holds four cards, as card backs.
    expect(document.querySelectorAll(".seat .card-backs i")).toHaveLength(12);
    expect(
      screen.getByRole("img", { name: "16 cards left in the deck" }),
    ).toBeTruthy();
    expect(onTable().getAllByRole("img")).toHaveLength(5);
  });

  test("two players: the other sits across, nobody is a partner, and the sides stay empty", () => {
    render(
      table({
        table: sampleTwoTable("en"),
        game: messageOf(sampleTwoState()),
      }),
    );
    expect(document.querySelectorAll(".seat")).toHaveLength(1);
    const top = within(document.querySelector<HTMLElement>(".seat--n")!);
    expect(top.getByText("Golnar")).toBeTruthy();
    expect(top.getByText("Dealer")).toBeTruthy();
    expect(cloth().queryByText("Partner")).toBeNull();
    expect(
      scoreLine().getByRole("img", { name: "Points: You 12, Golnar 8" }),
    ).toBeTruthy();
    expect(document.querySelector(".cb-table--wide")).not.toBeNull();
  });

  test("three players: the others sit right and left, each alone", () => {
    render(
      table({
        table: sampleThreeTable("en"),
        game: messageOf(sampleThreeState()),
      }),
    );
    expect(document.querySelector(".seat--n")).toBeNull();
    expect(
      within(document.querySelector<HTMLElement>(".seat--e")!).getByText(
        "Mina",
      ),
    ).toBeTruthy();
    const left = within(document.querySelector<HTMLElement>(".seat--w")!);
    expect(left.getByText("Omid")).toBeTruthy();
    expect(left.getByText("Dealer")).toBeTruthy();
    expect(cloth().queryByText("Partner")).toBeNull();
    expect(
      [...document.querySelectorAll(".cb-line__side")].map(
        (side) => side.textContent,
      ),
    ).toEqual(["You0", "Mina0", "Omid0"]);
  });

  test("I am the dealer: my own row says so", () => {
    const state = sampleTwoState();
    state.dealer = 0;
    render(table({ table: sampleTwoTable("en"), game: messageOf(state) }));
    expect(
      within(document.querySelector<HTMLElement>(".my-seat")!).getByText(
        "You · Dealer",
      ),
    ).toBeTruthy();
  });

  test("the last round has no deck", () => {
    const state = sampleFourState();
    state.captured[1]!.push(...state.stock.splice(0));
    render(table({ game: messageOf(state) }));
    expect(
      screen.getByRole("img", { name: "Last round: the deck is empty" }),
    ).toBeTruthy();
  });
});

describe("another player's turn", () => {
  test("no card of my hand can be chosen, and the line says whose turn it is", () => {
    const state = sampleFourState();
    state.turn = 1;
    render(table({ game: messageOf(state) }));
    expect(card("4 Clubs").getAttribute("aria-disabled")).toBe("true");
    expect(document.querySelector(".hand .is-ok, .hand .is-no")).toBeNull();
    expect(line()).toBe("Kaveh’s turn");
    expect(
      document.querySelector(".seat--e .seat-mark.is-turn"),
    ).not.toBeNull();
  });

  test("a person who watches sees the table from seat 0 and holds no cards", () => {
    render(
      table({
        table: watched(sampleFourTable("en")),
        game: messageOf(sampleFourState(), "spectator"),
      }),
    );
    expect(document.querySelectorAll(".hand button")).toHaveLength(0);
    expect(line()).toBe("Ali’s turn");
    expect(
      scoreLine().getByRole("img", {
        name: "Points: Ali & Leila 23, Kaveh & Babak 22",
      }),
    ).toBeTruthy();
    expect(cloth().queryByText("Partner")).toBeNull();
    expect(cloth().queryByText("You")).toBeNull();
    // In the place of a hand the page says that the person watches.
    expect(cloth().getByText("You are watching")).toBeTruthy();
    // The sheet has little room: the teams are numbered, with the names.
    const sheet = within(document.querySelector<HTMLElement>(".score-box")!);
    expect(
      sheet.getAllByRole("columnheader").map((head) => head.textContent),
    ).toEqual(["Hand", "Team 1", "Team 2", "Match"]);
    expect(sheet.getByText("Ali & Leila")).toBeTruthy();
    expect(screen.queryByPlaceholderText("Write a message")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Leave the table" }),
    ).toBeNull();
  });
});

describe("a bot plays in my seat", () => {
  const me = sampleMe("en");
  /** The match points on the score line, as a screen reader says them. */
  const points = () =>
    document
      .querySelector(".score-line .match-points")!
      .getAttribute("aria-label");
  /** I was away too long: a bot holds seat `at`, and I watch. */
  const held = (base: TableInfo, at: number): TableInfo => ({
    ...base,
    botsAllowed: true,
    seats: base.seats.map((seat, index) =>
      index === at
        ? {
            kind: "bot",
            standsInFor: { id: me.id, name: me.name },
            chips: null,
          }
        : index === 0
          ? { ...base.seats[at]! }
          : seat,
    ),
    you: { ...base.you, seat: null, canSit: true, canInvite: false },
  });

  test("two teams: the table is drawn from the seat that was mine, and my team is still We", async () => {
    const onSit = vi.fn();
    // My seat was seat 1. Kaveh, who sat there in the sample, has seat 0.
    render(
      table({
        table: held(sampleFourTable("en"), 1),
        game: messageOf(sampleFourState(), "spectator"),
        onSit,
      }),
    );
    // The bot is at the bottom, "for you", and holds no cards I can see.
    const mine = document.querySelector(".my-seat")!;
    expect(mine.textContent).toContain("Bot");
    expect(mine.textContent).toContain("for you");
    expect(document.querySelector(".hand")).toBeNull();
    // Seat 3 is across and is my partner. Seat 2 is on my right.
    expect(document.querySelector(".seat--n")!.textContent).toContain("Babak");
    expect(document.querySelector(".seat--n")!.textContent).toContain(
      "Partner",
    );
    expect(document.querySelector(".seat--e")!.textContent).toContain("Leila");
    expect(document.querySelector(".seat--w")!.textContent).toContain("Kaveh");
    // The team of seats 1 and 3 has 22 points: it comes first, as "We".
    expect(points()).toBe("Points: We 22, They 23");
    expect(screen.queryByText("Team 1")).toBeNull();
    // The brief offers the seat back.
    expect(cloth().getByText("A bot plays in your seat")).toBeTruthy();
    expect(cloth().queryByText("You are watching")).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Take my seat back" }),
    );
    expect(onSit).toHaveBeenCalledTimes(1);
  });

  test("two players: my side is still You", () => {
    render(
      table({
        table: held(sampleTwoTable("en"), 1),
        game: messageOf(sampleTwoState(), "spectator"),
      }),
    );
    expect(document.querySelector(".my-seat")!.textContent).toContain(
      "for you",
    );
    expect(cloth().queryByText("Partner")).toBeNull();
    expect(points()).toMatch(/^Points: You \d+, \S+ \d+$/);
  });

  test("a person who only watches still sees the table from seat 0, with the names of the players", () => {
    render(
      table({
        table: watched(sampleFourTable("en")),
        game: messageOf(sampleFourState(), "spectator"),
      }),
    );
    expect(document.querySelector(".my-seat")!.textContent).not.toContain(
      "for you",
    );
    expect(cloth().queryByText("Partner")).toBeNull();
    expect(points()).toBe("Points: Ali & Leila 23, Kaveh & Babak 22");
  });
});

/** The pages a step of the game gives: the message before and after. */
function stepOf(game: SampleGame, seat: number, action: CharbargAction) {
  const next = sampleStep(game, seat, action);
  return {
    next,
    before: sampleMessage(game, 20),
    after: sampleMessage(next, 20),
  };
}

describe("what happens on the table", () => {
  test("my capture is held on the table for a moment, then the cards are gone", () => {
    vi.useFakeTimers();
    const { before, after } = stepOf(
      sampleGame(sampleFourState()),
      0,
      play("4C", "5D", "2C"),
    );
    const { rerender } = render(table({ game: before }));
    rerender(table({ game: after }));
    // The four lies on the table beside the two cards it takes.
    expect(onTable().getAllByRole("img")).toHaveLength(6);
    expect(taken()).toEqual(["5 Diamonds", "2 Clubs", "4 Clubs"]);
    expect(line()).toBe("You took 2 cards");
    expect(screen.queryByRole("button", { name: "4 Clubs" })).toBeNull();
    // The side has not won the cards yet.
    expect(
      scoreLine().getByRole("img", { name: "We: 9 cards won, 0 surs" }),
    ).toBeTruthy();

    act(() => vi.advanceTimersByTime(CAPTURE_HOLD_MS));
    expect(onTable().getAllByRole("img")).toHaveLength(3);
    expect(taken()).toEqual([]);
    expect(line()).toBe("You took 2 cardsKaveh’s turn");
    expect(
      scoreLine().getByRole("img", { name: "We: 12 cards won, 0 surs" }),
    ).toBeTruthy();
  });

  test("a card that takes cards sounds like a play, and the cards it takes slide to their player after a look, with one sound", () => {
    const asked = vi.spyOn(sounds, "play").mockImplementation(() => () => {});
    const { before, after } = stepOf(
      sampleGame(sampleFourState()),
      0,
      play("4C", "5D", "2C"),
    );
    const { rerender } = render(table({ game: before }));
    expect(asked).not.toHaveBeenCalled();
    rerender(table({ game: after }));
    expect(asked.mock.calls).toEqual([["card"], ["take", CAPTURE_TAKE.atMs]]);
    // The sound of the slide comes when the cards slide: to me, inside
    // the time the capture is held.
    expect(document.querySelector(".cb-table")!.className).toBe(
      "cb-table cb-table--to-s",
    );
    expect(CAPTURE_TAKE.atMs + CAPTURE_TAKE.slideMs).toBeLessThanOrEqual(
      CAPTURE_HOLD_MS,
    );
    // The page draws the same picture again: nothing sounds again.
    rerender(table({ game: after }));
    rerender(table({ game: after, connected: false }));
    rerender(table({ game: after }));
    expect(asked).toHaveBeenCalledTimes(2);
    asked.mockRestore();
  });

  test("a card that stays is laid at once and slides in from its player", () => {
    const first = stepOf(sampleGame(sampleFourState()), 0, play("QD"));
    const { rerender } = render(table({ game: first.before }));
    rerender(table({ game: first.after }));
    expect(line()).toBe("Your card stays on the tableKaveh’s turn");
    expect(
      onTable().getByRole("img", { name: "Q Diamonds" }).className,
    ).toContain("is-new--s");

    // Kaveh, on my right, puts a card down too.
    const [stays] = sampleMessage(first.next, null, 1).view.legalActions.filter(
      (action) => action.capture.length === 0,
    );
    expect(stays).toBeDefined();
    const second = stepOf(first.next, 1, stays!);
    rerender(table({ game: second.after }));
    expect(line()).toBe("Kaveh’s card stays on the tableLeila’s turn");
    expect(document.querySelector(".cb-table .is-new--e")).not.toBeNull();
    expect(document.querySelectorAll(".seat--e .card-backs i")).toHaveLength(3);
  });

  test("a sur: first the capture, then the stamp on the empty table and a diamond on the score line", () => {
    vi.useFakeTimers();
    const { before, after } = stepOf(
      sampleGame(sampleSurState()),
      0,
      play("AC", "6D", "4S"),
    );
    const { rerender } = render(table({ game: before }));
    rerender(table({ game: after }));
    expect(screen.queryByText("Sur")).toBeNull();
    expect(line()).toBe("You took 2 cards");

    act(() => vi.advanceTimersByTime(CAPTURE_HOLD_MS));
    expect(document.querySelector(".cb-sur")!.textContent).toBe(
      "SurYou cleared the table. A sur is 5 points at the end of the hand.",
    );
    expect(line()).toBe("Sur!Kaveh’s turn");
    expect(
      scoreLine()
        .getByRole("img", { name: "We: 14 cards won, 1 surs" })
        .querySelectorAll(".cb-surs i"),
    ).toHaveLength(1);
  });

  test("another player's sur says who cleared the table", () => {
    vi.useFakeTimers();
    const { before, after } = stepOf(
      sampleGame(sampleSurState()),
      0,
      play("AC", "6D", "4S"),
    );
    const mine = (message: CharbargGameMessage, state: CharbargState) => ({
      ...message,
      view: sampleMessage(sampleGame(state), 20, 2).view,
    });
    // Leila, my partner, sees the same step from seat 2.
    const table2: TableInfo = {
      ...sampleFourTable("en"),
      you: { ...sampleFourTable("en").you, seat: 2 },
    };
    const { rerender } = render(
      table({ table: table2, game: mine(before, sampleSurState()) }),
    );
    rerender(
      table({
        table: table2,
        game: {
          ...after,
          view: {
            ...sampleMessage({ ...sampleGame(sampleSurState()), seq: 1 }, 20, 2)
              .view,
            table: [],
            surs: [1, 0],
          },
        },
      }),
    );
    act(() => vi.advanceTimersByTime(CAPTURE_HOLD_MS));
    expect(
      cloth().getByText(
        "Ali cleared the table. A sur is 5 points at the end of the hand.",
      ),
    ).toBeTruthy();
    expect(line()).toContain("Ali made a sur");
  });
});

/** The messages of a whole first hand, played with the first legal action. */
function firstHand(seatCount: number) {
  let game = sampleNewGame("g", seatCount, "a fixed seed");
  const messages = [sampleMessage(game, null)];
  while (game.state.handNumber === 1 && game.state.phase === "play") {
    const seat = game.state.turn!;
    const [action] = sampleMessage(game, null, seat).view.legalActions;
    game = sampleStep(game, seat, action!);
    messages.push(sampleMessage(game, null));
  }
  return messages;
}

describe("the end of a hand", () => {
  test("the count shows for five seconds, then the next hand is dealt", () => {
    vi.useFakeTimers();
    const messages = firstHand(2);
    const { rerender } = render(
      table({ table: sampleTwoTable("en"), game: messages.at(-2)! }),
    );
    rerender(table({ table: sampleTwoTable("en"), game: messages.at(-1)! }));
    // The last card lies on the table for a moment.
    expect(screen.queryByRole("heading", { name: "The count" })).toBeNull();
    act(() => vi.advanceTimersByTime(CAPTURE_HOLD_MS));

    const count = within(document.querySelector<HTMLElement>(".result")!);
    expect(count.getByText("Hand 1")).toBeTruthy();
    expect(count.getByRole("heading", { name: "The count" })).toBeTruthy();
    expect(count.getByText("Next hand in 5 seconds")).toBeTruthy();
    expect(
      count.getAllByRole("columnheader").map((head) => head.textContent),
    ).toEqual(["You", "Golnar"]);
    // The hand is on the score sheet, and the table under the layer is clear.
    expect(
      screen.getAllByRole("row", { name: /^1 \+/ }).length,
    ).toBeGreaterThan(0);
    expect(document.querySelectorAll(".hand button")).toHaveLength(0);
    act(() => vi.advanceTimersByTime(1000));
    act(() => vi.advanceTimersByTime(1000));
    expect(count.getByText("Next hand in 3 seconds")).toBeTruthy();

    act(() => vi.advanceTimersByTime(COUNT_MS - 2000));
    expect(document.querySelector(".result")).toBeNull();
    expect(document.querySelectorAll(".hand button")).toHaveLength(4);
    expect(
      screen.getByRole("img", { name: "40 cards left in the deck" }),
    ).toBeTruthy();
  });
});

describe("the end of the match", () => {
  /** A match that is over, with these points for side 0 and side 1. */
  const over = (state: CharbargState, score: number[], viewer = 0) => {
    state.phase = "finished";
    state.turn = null;
    state.score = score;
    return messageOf(state, viewer);
  };
  const end = (tableInfo: TableInfo, winners: number[]) => ({
    reason: "finished" as const,
    debts: sampleCharbargDebts(tableInfo, winners),
    leftBy: null,
  });
  const result = () => within(document.querySelector<HTMLElement>(".result")!);

  test("two teams: my team won, with the points and who owes whom", async () => {
    const onPlayAgain = vi.fn();
    const base = sampleFourTable("en");
    render(
      table({
        game: over(sampleFourState(), [64, 51]),
        end: end(base, [0, 2]),
        onPlayAgain,
      }),
    );
    expect(
      result().getByRole("heading", { name: "Your team won the match" }),
    ).toBeTruthy();
    expect(result().getByText("Match over · 2 hands")).toBeTruthy();
    expect(result().getByRole("img", { name: "We 64, They 51" })).toBeTruthy();
    expect(result().getByText("Kaveh owes you")).toBeTruthy();
    expect(result().getByText("Babak owes Leila")).toBeTruthy();
    await userEvent.click(
      result().getByRole("button", { name: "Play another match" }),
    );
    expect(onPlayAgain).toHaveBeenCalledOnce();
  });

  test("two teams: the other team won", () => {
    render(
      table({
        game: over(sampleFourState(), [40, 62]),
        end: end(sampleFourTable("en"), [1, 3]),
      }),
    );
    expect(
      result().getByRole("heading", { name: "They won the match" }),
    ).toBeTruthy();
    expect(result().getByText("You owe Kaveh")).toBeTruthy();
  });

  test("two players: I won, or the other player is named", () => {
    const base = sampleTwoTable("en");
    const { unmount } = render(
      table({ table: base, game: over(sampleTwoState(), [62, 30]) }),
    );
    expect(
      result().getByRole("heading", { name: "You won the match" }),
    ).toBeTruthy();
    expect(
      result().getByRole("img", { name: "You 62, Golnar 30" }),
    ).toBeTruthy();
    unmount();
    render(table({ table: base, game: over(sampleTwoState(), [30, 62]) }));
    expect(
      result().getByRole("heading", { name: "Golnar won the match" }),
    ).toBeTruthy();
  });

  test("three players: three numbers, in the order of the score line", () => {
    render(
      table({
        table: sampleThreeTable("en"),
        game: over(sampleThreeState(), [30, 70, 44]),
      }),
    );
    expect(
      result().getByRole("heading", { name: "Mina won the match" }),
    ).toBeTruthy();
    expect(
      result().getByRole("img", { name: "You 30, Mina 70, Omid 44" }),
    ).toBeTruthy();
  });

  test("a person who watches reads who won by name", () => {
    render(
      table({
        table: watched(sampleFourTable("en")),
        game: over(sampleFourState(), [64, 51], "spectator" as never),
      }),
    );
    expect(
      result().getByRole("heading", { name: "Ali & Leila won the match" }),
    ).toBeTruthy();
  });

  test("a player left a table without bots: the match ended there", () => {
    const base = sampleTwoTable("en");
    const left: TableInfo = {
      ...base,
      botsAllowed: false,
      status: "waiting",
      seats: [base.seats[0]!, { kind: "empty" }],
    };
    render(
      table({
        table: left,
        game: messageOf(sampleTwoState()),
        end: { reason: "player_left", debts: null, leftBy: "Golnar" },
      }),
    );
    expect(
      result().getByRole("heading", { name: "Golnar left the table" }),
    ).toBeTruthy();
    expect(result().getByText("12 – 8")).toBeTruthy();
    // The last picture stays under the layer, and no card can be chosen.
    expect(card("A Hearts").getAttribute("aria-disabled")).toBe("true");
    // The score still names the player who left.
    expect(
      scoreLine().getByRole("img", { name: "Points: You 12, Golnar 8" }),
    ).toBeTruthy();
  });
});

describe("a turn that ran out", () => {
  const slip = () => document.querySelector(".cloth .slip")?.textContent;
  const name = () =>
    document
      .querySelector(".cloth .slip .card-name")
      ?.getAttribute("aria-label");

  test("my time: the slip names the card the game played for me, and goes away", () => {
    vi.useFakeTimers();
    const late = sampleStep(sampleGame(sampleFourState()), 0, play("QD"), true);
    render(table({ game: sampleMessage(late, 20) }));
    expect(slip()).toBe("You ran out of timeThe game played Q for you.");
    expect(name()).toBe("Q Diamonds");
    act(() => vi.advanceTimersByTime(6000));
    expect(slip()).toBeUndefined();
  });

  test("the time of another player: the slip names them, also for a person who watches", () => {
    const state = sampleFourState();
    state.turn = 1;
    const action = charbarg.defaultAction(state, 1);
    const { card } = action;
    const late = sampleStep(sampleGame(state), 1, action, true);
    const { rerender } = render(table({ game: sampleMessage(late, 20) }));
    const words = `Kaveh ran out of timeThe game played ${card.startsWith("T") ? "10" : card[0]} for Kaveh.`;
    expect(slip()).toBe(words);
    rerender(
      table({
        table: watched(sampleFourTable("en")),
        game: sampleMessage(late, 20, "spectator"),
      }),
    );
    expect(slip()).toBe(words);
  });

  test("in Persian the card keeps its Latin rank", () => {
    const late = sampleStep(sampleGame(sampleFourState()), 0, play("QD"), true);
    render(table({ game: sampleMessage(late, 20) }, "phone", "fa"));
    expect(slip()).toBe("وقت شما تمام شدبازی به جای شما Q را بازی کرد.");
  });
});

describe("per shodam", () => {
  const closeGame = () => sampleGame(samplePerShodamState());
  const layer = () => within(document.querySelector<HTMLElement>(".result")!);
  const say = () => screen.getByRole("button", { name: "Say per shodam" });
  /** The numbers of a row of the count, one for each side. */
  const cells = (name: string | RegExp) =>
    within(layer().getByRole("row", { name }))
      .getAllByRole("cell")
      .map((cell) => cell.textContent);

  test("I may say it: a switch beside the play, and the card goes out with it only when the switch is on", async () => {
    const onAction = vi.fn();
    render(table({ game: sampleMessage(closeGame(), 20), onAction }));
    expect(line()).toBe("Your turnYou may say per shodam");
    // No card is chosen yet: nothing to say it with.
    expect(screen.queryByRole("button", { name: "Say per shodam" })).toBeNull();
    await userEvent.click(card("4 Clubs"));
    // The four captures in two ways. I choose one first: the switch
    // belongs to a play, and no play is chosen for me.
    expect(screen.queryByRole("button", { name: "Say per shodam" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "7 Spades" }));
    expect(say().getAttribute("aria-pressed")).toBe("false");
    // One tap on it stops nothing: it says what it does, and waits.
    await userEvent.click(say());
    expect(onAction).not.toHaveBeenCalled();
    expect(say().getAttribute("aria-pressed")).toBe("true");
    expect(
      screen.getByText(
        "The hand stops and the points are counted. The side with the most points wins the match.",
      ),
    ).toBeTruthy();
    // Another way to capture starts without it again.
    await userEvent.click(
      screen.getByRole("button", { name: "5 Diamonds, 2 Clubs" }),
    );
    expect(say().getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(say());
    await userEvent.click(
      screen.getByRole("button", { name: "Take 2 cards and say per shodam" }),
    );
    expect(onAction).toHaveBeenCalledExactlyOnceWith({
      type: "play",
      card: "4C",
      capture: ["5D", "2C"],
      perShodam: true,
    });
  });

  test("with the switch off the play is a plain play, and each way to capture shows once", async () => {
    const onAction = vi.fn();
    render(table({ game: sampleMessage(closeGame(), 20), onAction }));
    await userEvent.click(card("4 Clubs"));
    expect(
      within(screen.getByRole("group", { name: "Choose what to take" }))
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual(["7 Spades", "5 Diamonds, 2 Clubs"]);
    await userEvent.click(screen.getByRole("button", { name: "7 Spades" }));
    await userEvent.click(say());
    await userEvent.click(say());
    await userEvent.click(screen.getByRole("button", { name: "Take 1 card" }));
    expect(onAction).toHaveBeenCalledExactlyOnceWith(play("4C", "7S"));
  });

  test("where I may say it, a second tap on the card plays nothing: only the button beside the switch does", async () => {
    const onAction = vi.fn();
    render(table({ game: sampleMessage(closeGame(), 20), onAction }));
    // The queen takes nothing, and I may say "per shodam" with it.
    await userEvent.dblClick(card("Q Diamonds"));
    await userEvent.click(card("Q Diamonds"));
    expect(onAction).not.toHaveBeenCalled();
    expect(card("Q Diamonds").getAttribute("aria-pressed")).toBe("true");
    expect(say().getAttribute("aria-pressed")).toBe("false");
    // Nor with the switch on: a tap on a card never says it.
    await userEvent.click(say());
    await userEvent.click(card("Q Diamonds"));
    expect(onAction).not.toHaveBeenCalled();
    expect(say().getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(say());
    await userEvent.click(card("Put it on the table"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith(play("QD"));
  });

  test("a play that does not allow it is played by the second tap, also close to 62", async () => {
    // Only the two of clubs takes my team to 62. The queen takes
    // nothing, so there is nothing to say with it.
    const state = samplePerShodamState();
    state.score = [53, 40];
    const onAction = vi.fn();
    render(table({ game: sampleMessage(sampleGame(state), 20), onAction }));
    expect(line()).toBe("Your turnYou may say per shodam");
    await userEvent.dblClick(card("Q Diamonds"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith(play("QD"));
  });

  test("the switch is there only for a play that allows it", async () => {
    // Only the two of clubs takes my team to 62.
    const state = samplePerShodamState();
    state.score = [53, 40];
    render(table({ game: sampleMessage(sampleGame(state), 20) }));
    await userEvent.click(card("Q Diamonds"));
    expect(screen.queryByRole("button", { name: "Say per shodam" })).toBeNull();
    await userEvent.click(card("4 Clubs"));
    expect(screen.queryByRole("button", { name: "Say per shodam" })).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "5 Diamonds, 2 Clubs" }),
    );
    expect(say()).toBeTruthy();
  });

  test("far from 62 the page has no such control and no such hint", async () => {
    render(table());
    expect(line()).toBe("Your turnTap a card");
    await userEvent.click(card("4 Clubs"));
    expect(screen.queryByRole("button", { name: "Say per shodam" })).toBeNull();
  });

  test("I said it and my team wins: the capture, the count of what each side has, then the end of the match", () => {
    vi.useFakeTimers();
    const before = closeGame();
    const after = sampleStep(before, 0, {
      ...play("4C", "5D", "2C"),
      perShodam: true,
    });
    const { rerender } = render(table({ game: sampleMessage(before, 20) }));
    rerender(
      table({
        game: sampleMessage(after, 20),
        end: {
          reason: "finished",
          debts: sampleCharbargDebts(sampleFourTable("en"), [0, 2]),
          leftBy: null,
        },
      }),
    );
    // First the capture is held, as for any play.
    expect(taken()).toEqual(["5 Diamonds", "2 Clubs", "4 Clubs"]);
    expect(document.querySelector(".result")).toBeNull();
    act(() => vi.advanceTimersByTime(CAPTURE_HOLD_MS));
    // Then the count: who said it, with which card, and what each side has.
    expect(layer().getByRole("heading").textContent).toBe(
      "You said per shodam",
    );
    expect(layer().getByText("Hand 5")).toBeTruthy();
    expect(layer().getByText(/^With/).textContent).toBe(
      "With 4. Only the cards won so far count.",
    );
    expect(layer().getByRole("columnheader", { name: "We" })).toBeTruthy();
    // No side has 7 clubs, so nobody gets the points for the clubs.
    expect(cells(/^7 clubs or more/)).toEqual(["–2 clubs", "–3 clubs"]);
    expect(cells(/^Two of clubs/)).toEqual(["2", "–"]);
    expect(cells(/^Points/)).toEqual(["+9", "+1"]);
    expect(
      layer().getByRole("img", { name: "Points: We 64, They 41" }),
    ).toBeTruthy();
    expect(layer().getByText("Your team won the match")).toBeTruthy();
    expect(layer().queryByText(/^The hand goes on/)).toBeNull();
    // The cards that are left stay on the table and in my hand.
    expect(onTable().getAllByRole("img")).toHaveLength(3);
    expect(document.querySelectorAll(".hand .playing-card")).toHaveLength(3);
    // After the count, the end of the match.
    act(() => vi.advanceTimersByTime(STOP_MS));
    expect(layer().getByRole("heading").textContent).toBe(
      "Your team won the match",
    );
    expect(layer().getByText("Match over · 5 hands")).toBeTruthy();
    expect(
      layer().getByText(
        "You said per shodam: the last hand was stopped and counted.",
      ),
    ).toBeTruthy();
    expect(layer().getByText("Kaveh owes you")).toBeTruthy();
    expect(onTable().getAllByRole("img")).toHaveLength(3);
  });

  test("another player said it and the best sides are level: the count says so, and the hand goes on", () => {
    vi.useFakeTimers();
    const before = sampleGame(sampleLevelState());
    const after = sampleStep(before, 1, { ...play("9H"), perShodam: true });
    const { rerender } = render(table({ game: sampleMessage(before, 20) }));
    rerender(table({ game: sampleMessage(after, 20) }));
    expect(layer().getByRole("heading").textContent).toBe(
      "Kaveh said per shodam",
    );
    expect(cells(/^7 clubs or more/)).toEqual(["–1 club", "77 clubs"]);
    expect(cells(/^Points/)).toEqual(["+10", "+9"]);
    expect(
      layer().getByRole("img", { name: "Points: We 62, They 62" }),
    ).toBeTruthy();
    expect(
      layer().getByText(
        "The best sides are level. Nothing is counted, and the hand goes on. Nobody may say per shodam again in this hand.",
      ),
    ).toBeTruthy();
    expect(layer().getByText("The hand goes on in 5 seconds")).toBeTruthy();
    act(() => vi.advanceTimersByTime(1000));
    act(() => vi.advanceTimersByTime(1000));
    expect(layer().getByText("The hand goes on in 3 seconds")).toBeTruthy();
    act(() => vi.advanceTimersByTime(STOP_MS - 2000));
    // The hand goes on with the same points, and Leila must play.
    expect(document.querySelector(".result")).toBeNull();
    expect(
      document
        .querySelector(".score-line .match-points")!
        .getAttribute("aria-label"),
    ).toBe("Points: We 52, They 53");
    expect(line()).toContain("Leila’s turn");
  });

  test("in a hand that must be played out, my turn says so and the sheet says why", () => {
    const state = sampleLevelState();
    state.turn = 0;
    state.mustPlayOut = true;
    render(table({ game: sampleMessage(sampleGame(state), 20) }));
    expect(line()).toBe("Your turnPlayed to the last card");
    expect(
      within(document.querySelector<HTMLElement>(".score-box")!).getByText(
        "The best sides were level. This hand is played to its last card: nobody may say per shodam.",
      ),
    ).toBeTruthy();
  });

  test("a person who watches reads who said it and which team won, by name", () => {
    vi.useFakeTimers();
    const before = closeGame();
    const after = sampleStep(before, 0, { ...play("QD"), perShodam: true });
    const seen = (game: SampleGame) => ({
      table: watched(sampleFourTable("en")),
      game: sampleMessage(game, 20, "spectator"),
    });
    const { rerender } = render(table(seen(before)));
    rerender(table(seen(after)));
    // The card is laid first, then the count.
    act(() => vi.advanceTimersByTime(LAST_CARD_HOLD_MS));
    expect(layer().getByRole("heading").textContent).toBe(
      "Ali said per shodam",
    );
    expect(layer().getByText("Ali & Leila won the match")).toBeTruthy();
  });

  test("two players: a bot says it and wins, and the count names each player", () => {
    vi.useFakeTimers();
    // The other player has 60 points and two aces in the pile.
    const state = sampleTwoState();
    state.score = [30, 60];
    state.captured[1] = ["AS", "AD"];
    state.turn = 1;
    const before = sampleGame(state);
    const bot = charbarg
      .view(state, 1)
      .legalActions.find((action) => action.perShodam)!;
    const after = sampleStep(before, 1, bot);
    const withBot: TableInfo = {
      ...sampleTwoTable("en"),
      botsAllowed: true,
      seats: [
        sampleTwoTable("en").seats[0]!,
        { kind: "bot", standsInFor: null, chips: null },
      ],
    };
    const { rerender } = render(
      table({ table: withBot, game: sampleMessage(before, 20) }),
    );
    rerender(table({ table: withBot, game: sampleMessage(after, 20) }));
    act(() => vi.advanceTimersByTime(CAPTURE_HOLD_MS));
    expect(layer().getByRole("heading").textContent).toBe(
      "Bot said per shodam",
    );
    expect(layer().getByRole("columnheader", { name: "You" })).toBeTruthy();
    expect(layer().getByRole("columnheader", { name: "Bot" })).toBeTruthy();
    expect(layer().getByText("Bot won the match")).toBeTruthy();
  });

  test("three players: the count has three sides, and the one with the most points wins", () => {
    vi.useFakeTimers();
    const state = sampleThreeState();
    state.score = [61, 20, 30];
    state.captured[0] = ["AH", "AD"];
    const before = sampleGame(state);
    const mine = charbarg
      .view(state, 0)
      .legalActions.find((action) => action.perShodam)!;
    const after = sampleStep(before, 0, mine);
    const three = { table: sampleThreeTable("en") };
    const { rerender } = render(
      table({ ...three, game: sampleMessage(before, 20) }),
    );
    rerender(table({ ...three, game: sampleMessage(after, 20) }));
    act(() => vi.advanceTimersByTime(CAPTURE_HOLD_MS));
    expect(layer().getAllByRole("columnheader")).toHaveLength(3);
    expect(layer().getByText("You won the match")).toBeTruthy();
  });

  test("the score sheet marks the hand that was stopped, and says who stopped it", () => {
    vi.useFakeTimers();
    const before = closeGame();
    const after = sampleStep(before, 0, { ...play("QD"), perShodam: true });
    const { rerender } = render(table({ game: sampleMessage(before, 20) }));
    rerender(table({ game: sampleMessage(after, 20) }));
    act(() => vi.advanceTimersByTime(LAST_CARD_HOLD_MS));
    act(() => vi.advanceTimersByTime(STOP_MS));
    const sheet = within(document.querySelector<HTMLElement>(".score-box")!);
    expect(sheet.getAllByRole("row")[1]!.textContent).toBe(
      "5per shodam+7+162 – 41",
    );
    expect(
      sheet.getByText(
        "You said per shodam in hand 5. The hand stopped there and was counted.",
      ),
    ).toBeTruthy();
  });

  test("in Persian", async () => {
    render(table({ game: sampleMessage(closeGame(), 20) }, "phone", "fa"));
    expect(line()).toBe("نوبت شماستمی‌توانید بگویید پُر شدم");
    await userEvent.click(screen.getByRole("button", { name: "4 گشنیز" }));
    await userEvent.click(screen.getByRole("button", { name: "7 پیک" }));
    await userEvent.click(screen.getByRole("button", { name: "بگو پُر شدم" }));
    expect(
      screen.getByRole("button", { name: "۱ برگ را بردار و بگو پُر شدم" }),
    ).toBeTruthy();
  });
});

describe("before the match", () => {
  test("the shared cloth of that moment, with the terms of Charbarg", () => {
    render(table({ table: sampleWaitingTable("en", 3), game: null }));
    expect(cloth().getByText("Waiting for 2 more players")).toBeTruthy();
    expect(
      cloth().getByText("Match to 62 points · Stake €5 a player"),
    ).toBeTruthy();
    expect(cloth().getByText("Charbarg needs 3 players.")).toBeTruthy();
    expect(cloth().getAllByText("Empty seat")).toHaveLength(2);
    // The score line has the three sides at zero.
    expect(
      [...document.querySelectorAll(".cb-line__side")].map(
        (side) => side.textContent,
      ),
    ).toEqual(["You0", "Empty seat0", "Empty seat0"]);
    expect(screen.getAllByText("No hand has been played yet.")).toHaveLength(2);
  });

  test("with a bot in the other seat I can start", async () => {
    const onStart = vi.fn();
    render(
      table({
        table: withBots(sampleWaitingTable("en", 2)),
        game: null,
        onStart,
      }),
    );
    expect(cloth().getByText("Everyone is here")).toBeTruthy();
    await userEvent.click(
      screen.getByRole("button", { name: "Start the game" }),
    );
    expect(onStart).toHaveBeenCalledOnce();
  });
});

describe("leaving", () => {
  const ask = async () => {
    await userEvent.click(
      screen.getByRole("button", { name: "Leave the table" }),
    );
    return within(screen.getByRole("dialog", { name: "Leave the table?" }));
  };

  test("a player alone at a table with bots: the words name no team", async () => {
    render(
      table({
        table: sampleTwoTable("en"),
        game: messageOf(sampleTwoState()),
      }),
    );
    const question = await ask();
    expect(question.getByText("A bot takes your seat")).toBeTruthy();
    expect(
      question.getByText(
        "The result still counts for you. The stake is €5 a player: if you win, each other player owes you €5. If you lose, you owe €5 to the winner.",
      ),
    ).toBeTruthy();
  });

  test("a player alone at a table without bots: the match ends, and the rule is said in words", async () => {
    render(
      table({
        table: { ...sampleThreeTable("en"), botsAllowed: false },
        game: messageOf(sampleThreeState()),
      }),
    );
    const question = await ask();
    expect(question.getByText("The match ends for everyone")).toBeTruthy();
    expect(
      question.getByText(
        "A player who leaves owes the stake to each other player.",
      ),
    ).toBeTruthy();
  });

  test("two teams: the shared words about the team and the partner", async () => {
    render(table({ table: { ...sampleFourTable("en"), botsAllowed: false } }));
    const question = await ask();
    expect(question.getByText(/Leila owes nothing/)).toBeTruthy();
  });
});

describe("Persian", () => {
  test("the words are Persian, the digits too, and a card keeps its Latin rank", async () => {
    render(table({}, "phone", "fa"));
    expect(line()).toBe("نوبت شماستیک برگ انتخاب کنید");
    await userEvent.click(card("4 گشنیز"));
    expect(line()).toBe("نوبت شماست4 به ۲ شکل برمی‌دارد");
    // No way is chosen for me: the main button waits.
    expect(card("کدام را برمی‌دارید؟").getAttribute("aria-disabled")).toBe(
      "true",
    );
    await userEvent.click(card("7 پیک"));
    expect(card("۱ برگ را بردار")).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "۱۶ برگ در دسته مانده" }),
    ).toBeTruthy();
    expect(cloth().getByText("پخش‌کننده")).toBeTruthy();
  });
});
