import { describe, expect, it } from "vitest";
import {
  hokm,
  HOKM_SHUFFLE_LEVELS,
  sortedCards,
  standardDeck,
  type Card,
  type HokmEvent,
  type HokmOptions,
  type HokmShuffleLevel,
  type HokmState,
  type Viewer,
} from "../../../src/index.ts";
import {
  addHand,
  newTally,
  ratesOf,
  spread,
  sumOf,
  type HandTally,
} from "../../support/hands.ts";
import { allCards, play, playState } from "./support.ts";

function newMatch(seed: string, options: HokmOptions = {}) {
  return hokm.create({ seatCount: 4, options, seed });
}

const drawsOf = (events: HokmEvent[]) =>
  events.flatMap((event) => (event.type === "hakemChosen" ? event.draws : []));

/**
 * The 13 cards each seat holds once trump is chosen: its first 5 cards,
 * then 4 and 4 more from the stock. The Hakem gets each packet first.
 */
function wholeHands(state: HokmState): Card[][] {
  const hands = state.hands.map((hand) => [...hand]);
  for (const round of [0, 1]) {
    for (let place = 0; place < 4; place++) {
      const from = round * 16 + place * 4;
      hands[(state.hakem + place) % 4]!.push(
        ...state.stock.slice(from, from + 4),
      );
    }
  }
  return hands;
}

describe("Hokm shuffle: the table option", () => {
  it("gives the cards a full shuffle when the option is left out", () => {
    const { state } = newMatch("option");
    expect("shuffle" in state).toBe(false);
    expect("shuffle" in hokm.view(state, 0)).toBe(false);
    // The full shuffle is written the same way, however it is asked for.
    expect(newMatch("option", { shuffle: "full" }).state).toEqual(state);
    expect(newMatch("option", { shuffle: undefined }).state).toEqual(state);
  });

  it("has two levels: full and light", () => {
    expect(HOKM_SHUFFLE_LEVELS).toEqual(["full", "light"]);
  });

  it("refuses a level it does not know", () => {
    for (const shuffle of ["none", "cut", 3, true, null]) {
      expect(() => newMatch("s", { shuffle } as HokmOptions)).toThrow(
        "Hokm shuffle must be one of: full, light",
      );
    }
  });

  it("refuses the level barely, which only Shelem has", () => {
    const options = { shuffle: "barely" } as unknown as HokmOptions;
    expect(() => newMatch("s", options)).toThrow(
      "Hokm shuffle must be one of: full, light",
    );
  });

  it("shows the level to everyone, for the whole match", () => {
    const { state } = newMatch("shown", { shuffle: "light" });
    expect(state.shuffle).toBe("light");
    for (const viewer of [0, 1, 2, 3, "spectator"] as Viewer[]) {
      expect(hokm.view(state, viewer).shuffle).toBe("light");
    }
    const chosen = hokm.apply(state, state.hakem, {
      type: "chooseTrump",
      suit: "H",
    }).state;
    expect(chosen.shuffle).toBe("light");
  });
});

