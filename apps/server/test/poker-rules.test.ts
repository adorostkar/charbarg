import { describe, expect, it } from "vitest";
import {
  amongPeople,
  fewestPayments,
  type Owed,
  pokerCounts,
  pokerLines,
  pokerMoney,
  type PokerStay,
  shareOut,
} from "../src/records/rules.ts";

/**
 * Stays in short: "Ali 100>165" is one stay of Ali, who bought in for
 * 100 and left with 165. A name may come more than once. Bots are not
 * written down: they have no stays. What they won or lost is what is
 * missing for the people to add up to zero.
 */
const stays = (texts: string[]): PokerStay[] =>
  texts.map((text) => {
    const [userId, boughtIn, leftWith] = text.split(/[ >]/);
    return {
      userId: userId!,
      boughtIn: Number(boughtIn),
      leftWith: Number(leftWith),
    };
  });
/** "Sara>Ali 65": Sara owes Ali 65. */
const short = (lines: Owed[]) =>
  lines.map((line) => `${line.from}>${line.to} ${line.amount}`).sort();
const asObject = (map: Map<string, number>) => Object.fromEntries(map);
/** People with what each gets (above 0) or pays (below 0). */
const amounts = (numbers: Record<string, number>) =>
  new Map(Object.entries(numbers));

interface Case {
  name: string;
  stays: string[];
  /** What each person won or lost at the table. */
  money: Record<string, number>;
  /** What each person gets or pays among the people. */
  settled: Record<string, number>;
  lines: string[];
}

