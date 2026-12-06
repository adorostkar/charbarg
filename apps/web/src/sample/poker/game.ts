import {
  createRng,
  nextPokerButton,
  poker,
  pokerBot,
  seedRng,
  type PokerAction,
  type PokerEvent,
  type PokerState,
  type PokerVariant,
} from "@charbarg/engine";
import {
  pokerHandEndMs,
  type PublicUser,
  type SeatInfo,
  type SheetHand,
  type SheetPlayer,
  type TableInfo,
} from "@charbarg/protocol";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Lang } from "../../i18n/format.ts";
import {
  wasShowdown,
  type PokerGameMessage,
} from "../../screens/table/poker/pokerTable.ts";
import { samplePeople, type SampleId } from "../people.ts";
import { plainHand } from "./moments.ts";

/*
 * A sample poker table, run by the real rules of @charbarg/engine in the
 * browser. It does what the server does at a table of hands: it keeps
 * the chips of each seat, deals one hand after the other, and keeps the
 * score sheet. It gives the table screen the same messages: the table,
 * and a view of the hand for my seat.
 *
 * I sit at seat 0 and I am the host. Four sample people play by the
 * engine's bot. One seat is empty: I may seat a bot there.
 */

/** My seat at the sample table. */
const ME = 0;
const SEATS = 6;
const SMALL_BLIND = 1;
const BIG_BLIND = 2;
/** The buy-in in chips, and in the smallest unit of the currency. */
const BUY_IN = 100;
const BUY_IN_MONEY = 10_000;
/** How long a bot takes to act, in milliseconds. */
const BOT_MS = 900;
/**
 * From the end of a hand to the start of the next one, in milliseconds:
 * the default of the server. A showdown and the cards of the board that
 * came with the last step stay on the cloth for longer, as on the server.
 */
export const SAMPLE_NEXT_HAND_MS = 4000;
/** The score sheet keeps this many hands. */
const HANDS_KEPT = 10;

/** The people of the sample table, by seat. Seat 4 is empty. */
const PEOPLE: (SampleId | null)[] = [
  "ali",
  "neda",
  "dariush",
  "hamid",
  null,
  "sara",
];

/** One hand in play, or the hand that just ended. */
interface SampleHand {
  id: string;
  state: PokerState;
  seq: number;
  events: PokerEvent[];
  /** When this step happened, by the clock of the "server". */
  now: number;
  /** The key of the player of each seat of the hand. */
  players: (string | null)[];
  /** The sheet has the line of this hand. */
  settled: boolean;
}

/** One line of the sheet while the table runs. */
interface Tally {
  user: PublicUser | null;
  buyIns: number;
  boughtIn: number;
  leftWith: number;
}

interface SampleTable {
  seats: SeatInfo[];
  /** One line for each person, and the line "bots" for all bots. */
  tallies: Record<string, Tally>;
  hands: SheetHand[];
  hand: SampleHand | null;
  /** How many hands were dealt. */
  dealt: number;
  /** The seat with the button in the last hand, and who got cards in it. */
  carry: { button: number; played: string[] } | null;
  /** A hand is in play, or the next one comes by itself. */
  running: boolean;
}

/** A name for the player of a seat that is the same from hand to hand. */
function keyOf(seat: SeatInfo, index: number): string | null {
  return seat.kind === "person"
    ? seat.user.id
    : seat.kind === "bot"
      ? `bot at seat ${index}`
      : null;
}

function chipsOf(seat: SeatInfo): number {
  return seat.kind === "empty" ? 0 : (seat.chips ?? 0);
}

function withChips(seat: SeatInfo, chips: number): SeatInfo {
  return seat.kind === "empty" ? seat : { ...seat, chips };
}

function firstTable(lang: Lang): SampleTable {
  const people = samplePeople(lang);
  const tallies: Record<string, Tally> = {};
  const seats = PEOPLE.map((id): SeatInfo => {
    if (id === null) return { kind: "empty" };
    tallies[id] = {
      user: people[id],
      buyIns: 1,
      boughtIn: BUY_IN,
      leftWith: 0,
    };
    return {
      kind: "person",
      user: people[id],
      guest: false,
      connected: true,
      keptUntil: null,
      chips: BUY_IN,
    };
  });
  return {
    seats,
    tallies,
    hands: [],
    hand: null,
    dealt: 0,
    carry: null,
    running: false,
  };
}