describe("Hokm shuffle: the deal", () => {
  it("deals the same cards as before this option, with a full shuffle", () => {
    // These are the cards of this seed before the option was added.
    const before = {
      hakem: 3,
      draws: "TD KS KD QC AD",
      hands: [
        "TC 3S 3C QS KH",
        "TS 5S 7D 7C 7H",
        "5D 8S 9C AD AS",
        "TD 9H 8D KD AH",
      ],
      stock:
        "6D 6C 6H KS 5C 9S 4S 7S QH 4D 4H 6S JS JC 4C 2S " +
        "2D QC 3H AC 5H 2C 8C KC TH 8H 2H 9D JD JH QD 3D",
    };
    for (const options of [{}, { shuffle: "full" as const }]) {
      const { state, events } = newMatch("shuffle-golden", options);
      expect({
        hakem: state.hakem,
        draws: drawsOf(events)
          .map((draw) => draw.card)
          .join(" "),
        hands: state.hands.map((hand) => hand.join(" ")),
        stock: state.stock.join(" "),
      }).toEqual(before);
    }
  });

  it.each(HOKM_SHUFFLE_LEVELS)(
    "deals every card once at level %s",
    (shuffle) => {
      for (let i = 0; i < 100; i++) {
        const { state, events } = newMatch(`cards-${i}`, { shuffle });
        expect(state.hands.map((hand) => hand.length)).toEqual([5, 5, 5, 5]);
        expect(state.stock).toHaveLength(32);
        expect(allCards(state).sort()).toEqual(standardDeck().sort());
        // The events of a deal are the same at every level.
        expect(events.slice(1)).toEqual([
          { type: "handStarted", handNumber: 1, hakem: state.hakem },
          { type: "dealt", firstSeat: state.hakem, count: 5 },
        ]);
      }
    },
  );

  it.each(HOKM_SHUFFLE_LEVELS)(
    "gives 5 cards, then 4 and 4 more from the pack at level %s",
    (shuffle) => {
      const { state } = newMatch("packets", { shuffle });
      const after = hokm.apply(state, state.hakem, {
        type: "chooseTrump",
        suit: "D",
      }).state;
      expect(after.stock).toEqual([]);
      expect(after.hands.map((hand) => hand.length)).toEqual([13, 13, 13, 13]);
      expect(allCards(after).sort()).toEqual(standardDeck().sort());
      // Every seat holds its first 5 cards and its two packets of 4.
      expect(after.hands.map(sortedCards)).toEqual(
        wholeHands(state).map(sortedCards),
      );
      // With a full shuffle the cards lie in the order they were dealt.
      if (shuffle === "full") expect(after.hands).toEqual(wholeHands(state));
    },
  );

  it("puts every hand in a fixed order after a light shuffle", () => {
    // The order in which cards were dealt would say something about the
    // pack. So a hand is sorted, and its order tells nothing.
    for (let i = 0; i < 20; i++) {
      const { state } = newMatch(`order-${i}`, { shuffle: "light" });
      for (const hand of state.hands) expect(hand).toEqual(sortedCards(hand));
      const after = hokm.apply(state, state.hakem, {
        type: "chooseTrump",
        suit: "C",
      }).state;
      for (const hand of after.hands) expect(hand).toEqual(sortedCards(hand));
      const view = hokm.view(after, 1);
      expect(view.hand).toEqual(sortedCards(view.hand));
    }
  });

  it.each(HOKM_SHUFFLE_LEVELS)(
    "deals the same cards for a seed at level %s",
    (shuffle) => {
      const deal = () => newMatch("repeat", { shuffle });
      expect(deal().state).toEqual(deal().state);
      expect(deal().events).toEqual(deal().events);
      expect(deal().state.stock).not.toEqual(
        newMatch("another", { shuffle }).state.stock,
      );
    },
  );

  it("finds the first Hakem in the same way at both levels", () => {
    for (let i = 0; i < 20; i++) {
      const full = newMatch(`hakem-${i}`, { shuffle: "full" });
      const light = newMatch(`hakem-${i}`, { shuffle: "light" });
      expect(light.state.hakem).toBe(full.state.hakem);
      expect(drawsOf(light.events)).toEqual(drawsOf(full.events));
      // The cards of the first hand are not the same.
      expect(allCards(light.state).join()).not.toBe(
        allCards(full.state).join(),
      );
    }
  });

  /** Seat 0 is about to win the seventh trick of its side with the ace. */
  const lastTrick = (shuffle: HokmState["shuffle"]) =>
    playState({
      shuffle,
      hands: [
        ["AH", "2D"],
        ["KH", "3D"],
        ["QH", "4D"],
        ["JH", "5D"],
      ],
      tricksWon: [6, 3],
    });

  it("deals the next hand with a light shuffle too", () => {
    const last = lastTrick("light");
    const { state } = play(last, "AH", "KH", "QH", "JH");
    expect(state.handNumber).toBe(2);
    expect(state.shuffle).toBe("light");
    expect(state.hands.map((hand) => hand.length)).toEqual([5, 5, 5, 5]);
    expect(allCards(state).sort()).toEqual(standardDeck().sort());
    expect(play(last, "AH", "KH", "QH", "JH").state).toEqual(state);
  });

  it("goes on with a match that was started with the level barely", () => {
    // For a short time Hokm had this level. Such a match is not broken.
    const last = lastTrick("barely" as HokmState["shuffle"]);
    const { state } = play(last, "AH", "KH", "QH", "JH");
    expect(state.handNumber).toBe(2);
    expect(state.shuffle).toBe("barely");
    expect(allCards(state).sort()).toEqual(standardDeck().sort());
  });
});