const cases: Case[] = [
  {
    name: "two people: the loser owes the winner",
    stays: ["Ali 100>165", "Sara 100>35"],
    money: { Ali: 65, Sara: -65 },
    settled: { Ali: 65, Sara: -65 },
    lines: ["Sara>Ali 65"],
  },
  {
    name: "three people, one winner",
    stays: ["Ali 100>200", "Sara 100>70", "Omid 100>30"],
    money: { Ali: 100, Sara: -30, Omid: -70 },
    settled: { Ali: 100, Sara: -30, Omid: -70 },
    lines: ["Omid>Ali 70", "Sara>Ali 30"],
  },
  {
    name: "three people, one loser",
    stays: ["Ali 100>160", "Sara 100>140", "Omid 100>0"],
    money: { Ali: 60, Sara: 40, Omid: -100 },
    settled: { Ali: 60, Sara: 40, Omid: -100 },
    lines: ["Omid>Ali 60", "Omid>Sara 40"],
  },
  {
    name: "three people: the largest loser pays the largest winner first",
    stays: ["Ali 100>190", "Sara 100>110", "Omid 100>40", "Mina 100>60"],
    money: { Ali: 90, Sara: 10, Omid: -60, Mina: -40 },
    settled: { Ali: 90, Sara: 10, Omid: -60, Mina: -40 },
    // Omid pays Ali 60. Then Mina pays Ali the 30 he still gets, and
    // Sara the rest.
    lines: ["Mina>Ali 30", "Mina>Sara 10", "Omid>Ali 60"],
  },
  {
    name: "two pairs that are even by themselves: two payments, not three",
    stays: ["Ali 100>150", "Sara 100>50", "Omid 100>130", "Mina 100>70"],
    money: { Ali: 50, Sara: -50, Omid: 30, Mina: -30 },
    settled: { Ali: 50, Sara: -50, Omid: 30, Mina: -30 },
    lines: ["Mina>Omid 30", "Sara>Ali 50"],
  },
  {
    name: "largest-pays-largest alone would need five payments here: four",
    stays: [
      "Ali 100>90",
      "Babak 100>96",
      "Cyrus 100>97",
      "Dara 100>107",
      "Elham 100>106",
      "Farah 100>104",
    ],
    money: { Ali: -10, Babak: -4, Cyrus: -3, Dara: 7, Elham: 6, Farah: 4 },
    settled: { Ali: -10, Babak: -4, Cyrus: -3, Dara: 7, Elham: 6, Farah: 4 },
    // Babak and Farah are even with each other. The other four need
    // three payments.
    lines: ["Ali>Dara 7", "Ali>Elham 3", "Babak>Farah 4", "Cyrus>Elham 3"],
  },
  {
    name: "a person with several stays: they count together",
    stays: ["Ali 100>0", "Sara 100>50", "Ali 100>250"],
    money: { Ali: 50, Sara: -50 },
    settled: { Ali: 50, Sara: -50 },
    lines: ["Sara>Ali 50"],
  },
  {
    name: "a person whose stays cancel out is in no payment",
    stays: ["Ali 100>150", "Sara 100>120", "Omid 100>80", "Ali 100>50"],
    money: { Ali: 0, Sara: 20, Omid: -20 },
    settled: { Ali: 0, Sara: 20, Omid: -20 },
    lines: ["Omid>Sara 20"],
  },
  {
    name: "a guest is a person like any other",
    stays: ["Ali 100>40", "guest-nima 100>160"],
    money: { Ali: -60, "guest-nima": 60 },
    settled: { Ali: -60, "guest-nima": 60 },
    lines: ["Ali>guest-nima 60"],
  },
  {
    // The bots are up 40. The people lost 100 and won 60.
    name: "a bot that won: the winner gets all, the losers pay less",
    stays: ["Ali 100>160", "Sara 100>20", "Omid 100>80"],
    money: { Ali: 60, Sara: -80, Omid: -20 },
    // The 60 that move are paid 80 to 20: 48 and 12.
    settled: { Ali: 60, Sara: -48, Omid: -12 },
    lines: ["Omid>Ali 12", "Sara>Ali 48"],
  },
  {
    // The bots are down 60. The people won 120 and lost 60.
    name: "a bot that lost: the loser pays all, the winners get less",
    stays: ["Ali 100>190", "Sara 100>130", "Omid 100>40"],
    money: { Ali: 90, Sara: 30, Omid: -60 },
    // The 60 that move are shared 90 to 30: 45 and 15.
    settled: { Ali: 45, Sara: 15, Omid: -60 },
    lines: ["Omid>Ali 45", "Omid>Sara 15"],
  },
  {
    name: "one person who won from bots only: nobody owes anything",
    stays: ["Ali 100>600"],
    money: { Ali: 500 },
    settled: { Ali: 0 },
    lines: [],
  },
  {
    name: "everyone lost to the bots: nobody owes anything",
    stays: ["Ali 100>50", "Sara 100>70"],
    money: { Ali: -50, Sara: -30 },
    settled: { Ali: 0, Sara: 0 },
    lines: [],
  },
  {
    name: "everyone won from the bots: nobody owes anything",
    stays: ["Ali 100>150", "Sara 100>170"],
    money: { Ali: 50, Sara: 70 },
    settled: { Ali: 0, Sara: 0 },
    lines: [],
  },
  {
    name: "play chips: every stay is worth nothing",
    stays: ["Ali 0>0", "Sara 0>0", "Ali 0>0"],
    money: { Ali: 0, Sara: 0 },
    settled: { Ali: 0, Sara: 0 },
    lines: [],
  },
  {
    name: "nobody played",
    stays: [],
    money: {},
    settled: {},
    lines: [],
  },
  {
    // The bots are up 200. The 100 of Ali come from three losers of the
    // same size: 33 each, and one unit is left over.
    name: "remainders: the unit left over goes to the smaller id",
    stays: ["Ali 100>200", "Sara 100>0", "Omid 100>0", "Mina 100>0"],
    money: { Ali: 100, Sara: -100, Omid: -100, Mina: -100 },
    settled: { Ali: 100, Sara: -33, Omid: -33, Mina: -34 },
    lines: ["Mina>Ali 34", "Omid>Ali 33", "Sara>Ali 33"],
  },
  {
    // The bots are down 1. The 2 of Omid are shared 2 to 1: 1.33 and
    // 0.67. Rounded down that is 1 and 0. Sara lost more by the
    // rounding, so she gets the unit that is left.
    name: "remainders: the unit left over goes to who lost most by rounding",
    stays: ["Ali 10>12", "Sara 10>11", "Omid 10>8"],
    money: { Ali: 2, Sara: 1, Omid: -2 },
    settled: { Ali: 1, Sara: 1, Omid: -2 },
    lines: ["Omid>Ali 1", "Omid>Sara 1"],
  },
  {
    // The bots are up 10. The losers pay 5 by 7, 5 and 3: 2.33, 1.67
    // and 1. Rounded down: 2, 1, 1. One unit is left, for Sara.
    name: "remainders: nobody pays more than they lost",
    stays: ["Ali 10>15", "Omid 10>3", "Sara 10>5", "Mina 10>7"],
    money: { Ali: 5, Omid: -7, Sara: -5, Mina: -3 },
    settled: { Ali: 5, Omid: -2, Sara: -2, Mina: -1 },
    lines: ["Mina>Ali 1", "Omid>Ali 2", "Sara>Ali 2"],
  },
];