/** Deal the next hand to the seats with chips. `null` with too few of them. */
function deal(
  table: SampleTable,
  variant: PokerVariant,
  seed: string,
): SampleTable {
  const players = table.seats.map((seat, index) =>
    chipsOf(seat) > 0 ? keyOf(seat, index) : null,
  );
  if (players.filter((key) => key !== null).length < poker.minSeats) {
    return { ...table, running: false };
  }
  const { carry } = table;
  const step = poker.create({
    seatCount: SEATS,
    seed: `${seed} hand ${table.dealt + 1}`,
    options: {
      variant,
      smallBlind: SMALL_BLIND,
      bigBlind: BIG_BLIND,
      seats: table.seats.map((seat, index) => {
        const key = players[index];
        return key === null || key === undefined
          ? null
          : {
              stack: chipsOf(seat),
              // A player who was not in the last hand posts a big blind.
              postsBigBlind: carry !== null && !carry.played.includes(key),
            };
      }),
      button: nextPokerButton(
        carry?.button ?? SEATS - 1,
        players.map((key) => key !== null),
      ),
    },
  });
  return {
    ...table,
    running: true,
    dealt: table.dealt + 1,
    hand: {
      id: `sample-hand-${table.dealt + 1}`,
      ...step,
      seq: 0,
      now: Date.now(),
      players,
      settled: false,
    },
  };
}

/**
 * What the end of a hand changes: the chips of the seats, the line of
 * the hand on the sheet, a bot with no chips gives up its seat, and a
 * sample person with no chips buys in again.
 */
function settle(table: SampleTable): SampleTable {
  const { hand } = table;
  const result = hand && poker.result(hand.state);
  if (!hand || !result || hand.settled) return table;
  const shown = poker.view(hand.state, "spectator");
  const tallies = { ...table.tallies };
  const seats = table.seats.map((seat, index): SeatInfo => {
    const end = result.seats[index];
    // A seat that changed hands during the hand keeps its new chips.
    if (!end || keyOf(seat, index) !== hand.players[index]) return seat;
    if (end.stack > 0) return withChips(seat, end.stack);
    if (seat.kind === "bot") return { kind: "empty" };
    if (index === ME || seat.kind !== "person") return withChips(seat, 0);
    const tally = tallies[seat.user.id]!;
    tallies[seat.user.id] = {
      ...tally,
      buyIns: tally.buyIns + 1,
      boughtIn: tally.boughtIn + BUY_IN,
    };
    return withChips(seat, BUY_IN);
  });
  // A bot that is gone took nothing with it: its chips were all lost.
  const pots = result.pots.map((pot) => ({
    amount: pot.amount,
    winners: pot.winners.map((winner) => ({
      seat: winner.seat,
      amount: winner.amount,
      hand: plainHand(shown.seats[winner.seat]?.hand ?? null),
    })),
  }));
  const line: SheetHand = {
    number: table.dealt,
    gameId: hand.id,
    endedAt: Date.now(),
    results: result.seats.flatMap((end, index) => {
      if (!end) return [];
      const seat = table.seats[index];
      return [
        {
          seat: index,
          user: seat?.kind === "person" ? seat.user : null,
          net: end.net,
        },
      ];
    }),
    summary: {
      pot: pots.reduce((sum, pot) => sum + pot.amount, 0),
      showdown: pots.some((pot) =>
        pot.winners.some((winner) => winner.hand !== null),
      ),
      pots,
    },
  };
  return {
    ...table,
    seats,
    tallies,
    hands: [...table.hands, line].slice(-HANDS_KEPT),
    hand: { ...hand, settled: true },
    carry: {
      button: hand.state.button,
      played: hand.players.filter((key) => key !== null),
    },
  };
}