/** Ace 4, king 3, queen 2, jack 1: a simple count of the high cards. */
const highCards = (hand: readonly Card[]) =>
  hand.reduce(
    (sum, card) => sum + Math.max(0, "JQKA".indexOf(card[0]!) + 1),
    0,
  );

// Many first deals at each level. A place is counted from the Hakem, who
// gets every packet first: 0 is the Hakem, 1 is the seat after the Hakem.
const DEALS = 20_000;

function tallyDeals(shuffle: HokmShuffleLevel) {
  const places = [newTally(), newTally(), newTally(), newTally()];
  for (let i = 0; i < DEALS; i++) {
    const { state } = newMatch(`many-${i}`, { shuffle });
    const hands = wholeHands(state);
    for (let place = 0; place < 4; place++) {
      const hand = hands[(state.hakem + place) % 4]!;
      addHand(places[place]!, hand, highCards(hand));
    }
  }
  return places;
}

describe("Hokm shuffle: the hands of many deals", { timeout: 60_000 }, () => {
  const tallies = new Map<HokmShuffleLevel, HandTally[]>();
  const of = (shuffle: HokmShuffleLevel) => {
    if (!tallies.has(shuffle)) tallies.set(shuffle, tallyDeals(shuffle));
    return tallies.get(shuffle)!;
  };
  const all = (shuffle: HokmShuffleLevel) => ratesOf(sumOf(of(shuffle)));

  it("has more long suits and more voids the less the cards are shuffled", () => {
    const [full, light] = HOKM_SHUFFLE_LEVELS.map(all);
    // About 21% and 31% of the hands have a suit of 6 or more.
    expect(full!.long).toBeGreaterThan(0.19);
    expect(full!.long).toBeLessThan(0.23);
    expect(light!.long).toBeGreaterThan(full!.long + 0.07);
    // About 5% and 10% of the hands miss a suit.
    expect(light!.voids).toBeGreaterThan(full!.voids + 0.03);
  });

  it.each(HOKM_SHUFFLE_LEVELS)(
    "gives every place at the table the same kind of hands at level %s",
    (shuffle) => {
      const rates = of(shuffle).map(ratesOf);
      // With 20 000 hands for each place, chance alone moves a share by
      // about 0.3 points of a percent, and the high cards by about 0.03.
      expect(spread(rates.map((rate) => rate.long))).toBeLessThan(0.02);
      expect(spread(rates.map((rate) => rate.voids))).toBeLessThan(0.02);
      expect(spread(rates.map((rate) => rate.points))).toBeLessThan(0.2);
    },
  );

  it.each(HOKM_SHUFFLE_LEVELS)(
    "gives both sides the same kind of hands at level %s",
    (shuffle) => {
      const places = of(shuffle);
      const sides = [
        ratesOf(sumOf([places[0]!, places[2]!])),
        ratesOf(sumOf([places[1]!, places[3]!])),
      ];
      expect(spread(sides.map((side) => side.long))).toBeLessThan(0.015);
      expect(spread(sides.map((side) => side.voids))).toBeLessThan(0.015);
      expect(spread(sides.map((side) => side.points))).toBeLessThan(0.15);
    },
  );
});
