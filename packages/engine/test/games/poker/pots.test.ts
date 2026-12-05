import { describe, expect, it } from "vitest";
import {
  awardPots,
  buildPots,
  createRng,
  seedRng,
  splitPot,
  uncalledBet,
  type PokerPot,
  type PotEntry,
  type PotShare,
} from "../../../src/index.ts";

/**
 * One number per seat: the chips the seat put in. A negative number is a
 * seat that folded after it put in that many chips.
 */
function entries(...chips: number[]): PotEntry[] {
  return chips.map((amount, seat) => ({
    seat,
    committed: Math.abs(amount),
    folded: amount < 0,
  }));
}

describe("Poker pots: main pot and side pots", () => {
  const cases: [string, number[], PokerPot[]][] = [
    [
      "one pot when nobody is all-in for less",
      [100, 100, 100],
      [{ amount: 300, eligible: [0, 1, 2] }],
    ],
    [
      "a side pot above one short all-in",
      [40, 100, 100],
      [
        { amount: 120, eligible: [0, 1, 2] },
        { amount: 120, eligible: [1, 2] },
      ],
    ],
    [
      "one more side pot for each all-in of another size",
      [10, 30, 70, 150, 150],
      [
        { amount: 50, eligible: [0, 1, 2, 3, 4] },
        { amount: 80, eligible: [1, 2, 3, 4] },
        { amount: 120, eligible: [2, 3, 4] },
        { amount: 160, eligible: [3, 4] },
      ],
    ],
    [
      "one level for two all-ins of the same size",
      [50, 50, 200, 200],
      [
        { amount: 200, eligible: [0, 1, 2, 3] },
        { amount: 300, eligible: [2, 3] },
      ],
    ],
    [
      "the chips of a folded seat stay in, but it cannot win",
      [100, -60, 100],
      [{ amount: 260, eligible: [0, 2] }],
    ],
    [
      "the chips of a folded seat are spread over the pots they reach",
      [40, -70, 100, 100],
      [
        { amount: 160, eligible: [0, 2, 3] },
        { amount: 150, eligible: [2, 3] },
      ],
    ],
    [
      "a folded seat makes no level of its own",
      [-30, 100, 100, -5],
      [{ amount: 235, eligible: [1, 2] }],
    ],
    [
      "a side pot that only one seat can win",
      [40, 100, -100],
      [
        { amount: 120, eligible: [0, 1] },
        { amount: 120, eligible: [1] },
      ],
    ],
    [
      "no chips above the top level get lost",
      [40, -100, 60],
      [
        { amount: 120, eligible: [0, 2] },
        { amount: 80, eligible: [2] },
      ],
    ],
    [
      "one pot when all but one seat folded",
      [-10, -20, 50],
      [{ amount: 80, eligible: [2] }],
    ],
    ["no pot when nobody put in a chip", [0, 0], []],
    [
      "a seat that put in nothing is in no pot",
      [0, 20, 20],
      [{ amount: 40, eligible: [1, 2] }],
    ],
  ];

  it.each(cases)("makes %s", (_, chips, pots) => {
    expect(buildPots(entries(...chips))).toEqual(pots);
  });

  it("keeps every chip, and each side pot has fewer seats", () => {
    const rng = createRng(seedRng("pots"));
    for (let i = 0; i < 500; i++) {
      const seats = 2 + rng.int(8);
      const list = Array.from({ length: seats }, (_, seat) => ({
        seat,
        committed: rng.int(4) === 0 ? 0 : rng.int(40) * 5,
        folded: seat > 0 && rng.int(3) === 0,
      }));
      const pots = buildPots(list);
      const total = list.reduce((sum, entry) => sum + entry.committed, 0);
      const live = list.filter((entry) => !entry.folded && entry.committed > 0);
      expect(pots.reduce((sum, pot) => sum + pot.amount, 0)).toBe(
        live.length > 0 ? total : 0,
      );
      pots.forEach((pot, n) => {
        expect(pot.amount).toBeGreaterThan(0);
        expect(pot.eligible.length).toBeGreaterThan(0);
        if (n > 0) {
          const before = pots[n - 1]!.eligible;
          expect(pot.eligible.length).toBeLessThan(before.length);
          expect(before).toEqual(expect.arrayContaining(pot.eligible));
        }
      });
      // Every seat that is still in can win the main pot.
      if (pots[0]) expect(pots[0].eligible).toEqual(live.map((e) => e.seat));
    }
  });
});

describe("Poker pots: uncalled bets", () => {
  const cases: [string, number[], PotShare | null][] = [
    ["nothing when the top bet is called", [100, 100, 40], null],
    [
      "the part above the next highest seat",
      [300, 100, 40],
      {
        seat: 0,
        amount: 200,
      },
    ],
    [
      "the part above a seat that folded",
      [50, -120, 400],
      {
        seat: 2,
        amount: 280,
      },
    ],
    ["the part above a short all-in", [100, 60], { seat: 0, amount: 40 }],
    ["all of a bet that nobody answered", [0, 80, 0], { seat: 1, amount: 80 }],
    ["nothing when nobody bet", [0, 0, 0], null],
  ];

  it.each(cases)("gives back %s", (_, chips, expected) => {
    expect(uncalledBet(entries(...chips))).toEqual(expected);
  });
});