/** The score sheet, in the shape the server sends it. */
function sheetOf(table: SampleTable): SheetPlayer[] {
  const lines: SheetPlayer[] = [];
  table.seats.forEach((seat, index) => {
    if (seat.kind !== "person") return;
    const tally = table.tallies[seat.user.id];
    if (!tally) return;
    const chips = chipsOf(seat);
    lines.push({
      user: seat.user,
      seat: index,
      buyIns: tally.buyIns,
      boughtIn: tally.boughtIn,
      chips,
      leftWith: tally.leftWith,
      net: tally.leftWith + chips - tally.boughtIn,
    });
  });
  const bots = table.tallies.bots;
  if (bots) {
    const chips = table.seats.reduce(
      (sum, seat) => sum + (seat.kind === "bot" ? chipsOf(seat) : 0),
      0,
    );
    lines.push({
      user: null,
      seat: null,
      buyIns: bots.buyIns,
      boughtIn: bots.boughtIn,
      chips,
      leftWith: bots.leftWith,
      net: bots.leftWith + chips - bots.boughtIn,
    });
  }
  return lines;
}

/** When the next hand starts after a hand that is over. */
function nextHandAt(hand: SampleHand): number {
  const boardCards = hand.events.reduce(
    (count, event) =>
      count + (event.type === "boardDealt" ? event.cards.length : 0),
    0,
  );
  const showdown = wasShowdown(poker.view(hand.state, "spectator"));
  return (
    hand.now + pokerHandEndMs({ boardCards, showdown }) + SAMPLE_NEXT_HAND_MS
  );
}

/** The message the server would send to my seat for this step of a hand. */
function messageOf(
  hand: SampleHand,
  turnSeconds: number | null,
  people: Record<string, PublicUser>,
): PokerGameMessage {
  return {
    type: "game",
    gameId: hand.id,
    seq: hand.seq,
    // One game seat for each table seat, in the same order.
    seatMap: Array.from({ length: SEATS }, (_, index) => index),
    // The players of the hand: a person by name, `null` for a bot.
    players: hand.players.map((key) =>
      key === null ? null : { user: people[key] ?? null, left: false },
    ),
    view: poker.view(hand.state, hand.players[ME] === null ? "spectator" : ME),
    events: hand.events,
    timedOut: [],
    turn: poker.seatsToAct(hand.state).map((seat) => ({
      seat,
      deadline: turnSeconds === null ? null : hand.now + turnSeconds * 1000,
    })),
    now: hand.now,
  };
}

/** The sample poker table, as the table screen gets it. */
export interface SamplePoker {
  table: TableInfo;
  message: PokerGameMessage | null;
  act: (action: PokerAction) => void;
  /** Deal the first hand, or the next one after the table waited. */
  start: () => void;
  buyIn: () => void;
  seatBot: (tableSeat: number) => void;
  removeBot: (tableSeat: number) => void;
}

/**
 * Runs the sample poker table. `act` plays my action, as the server would
 * after it got an `action` message. The engine's bot plays for the
 * others. When my time runs out, the safe action of the rules is played
 * for me. `seed` gives the same cards each time.
 */
