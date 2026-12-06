import { describe, expect, it } from "vitest";
import {
  shelem,
  shelemPointsIn,
  shelemRules,
  SHUFFLE_LEVELS,
  sortedCards,
  standardDeck,
  type ShelemOptions,
  type ShelemState,
  type ShuffleLevel,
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
import { allCards, bid, finishHand } from "./support.ts";

function newMatch(seed: string, options: ShelemOptions = {}) {
  return shelem.create({ seatCount: 4, options, seed });
}

const cardsOf = (state: ShelemState) => ({
  dealer: state.dealer,
  hands: state.hands.map((hand) => hand.join(" ")),
  widow: state.widow.join(" "),
});

describe("Shelem shuffle: the table option", () => {
  it("gives the cards a full shuffle when the option is left out", () => {
    expect(shelemRules({}).shuffle).toBeUndefined();
    // The full shuffle is written the same way, however it is asked for.
    expect(shelemRules({ shuffle: "full" })).toEqual(shelemRules({}));
    expect(shelemRules({ shuffle: undefined })).toEqual(shelemRules({}));
  });

  it("keeps a lighter shuffle with the other settings", () => {
    expect(shelemRules({ shuffle: "light" })).toEqual({
      strictMode: false,
      triplePenalty: true,
      shuffle: "light",
    });
    expect(shelemRules({ shuffle: "barely", strictMode: true })).toEqual({
      strictMode: true,
      triplePenalty: true,
      shuffle: "barely",
    });
  });

  it("refuses a level it does not know", () => {
    for (const shuffle of ["none", "cut", 3, true, null]) {
      expect(() => newMatch("s", { shuffle } as ShelemOptions)).toThrow(
        "shuffle must be one of",
      );
    }
  });

  it("shows the level to everyone, for the whole match", () => {
    const { state } = newMatch("shown", { shuffle: "barely" });
    for (const viewer of [0, 1, 2, 3, "spectator"] as Viewer[]) {
      expect(shelem.view(state, viewer).options.shuffle).toBe("barely");
    }
    expect(shelem.view(newMatch("shown").state, 0).options).toEqual({
      strictMode: false,
      triplePenalty: true,
    });
    // The next hand has the same level.
    const next = finishHand([125, 40], { options: state.options }).state;
    expect(next.handNumber).toBe(2);
    expect(next.options.shuffle).toBe("barely");
  });
});

describe("Shelem shuffle: the deal", () => {
  it("deals the same cards as before this option, with a full shuffle", () => {
    // These are the cards of this seed before the option was added.
    const before = {
      dealer: 3,
      hands: [
        "TD KS KD QC AD 9C AC 7D 5D AH TS 2C",
        "5C QS JC 7S 9H TC QH 3H 2D 9S KC 4S",
        "2H QD 6H 2S AS 6C 4D 5S 7H 6D 5H 4C",
        "9D 3C 6S 8D 7C 8S 4H 8C 8H JS 3S JH",
      ],
      widow: "KH JD TH 3D",
    };
    expect(cardsOf(newMatch("shuffle-golden").state)).toEqual(before);
    const asked = newMatch("shuffle-golden", { shuffle: "full" });
    expect(cardsOf(asked.state)).toEqual(before);
    expect(asked.state).toEqual(newMatch("shuffle-golden").state);
  });

  it.each(SHUFFLE_LEVELS)("deals every card once at level %s", (shuffle) => {
    for (let i = 0; i < 100; i++) {
      const { state, events } = newMatch(`cards-${i}`, { shuffle });
      expect(state.hands.map((hand) => hand.length)).toEqual([12, 12, 12, 12]);
      expect(state.widow).toHaveLength(4);
      expect(allCards(state).sort()).toEqual(standardDeck().sort());
      // The events of a deal are the same at every level, and show no card.
      expect(events).toEqual([
        { type: "handStarted", handNumber: 1, dealer: state.dealer },
        {
          type: "dealt",
          firstSeat: (state.dealer + 1) % 4,
          count: 12,
          widow: 4,
        },
      ]);
    }
  });

  it.each(SHUFFLE_LEVELS)(
    "deals the same cards for a seed at level %s",
    (shuffle) => {
      const deal = () => newMatch("repeat", { shuffle }).state;
      expect(deal()).toEqual(deal());
      expect(cardsOf(deal())).not.toEqual(
        cardsOf(newMatch("another", { shuffle }).state),
      );
    },
  );

  it.each(["light", "barely"] as const)(
    "puts every hand and the widow in a fixed order at level %s",
    (shuffle) => {
      // The order in which cards were dealt would say something about the
      // pack. So a hand is sorted, and its order tells nothing.
      for (let i = 0; i < 20; i++) {
        const { state } = newMatch(`order-${i}`, { shuffle });
        for (const hand of state.hands) expect(hand).toEqual(sortedCards(hand));
        expect(state.widow).toEqual(sortedCards(state.widow));
        const view = shelem.view(state, 2);
        expect(view.hand).toEqual(sortedCards(view.hand));
      }
      // The widow still goes to the end of the declarer's hand.
      const { state } = newMatch("order-widow", { shuffle });
      const first = state.turn!;
      const taken = bid(state, 100, "pass", "pass", "pass").state;
      expect(taken.hands[first]).toEqual([
        ...state.hands[first]!,
        ...state.widow,
      ]);
    },
  );

  it("deals other cards at each level, with the same dealer", () => {
    const [full, light, barely] = SHUFFLE_LEVELS.map(
      (shuffle) => newMatch("levels", { shuffle }).state,
    );
    expect(light!.dealer).toBe(full!.dealer);
    expect(barely!.dealer).toBe(full!.dealer);
    const deals = [full, light, barely].map((state) => state!.hands.join());
    expect(new Set(deals).size).toBe(3);
  });

  it.each(["light", "barely"] as const)(
    "deals again at level %s when the three seats after the dealer pass",
    (shuffle) => {
      const before = newMatch("redeal", { shuffle }).state;
      const { state } = bid(before, "pass", "pass", "pass");
      expect(state.redeals).toBe(1);
      expect(state.dealer).toBe(before.dealer);
      expect(allCards(state).sort()).toEqual(standardDeck().sort());
      expect(state.hands.join()).not.toBe(before.hands.join());
      // The same seed and calls give the same new cards.
      expect(bid(before, "pass", "pass", "pass").state).toEqual(state);
    },
  );

  it.each(["light", "barely"] as const)(
    "deals the next hand at level %s too",
    (shuffle) => {
      const options = shelemRules({ shuffle });
      const { state } = finishHand([125, 40], { options });
      expect(state.handNumber).toBe(2);
      expect(state.hands.map((hand) => hand.length)).toEqual([12, 12, 12, 12]);
      expect(allCards(state).sort()).toEqual(standardDeck().sort());
    },
  );
});

// Many first deals at each level. A place is counted from the seat that
// gets the first cards: 0 is the seat after the dealer, 3 is the dealer.
const DEALS = 20_000;

function tallyDeals(shuffle: ShuffleLevel) {
  const places = [newTally(), newTally(), newTally(), newTally()];
  const widow = { points: 0 };
  for (let i = 0; i < DEALS; i++) {
    const { state } = newMatch(`many-${i}`, { shuffle });
    for (let place = 0; place < 4; place++) {
      const hand = state.hands[(state.dealer + 1 + place) % 4]!;
      addHand(places[place]!, hand, shelemPointsIn(hand));
    }
    widow.points += shelemPointsIn(state.widow);
  }
  return { places, widow: widow.points / DEALS };
}

describe("Shelem shuffle: the hands of many deals", { timeout: 60_000 }, () => {
  const tallies = new Map<ShuffleLevel, ReturnType<typeof tallyDeals>>();
  const of = (shuffle: ShuffleLevel) => {
    if (!tallies.has(shuffle)) tallies.set(shuffle, tallyDeals(shuffle));
    return tallies.get(shuffle)!;
  };
  const all = (shuffle: ShuffleLevel) => ratesOf(sumOf(of(shuffle).places));

  it("has more long suits and more voids the less the cards are shuffled", () => {
    const [full, light, barely] = SHUFFLE_LEVELS.map(all);
    // About 13%, 20% and 31% of the hands have a suit of 6 or more.
    expect(full!.long).toBeGreaterThan(0.11);
    expect(full!.long).toBeLessThan(0.15);
    expect(light!.long).toBeGreaterThan(full!.long + 0.05);
    expect(barely!.long).toBeGreaterThan(light!.long + 0.08);
    // About 8%, 13% and 25% of the hands miss a suit.
    expect(light!.voids).toBeGreaterThan(full!.voids + 0.03);
    expect(barely!.voids).toBeGreaterThan(light!.voids + 0.08);
  });

  it.each(SHUFFLE_LEVELS)(
    "gives every place at the table the same kind of hands at level %s",
    (shuffle) => {
      const rates = of(shuffle).places.map(ratesOf);
      // With 20 000 hands for each place, chance alone moves a share by
      // about 0.3 points of a percent, and the points by about 0.1.
      expect(spread(rates.map((rate) => rate.long))).toBeLessThan(0.02);
      expect(spread(rates.map((rate) => rate.voids))).toBeLessThan(0.02);
      expect(spread(rates.map((rate) => rate.points))).toBeLessThan(0.5);
    },
  );

  it.each(SHUFFLE_LEVELS)(
    "gives both sides the same kind of hands at level %s",
    (shuffle) => {
      const places: HandTally[] = of(shuffle).places;
      const sides = [
        ratesOf(sumOf([places[0]!, places[2]!])),
        ratesOf(sumOf([places[1]!, places[3]!])),
      ];
      expect(spread(sides.map((side) => side.long))).toBeLessThan(0.015);
      expect(spread(sides.map((side) => side.voids))).toBeLessThan(0.015);
      expect(spread(sides.map((side) => side.points))).toBeLessThan(0.35);
    },
  );

  it.each(SHUFFLE_LEVELS)(
    "has the same points in hand and in the widow at level %s",
    (shuffle) => {
      // 100 points in 52 cards: 23.1 for a hand of 12, 7.7 for the widow.
      const { points } = all(shuffle);
      expect(points).toBeGreaterThan(22.95);
      expect(points).toBeLessThan(23.2);
      expect(of(shuffle).widow).toBeGreaterThan(7.4);
      expect(of(shuffle).widow).toBeLessThan(8);
    },
  );
});
