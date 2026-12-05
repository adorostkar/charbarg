import { describe, expect, it } from "vitest";
import {
  bestHand,
  bestOmahaHand,
  createRng,
  evaluateFive,
  makeCard,
  POKER_HAND_CATEGORIES,
  RANKS,
  seedRng,
  shuffle,
  standardDeck,
  SUITS,
  type Card,
  type PokerHandCategory,
} from "../../../src/index.ts";
import { compareValues, slowBest, slowFive, slowOmaha } from "./slow.ts";

/** "AS KS QS JS TS" gives the five cards. */
function cards(text: string): Card[] {
  return text.split(" ") as Card[];
}

function five(text: string) {
  return evaluateFive(cards(text));
}

describe("Poker hands: five cards", () => {
  const examples: [PokerHandCategory, string, string][] = [
    // category, the cards in any order, the cards in hand order
    ["straight-flush", "TS AS QS KS JS", "AS KS QS JS TS"],
    ["straight-flush", "6D 9D 7D 5D 8D", "9D 8D 7D 6D 5D"],
    ["four-of-a-kind", "9C KD 9D 9H 9S", "9C 9D 9H 9S KD"],
    ["full-house", "3C KD 3D KH 3S", "3C 3D 3S KD KH"],
    ["flush", "2H 9H KH 5H JH", "KH JH 9H 5H 2H"],
    ["straight", "9C KD QH JS TC", "KD QH JS TC 9C"],
    ["three-of-a-kind", "AC 7D 7H 2S 7S", "7D 7H 7S AC 2S"],
    ["two-pair", "4C JD 4H JS AC", "JD JS 4C 4H AC"],
    ["pair", "8C 2D 8H KS 5C", "8C 8H KS 5C 2D"],
    ["high-card", "8C 2D 9H KS 5C", "KS 9H 8C 5C 2D"],
  ];

  it.each(examples)("knows a %s: %s", (category, given, ordered) => {
    const hand = five(given);
    expect(hand.category).toBe(category);
    expect(hand.cards).toEqual(cards(ordered));
  });

  it("ranks the categories in the right order", () => {
    const scores = examples.map(([, given]) => five(given).score);
    // The examples go from strong to weak. The first two are one category.
    for (let i = 1; i < scores.length; i++) {
      expect(scores[i - 1]!, examples[i]![0]).toBeGreaterThan(scores[i]!);
    }
  });

  it("counts the ace as the low card of the straight ace to five", () => {
    const wheel = five("AC 2D 3H 4S 5C");
    expect(wheel.category).toBe("straight");
    expect(wheel.cards).toEqual(cards("5C 4S 3H 2D AC"));
    // It is the lowest straight: a six-high straight beats it.
    expect(five("2D 3H 4S 5C 6C").score).toBeGreaterThan(wheel.score);
    // But it still beats three of a kind.
    expect(wheel.score).toBeGreaterThan(five("AC AD AH KS QC").score);
  });

  it("knows the straight flush from ace to five", () => {
    const steelWheel = five("AH 2H 3H 4H 5H");
    expect(steelWheel.category).toBe("straight-flush");
    expect(steelWheel.cards).toEqual(cards("5H 4H 3H 2H AH"));
    expect(five("2H 3H 4H 5H 6H").score).toBeGreaterThan(steelWheel.score);
    expect(steelWheel.score).toBeGreaterThan(five("AC AD AH AS KC").score);
  });

  it("does not let a straight go around the ace", () => {
    expect(five("QC KD AH 2S 3C").category).toBe("high-card");
    expect(five("JC QC KC AC 2C").category).toBe("flush");
  });

  const stronger: [string, string, string][] = [
    // what decides, the stronger hand, the weaker hand
    ["the top card of a straight flush", "9D 8D 7D 6D 5D", "8C 7C 6C 5C 4C"],
    ["the rank of four of a kind", "9C 9D 9H 9S 2D", "8C 8D 8H 8S AD"],
    ["the kicker of four of a kind", "9C 9D 9H 9S KD", "9C 9D 9H 9S QD"],
    ["the three cards of a full house", "4C 4D 4S 2D 2H", "3C 3D 3S AD AH"],
    ["the pair of a full house", "4C 4D 4S 9D 9H", "4C 4D 4S 8D 8H"],
    ["the top card of a flush", "AH 7H 5H 3H 2H", "KH QH JH TH 8H"],
    ["the second card of a flush", "AH 9H 5H 3H 2H", "AD 8D 7D 6D 4D"],
    ["the last card of a flush", "AH 9H 5H 4H 3H", "AD 9D 5D 4D 2D"],
    ["the top card of a straight", "TC 9D 8H 7S 6C", "9D 8H 7S 6C 5C"],
    ["the rank of three of a kind", "8C 8D 8H 3S 2C", "7C 7D 7H AS KC"],
    ["the first kicker of three of a kind", "8C 8D 8H KS 2C", "8C 8D 8H QS JC"],
    ["the last kicker of three of a kind", "8C 8D 8H KS 3C", "8C 8D 8H KS 2C"],
    ["the high pair of two pair", "KC KD 2H 2S 3C", "QC QD JH JS AC"],
    ["the low pair of two pair", "KC KD 5H 5S 3C", "KC KD 4H 4S AC"],
    ["the kicker of two pair", "KC KD 5H 5S 9C", "KH KS 5C 5D 8C"],
    ["the rank of a pair", "9C 9D 4H 3S 2C", "8C 8D AH KS QC"],
    ["the first kicker of a pair", "9C 9D AH 3S 2C", "9H 9S KH QS JC"],
    ["the second kicker of a pair", "9C 9D AH 8S 2C", "9H 9S AC 7S 6C"],
    ["the last kicker of a pair", "9C 9D AH 8S 3C", "9H 9S AC 8D 2C"],
    ["the top card of a high card hand", "AC 6D 5H 4S 2C", "KC QD JH TS 8C"],
    ["the last card of a high card hand", "AC KD 9H 5S 3C", "AD KH 9S 5C 2C"],
  ];

  it.each(stronger)("lets %s decide", (_, strong, weak) => {
    expect(five(strong).score).toBeGreaterThan(five(weak).score);
  });

  const ties: [string, string][] = [
    ["AS KS QS JS TS", "AH KH QH JH TH"],
    ["9C 9D 9H 9S KD", "9C 9D 9H 9S KH"],
    ["KH JH 9H 5H 2H", "KD JD 9D 5D 2D"],
    ["TC 9D 8H 7S 6C", "TD 9H 8S 7C 6D"],
    ["5C 4D 3H 2S AC", "5D 4H 3S 2C AD"],
    ["KC KD 5H 5S 9C", "KH KS 5C 5D 9D"],
    ["9C 9D AH 8S 3C", "9H 9S AC 8D 3D"],
    ["AC KD 9H 5S 3C", "AD KH 9S 5C 3D"],
  ];

  it.each(ties)("ties %s with %s: suits never decide", (a, b) => {
    expect(five(a).score).toBe(five(b).score);
  });

  it("needs exactly five cards", () => {
    expect(() => evaluateFive(cards("AS KS QS JS"))).toThrow("5 cards");
    expect(() => evaluateFive(cards("AS KS QS JS TS 9S"))).toThrow("5 cards");
  });

  it("agrees with the slow evaluator on every hand there can be", () => {
    // The suits matter only for a flush. So every hand is one of: five
    // ranks (no rank more than four times) that are not all one suit, or
    // five different ranks of one suit.
    const hands: Card[][] = [];
    const build = (start: number, ranks: number[]) => {
      if (ranks.length === 5) {
        const counts = new Map<number, number>();
        const hand = ranks.map((rank) => {
          const seen = counts.get(rank) ?? 0;
          counts.set(rank, seen + 1);
          return makeCard(RANKS[rank]!, SUITS[seen]!);
        });
        if (Math.max(...counts.values()) > 4) return;
        // With no rank twice, all five would be clubs. Change one suit.
        if (counts.size === 5) {
          hands.push([...hand]);
          hand[4] = makeCard(RANKS[ranks[4]!]!, "D");
        }
        hands.push(hand);
        return;
      }
      for (let rank = start; rank < RANKS.length; rank++) {
        build(rank, [...ranks, rank]);
      }
    };
    build(0, []);
    // The well-known number of different poker hand values.
    expect(hands).toHaveLength(7462);

    // The order of the five cards must not matter.
    const rng = createRng(seedRng("card order"));
    const rated = hands
      .map((hand) => shuffle(hand, rng))
      .map((hand) => ({ fast: evaluateFive(hand), slow: slowFive(hand) }))
      .sort((a, b) => compareValues(a.slow, b.slow));
    rated.forEach(({ fast, slow }, i) => {
      expect(fast.category).toBe(POKER_HAND_CATEGORIES[slow[0]!]);
      // No two of these hands tie, so the scores must rise all the way.
      if (i > 0) expect(fast.score).toBeGreaterThan(rated[i - 1]!.fast.score);
    });
  });
});