describe("Poker pots: sharing a pot", () => {
  // The seats after the button, in play order. The button is seat 1.
  const order = [2, 3, 0, 1];

  const cases: [string, number, number[], PotShare[]][] = [
    ["all to one winner", 75, [3], [{ seat: 3, amount: 75 }]],
    [
      "an even split",
      80,
      [0, 3],
      [
        { seat: 3, amount: 40 },
        { seat: 0, amount: 40 },
      ],
    ],
    [
      "the odd chip to the first winner after the button",
      81,
      [0, 3],
      [
        { seat: 3, amount: 41 },
        { seat: 0, amount: 40 },
      ],
    ],
    [
      "the odd chip to the button last of all",
      81,
      [1, 0],
      [
        { seat: 0, amount: 41 },
        { seat: 1, amount: 40 },
      ],
    ],
    [
      "two odd chips to the first two winners",
      200,
      [0, 1, 2],
      [
        { seat: 2, amount: 67 },
        { seat: 0, amount: 67 },
        { seat: 1, amount: 66 },
      ],
    ],
    [
      "a pot smaller than the number of winners",
      1,
      [2, 3],
      [
        { seat: 2, amount: 1 },
        { seat: 3, amount: 0 },
      ],
    ],
  ];

  it.each(cases)("gives %s", (_, amount, winners, shares) => {
    expect(splitPot(amount, winners, order)).toEqual(shares);
  });

  it("needs a winner", () => {
    expect(() => splitPot(10, [], order)).toThrow("winner");
  });
});

describe("Poker pots: who wins which pot", () => {
  const order = [1, 2, 3, 0];

  /** The total each seat wins, by seat number. */
  function winnings(chips: number[], scores: number[]) {
    const won = chips.map(() => 0);
    const pots = awardPots(
      buildPots(entries(...chips)),
      (seat) => scores[seat]!,
      order,
    );
    for (const pot of pots) {
      for (const { seat, amount } of pot.winners) won[seat]! += amount;
    }
    return won;
  }

  const cases: [string, number[], number[], number[]][] = [
    // name, chips put in, hand scores, chips won
    ["the best hand wins it all", [100, 100, 100], [3, 9, 5], [0, 300, 0]],
    [
      "a short all-in wins only the main pot",
      [40, 100, 100],
      [9, 5, 3],
      [120, 120, 0],
    ],
    [
      "the best hand of a side pot need not be the best hand of all",
      [10, 30, 70, 150],
      [9, 7, 5, 3],
      [40, 60, 80, 80],
    ],
    [
      "a big stack with the best hand wins every pot",
      [10, 30, 70, 150],
      [3, 5, 7, 9],
      [0, 0, 0, 260],
    ],
    [
      "equal hands split the main pot",
      [100, 100, 100],
      [7, 7, 2],
      [150, 150, 0],
    ],
    [
      "a split main pot and a side pot for one of them",
      [40, 100, 100],
      [7, 7, 2],
      [60, 180, 0],
    ],
    [
      "a split side pot, and the main pot for the short stack",
      [40, 100, 100],
      [9, 4, 4],
      [120, 60, 60],
    ],
    [
      "a split side pot with an odd chip",
      [40, 75, 75, -45],
      [9, 4, 4, 0],
      // Main pot 160. Side pot 75: seat 1 comes first after the button.
      [160, 38, 37, 0],
    ],
    [
      "the odd chip of each pot on its own",
      [25, 60, 60, -6],
      [4, 4, 4, 0],
      // Main pot 81: 27 each. Side pot 70: 35 each.
      [27, 62, 62, 0],
    ],
    [
      "the odd chip goes to the first winner after the button",
      [50, 50, -1, 50],
      [6, 6, 0, 6],
      // 151 chips for seats 1, 3 and 0, in that order after the button.
      [50, 51, 0, 50],
    ],
    [
      "three all-ins that all tie",
      [10, 20, 30],
      [5, 5, 5],
      // 30 for all, 20 for seats 1 and 2, 10 for seat 2.
      [10, 20, 30],
    ],
    [
      "a seat that folded wins nothing, even with the best hand",
      [100, -100, 100],
      [3, 9, 5],
      [0, 0, 300],
    ],
  ];

  it.each(cases)("%s", (_, chips, scores, won) => {
    expect(winnings(chips, scores)).toEqual(won);
  });

  it("names the winners of each pot", () => {
    const pots = awardPots(
      buildPots(entries(40, 100, 100)),
      (seat) => [9, 4, 4][seat]!,
      order,
    );
    expect(pots).toEqual([
      {
        amount: 120,
        eligible: [0, 1, 2],
        winners: [{ seat: 0, amount: 120 }],
      },
      {
        amount: 120,
        eligible: [1, 2],
        winners: [
          { seat: 1, amount: 60 },
          { seat: 2, amount: 60 },
        ],
      },
    ]);
  });
});