/**
 * The most groups that people can be split into so that each group adds
 * up to zero. It tries every way, to check `fewestPayments` against. A
 * group of `n` needs `n - 1` payments, so the fewest payments of all is
 * the number of people minus this.
 */
function mostEvenGroups(sizes: number[]): number {
  if (sizes.length === 0) return 0;
  const [first, ...rest] = sizes;
  let best = 0;
  // Every set of the others that makes a group with the first one.
  for (let set = 0; set < 1 << rest.length; set++) {
    const inGroup = rest.filter((_, i) => set & (1 << i));
    if (inGroup.reduce((sum, size) => sum + size, first!) !== 0) continue;
    const others = rest.filter((_, i) => !(set & (1 << i)));
    best = Math.max(best, 1 + mostEvenGroups(others));
  }
  return best;
}

/** What must hold for the lines of any poker table. */
function checkTable(input: PokerStay[]): Owed[] {
  const money = pokerMoney(input);
  const settled = amongPeople(money);
  const lines = pokerLines(input);

  const sum = (list: number[]) => list.reduce((all, one) => all + one, 0);
  /** All gains of the people, and all their losses, both above zero. */
  const won = sum([...money.values()].filter((m) => m > 0));
  const lost = sum([...money.values()].filter((m) => m < 0).map((m) => 0 - m));
  const moves = Math.min(won, lost);

  // What the people get and pay among themselves adds up to zero, and
  // it is the smaller of all gains and all losses.
  expect(sum([...settled.values()])).toBe(0);
  expect(sum([...settled.values()].filter((s) => s > 0))).toBe(moves);
  for (const [id, mine] of money) {
    const part = settled.get(id)!;
    // Nobody gets more than they won or pays more than they lost, and
    // no winner pays and no loser gets.
    expect(Math.abs(part)).toBeLessThanOrEqual(Math.abs(mine));
    expect(part * mine).toBeGreaterThanOrEqual(0);
    // With no bots in it, everyone gets or pays all of their own money.
    if (won === lost) expect(part).toBe(mine);
    // The side that is not cut gets or pays in full.
    if (mine > 0 && won <= lost) expect(part).toBe(mine);
    if (mine < 0 && won >= lost) expect(part).toBe(mine);
    // A share is at most one unit away from the exact share.
    if (mine !== 0 && moves > 0) {
      const exact = (mine * moves) / (mine > 0 ? won : lost);
      expect(Math.abs(part - exact)).toBeLessThan(1);
    }
  }

  // The lines: whole amounts above zero, from a loser to a winner,
  for (const line of lines) {
    expect(Number.isSafeInteger(line.amount)).toBe(true);
    expect(line.amount).toBeGreaterThan(0);
    expect(money.get(line.from)!).toBeLessThan(0);
    expect(money.get(line.to)!).toBeGreaterThan(0);
  }
  // no two between the same two people,
  const pairs = lines.map((line) => [line.from, line.to].sort().join(">"));
  expect(new Set(pairs).size).toBe(pairs.length);
  // and they give each person exactly what they get or pay.
  for (const [id, part] of settled) {
    const fromLines = lines.reduce(
      (all, line) =>
        all +
        (line.to === id ? line.amount : 0) -
        (line.from === id ? line.amount : 0),
      0,
    );
    expect(fromLines).toBe(part);
  }
  return lines;
}