describe("Poker hands: the best five of seven", () => {
  it("finds the best five cards", () => {
    const hand = bestHand(cards("AS 7D KS 2C QS JS TS"));
    expect(hand.category).toBe("straight-flush");
    expect(hand.cards).toEqual(cards("AS KS QS JS TS"));
  });

  it("may use both hole cards, one, or none", () => {
    const board = cards("AS KD QH JC 3S");
    expect(bestHand([...cards("TS 9S"), ...board]).category).toBe("straight");
    // A board of a straight plays for a player with nothing better.
    const straightBoard = cards("AS KD QH JC TS");
    const a = bestHand([...cards("2C 3D"), ...straightBoard]);
    const b = bestHand([...cards("AC AD"), ...straightBoard]);
    expect(a.category).toBe("straight");
    expect(a.score).toBe(b.score);
  });

  it("picks the best kickers out of seven cards", () => {
    const board = cards("9C 9D 5H 4S 2C");
    const aceKing = bestHand([...cards("AH KS"), ...board]);
    const aceQueen = bestHand([...cards("AD QS"), ...board]);
    expect(aceKing.cards).toEqual(cards("9C 9D AH KS 5H"));
    expect(aceKing.score).toBeGreaterThan(aceQueen.score);
    // The second hole card does not play when the board has better cards.
    const highBoard = cards("9C 9D KH QS JC");
    expect(bestHand([...cards("AH 3S"), ...highBoard]).score).toBe(
      bestHand([...cards("AD 2S"), ...highBoard]).score,
    );
  });

  it("takes the best full house when two are possible", () => {
    const hand = bestHand(cards("KC KD KH 7S 7C 2D 2H"));
    expect(hand.category).toBe("full-house");
    expect(hand.cards).toEqual(cards("KC KD KH 7C 7S"));
  });

  it("takes the higher three of a kind as the set of a full house", () => {
    const hand = bestHand(cards("KC KD KH 7S 7C 7D 2H"));
    expect(hand.category).toBe("full-house");
    expect(hand.cards.slice(0, 3)).toEqual(cards("KC KD KH"));
  });

  it("needs at least five cards", () => {
    expect(() => bestHand(cards("AS KS QS JS"))).toThrow("5 cards");
  });

  it("agrees with the slow evaluator on many random hands", () => {
    const rng = createRng(seedRng("poker hands"));
    for (let i = 0; i < 4000; i++) {
      // Two players with two hole cards each, and five cards on the board.
      const deck = shuffle(standardDeck(), rng);
      const board = deck.slice(4, 9);
      const [a, b] = [deck.slice(0, 2), deck.slice(2, 4)].map((hole) => ({
        fast: bestHand([...hole, ...board]),
        slow: slowBest([...hole, ...board]),
      }));
      const label = deck.slice(0, 9).join(" ");
      expect(evaluateFive(a!.fast.cards).score, label).toBe(a!.fast.score);
      expect(compareValues(slowFive(a!.fast.cards), a!.slow), label).toBe(0);
      expect(Math.sign(a!.fast.score - b!.fast.score), label).toBe(
        Math.sign(compareValues(a!.slow, b!.slow)),
      );
    }
  });
});