export function useSamplePoker(
  lang: Lang,
  variant: PokerVariant,
  seed: string,
  turnSeconds: number | null,
): SamplePoker {
  const [table, setTable] = useState(() => firstTable(lang));

  const play = useCallback(
    (seat: number, pick: (state: PokerState) => PokerAction) => {
      setTable((old) => {
        const { hand } = old;
        // A late timer may find that the hand has moved on. Then do nothing.
        if (!hand || !poker.seatsToAct(hand.state).includes(seat)) return old;
        try {
          const step = poker.apply(hand.state, seat, pick(hand.state));
          return {
            ...old,
            hand: { ...hand, ...step, seq: hand.seq + 1, now: Date.now() },
          };
        } catch {
          return old;
        }
      });
    },
    [],
  );

  const { hand, running } = table;
  useEffect(() => {
    if (!hand) return;
    if (poker.result(hand.state)) {
      if (!hand.settled) {
        // The table gets the new chips right after the last step.
        const timer = setTimeout(() => setTable(settle), 0);
        return () => clearTimeout(timer);
      }
      if (!running) return;
      const timer = setTimeout(
        () => setTable((old) => deal(old, variant, seed)),
        Math.max(0, nextHandAt(hand) - Date.now()),
      );
      return () => clearTimeout(timer);
    }
    const [seat] = poker.seatsToAct(hand.state);
    if (seat === undefined) return;
    if (seat !== ME) {
      const byBot = (state: PokerState) =>
        pokerBot(
          poker.view(state, seat),
          createRng(seedRng(`${seed} ${hand.id} ${hand.seq}`)),
        );
      const timer = setTimeout(() => play(seat, byBot), BOT_MS);
      return () => clearTimeout(timer);
    }
    if (turnSeconds === null) return;
    const byRules = (state: PokerState) => poker.defaultAction(state, seat);
    const timer = setTimeout(() => play(seat, byRules), turnSeconds * 1000);
    return () => clearTimeout(timer);
  }, [hand, running, variant, seed, turnSeconds, play]);

  const people = useMemo(() => samplePeople(lang), [lang]);
  const message = useMemo(
    () => (hand ? messageOf(hand, turnSeconds, people) : null),
    [hand, turnSeconds, people],
  );
  const players = table.seats.filter((seat) => chipsOf(seat) > 0).length;
  const info: TableInfo = {
    id: `poker-${variant}`,
    game: "poker",
    variant,
    name: lang === "fa" ? "میز نمونهٔ پوکر" : "Sample poker table",
    host: people.ali,
    visibility: "private",
    botsAllowed: true,
    voice: false,
    turnSeconds,
    stake: BUY_IN_MONEY,
    chipValue: BUY_IN_MONEY / BUY_IN,
    stopped: null,
    nextHandAt:
      hand && running && poker.result(hand.state) ? nextHandAt(hand) : null,
    options: { smallBlind: SMALL_BLIND, bigBlind: BIG_BLIND },
    status: running ? "playing" : "waiting",
    // The names follow the language of the page.
    seats: table.seats.map((seat) =>
      seat.kind === "person"
        ? { ...seat, user: people[seat.user.id as SampleId] }
        : seat,
    ),
    sheet: { players: sheetOf(table), hands: table.hands },
    watchers: [],
    createdAt: 0,
    you: {
      seat: ME,
      isHost: true,
      canSit: false,
      canStart: !running && players >= poker.minSeats,
      canInvite: false,
      canArrange: false,
      invited: null,
      left: null,
    },
  };

  return {
    table: info,
    message,
    act: useCallback((action) => play(ME, () => action), [play]),
    start: () => setTable((old) => deal(old, variant, seed)),
    buyIn: () =>
      setTable((old) => {
        const seat = old.seats[ME]!;
        const tally = old.tallies.ali;
        if (chipsOf(seat) > 0 || !tally) return old;
        return {
          ...old,
          seats: old.seats.map((one, index) =>
            index === ME ? withChips(one, BUY_IN) : one,
          ),
          tallies: {
            ...old.tallies,
            ali: {
              ...tally,
              buyIns: tally.buyIns + 1,
              boughtIn: tally.boughtIn + BUY_IN,
            },
          },
        };
      }),
    seatBot: (tableSeat) =>
      setTable((old) => {
        if (old.seats[tableSeat]?.kind !== "empty") return old;
        const bots = old.tallies.bots ?? {
          user: null,
          buyIns: 0,
          boughtIn: 0,
          leftWith: 0,
        };
        return {
          ...old,
          seats: old.seats.map((one, index) =>
            index === tableSeat
              ? { kind: "bot", standsInFor: null, chips: BUY_IN }
              : one,
          ),
          tallies: {
            ...old.tallies,
            bots: {
              ...bots,
              buyIns: bots.buyIns + 1,
              boughtIn: bots.boughtIn + BUY_IN,
            },
          },
        };
      }),
    removeBot: (tableSeat) =>
      setTable((old) => {
        const seat = old.seats[tableSeat];
        const bots = old.tallies.bots;
        // A bot in the hand in play stays until the hand is over.
        const inHand =
          old.hand !== null &&
          !poker.result(old.hand.state) &&
          old.hand.players[tableSeat] !== null;
        if (seat?.kind !== "bot" || !bots || inHand) return old;
        return {
          ...old,
          seats: old.seats.map((one, index) =>
            index === tableSeat ? { kind: "empty" } : one,
          ),
          tallies: {
            ...old.tallies,
            bots: { ...bots, leftWith: bots.leftWith + chipsOf(seat) },
          },
        };
      }),
  };
}