describe("the rules for a poker table", () => {
  it.each(cases)("$name", (one) => {
    const input = stays(one.stays);
    expect(asObject(pokerMoney(input))).toEqual(one.money);
    expect(asObject(amongPeople(pokerMoney(input)))).toEqual(one.settled);
    expect(short(checkTable(input))).toEqual(one.lines);
    const lines = pokerLines(input);
    // The order of the stays does not matter.
    expect(short(pokerLines([...input].reverse()))).toEqual(short(lines));
  });

  it("counts a table only if its chips are money", () => {
    expect(pokerCounts(100)).toBe(true);
    expect(pokerCounts(1)).toBe(true);
    // Play chips, and a table from before chips had a worth.
    expect(pokerCounts(0)).toBe(false);
    expect(pokerCounts(null)).toBe(false);
  });

  it.each([
    { name: "nothing to share", total: 0, sizes: [5, 3], shares: [0, 0] },
    { name: "all of it", total: 8, sizes: [5, 3], shares: [5, 3] },
    { name: "half, with no rest", total: 4, sizes: [6, 2], shares: [3, 1] },
    { name: "one alone", total: 7, sizes: [9], shares: [7] },
    // 3.33 each: the first two by id get the two units left over.
    { name: "equal sizes", total: 10, sizes: [4, 4, 4], shares: [4, 3, 3] },
    // 1.67, 1.67, 0.67 and 1: the last unit goes to the larger size.
    { name: "a tie", total: 5, sizes: [5, 5, 2, 3], shares: [2, 2, 0, 1] },
    { name: "a size of zero", total: 3, sizes: [0, 4], shares: [0, 3] },
    { name: "nobody", total: 0, sizes: [], shares: [] },
    {
      // Too large for a plain number when multiplied.
      name: "very large amounts",
      total: 6_000_000_000_000,
      sizes: [7_000_000_000_001, 5_000_000_000_000],
      shares: [3_500_000_000_000, 2_500_000_000_000],
    },
  ])("shares out: $name", ({ total, sizes, shares }) => {
    const parts = sizes.map((size, index) => ({ id: `p${index}`, size }));
    const made = shareOut(total, parts);
    expect(parts.map((part) => made.get(part.id))).toEqual(shares);
    expect([...made.values()].reduce((sum, one) => sum + one, 0)).toBe(total);
    // The same shares when the people come in another order.
    const again = shareOut(total, [...parts].reverse());
    expect(parts.map((part) => again.get(part.id))).toEqual(shares);
  });

  it("refuses to share out more than there is, or to settle what does not add up", () => {
    expect(() => shareOut(9, [{ id: "a", size: 8 }])).toThrow();
    expect(() => shareOut(-1, [{ id: "a", size: 8 }])).toThrow();
    expect(() => fewestPayments(amounts({ Ali: 5, Sara: -4 }))).toThrow();
  });

  it("holds for many tables, and never needs more payments than the fewest", () => {
    // A fixed row of numbers that looks random: the same tables every run.
    let seed = 20261205;
    const random = (below: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor((seed / 2 ** 32) * below);
    };
    for (let table = 0; table < 600; table++) {
      const people = 1 + random(7);
      // Small amounts make many ties and many groups that are even.
      const most = [3, 10, 50, 1000, 2_000_000_000][random(5)]!;
      const input: PokerStay[] = [];
      let total = 0;
      for (let person = 0; person < people; person++) {
        for (let stay = 0; stay <= random(3); stay++) {
          const boughtIn = most;
          // Most tables have no bots: the last person takes what is left.
          const last = person === people - 1 && stay === 0;
          const leftWith =
            last && table % 3 !== 0
              ? Math.max(0, boughtIn - total)
              : random(2 * most + 1);
          total += leftWith - boughtIn;
          input.push({ userId: `p${person}`, boughtIn, leftWith });
        }
      }
      const lines = checkTable(input);
      const settled = [...amongPeople(pokerMoney(input)).values()].filter(
        (part) => part !== 0,
      );
      expect(lines).toHaveLength(settled.length - mostEvenGroups(settled));
      // The same lines when the stays come in another order.
      expect(short(pokerLines([...input].reverse()))).toEqual(short(lines));
    }
  });

  it("settles a table that very many people came to", () => {
    // More people than the search for groups takes: one group then.
    const input = Array.from({ length: 24 }, (_, index) => ({
      userId: `p${String(index).padStart(2, "0")}`,
      boughtIn: 100,
      leftWith: index % 2 === 0 ? 100 + index + 1 : 100 - index,
    }));
    const lines = checkTable(input);
    expect(lines.length).toBeLessThan(24);
    expect(lines.length).toBeGreaterThanOrEqual(12);
  });
});