describe("Poker hands: Omaha", () => {
  function omaha(hole: string, board: string) {
    return bestOmahaHand(cards(hole), cards(board));
  }

  it("uses two hole cards and three board cards", () => {
    const hand = omaha("AS KS 7D 2C", "QS JS TS 4D 3H");
    expect(hand.category).toBe("straight-flush");
    expect(hand.cards).toEqual(cards("AS KS QS JS TS"));
  });

  it("makes no flush with only one hole card of the suit", () => {
    // Four spades on the board, but only one spade in the hand.
    const hand = omaha("AS AD 7C 6C", "KS QS 9S 8S 2C");
    expect(hand.category).toBe("pair");
    expect(hand.cards).toEqual(cards("AD AS KS QS 9S"));
    // Two small spades in the hand do make a flush.
    expect(omaha("3S 4S 5D 6D", "KS QS 9S 8S 2C").category).toBe("flush");
  });

  it("makes no straight with only one hole card of it", () => {
    const hand = omaha("TD 2C 2H 7S", "AS KD QH JC 4H");
    expect(hand.category).toBe("pair");
  });

  it("cannot play the board", () => {
    // The board is a straight, but a hand must use two hole cards.
    const hand = omaha("2C 3D 4H 5S", "AS KD QH JC TS");
    expect(hand.category).toBe("high-card");
    expect(hand.cards).toEqual(cards("AS KD QH 5S 4H"));
  });

  it("cannot use three or four hole cards", () => {
    // Four aces in the hand are only a pair of aces.
    const hand = omaha("AS AD AH AC", "KD QH 7C 4H 2S");
    expect(hand.category).toBe("pair");
    // Three of a suit in the hand and two on the board are no flush.
    expect(omaha("AS KS QS 2D", "JS 9S 7C 4H 3D").category).toBe("high-card");
  });

  it("makes a full house only with two hole cards", () => {
    // Three kings on the board. One king in the hand makes four of a
    // kind in Hold'em, but here the second hole card must play too.
    const quads = omaha("KS 7D 6C 2H", "KD KH KC 9S 3D");
    expect(quads.category).toBe("four-of-a-kind");
    expect(quads.cards).toEqual(cards("KC KD KH KS 7D"));
    // A pair in the hand with the three kings is a full house.
    const full = omaha("9D 9C 6C 2H", "KD KH KC 8S 3D");
    expect(full.category).toBe("full-house");
    expect(full.cards).toEqual(cards("KC KD KH 9C 9D"));
    // With no pair in the hand, three kings on the board stay three kings.
    expect(omaha("AD QC 6C 2H", "KD KH KC 8S 3D").category).toBe(
      "three-of-a-kind",
    );
  });

  it("works on the flop and on the turn too", () => {
    expect(omaha("AS AD 7C 6C", "AH 7D 2C").category).toBe("three-of-a-kind");
    expect(omaha("AS AD 7C 6C", "AH 7D 2C 7S").category).toBe("full-house");
  });

  it("needs four hole cards and three to five board cards", () => {
    expect(() => omaha("AS AD", "KS QS 9S 8S 2C")).toThrow("4 hole cards");
    expect(() => omaha("AS AD 7C 6C", "KS QS")).toThrow("3 to 5 board");
  });

  it("agrees with the slow evaluator on many random hands", () => {
    const rng = createRng(seedRng("omaha hands"));
    for (let i = 0; i < 3000; i++) {
      const deck = shuffle(standardDeck(), rng);
      // The board has three, four or five cards.
      const board = deck.slice(8, 11 + (i % 3));
      const [a, b] = [deck.slice(0, 4), deck.slice(4, 8)].map((hole) => ({
        hole,
        fast: bestOmahaHand(hole, board),
        slow: slowOmaha(hole, board),
      }));
      const label = deck.slice(0, 13).join(" ");
      expect(compareValues(slowFive(a!.fast.cards), a!.slow), label).toBe(0);
      expect(Math.sign(a!.fast.score - b!.fast.score), label).toBe(
        Math.sign(compareValues(a!.slow, b!.slow)),
      );
      // The five cards are two from the hand and three from the board.
      const fromHole = a!.fast.cards.filter((card) => a!.hole.includes(card));
      expect(fromHole, label).toHaveLength(2);
      expect(
        a!.fast.cards.filter((card) => board.includes(card)),
        label,
      ).toHaveLength(3);
    }
  });
});
