import { describe, expect, it } from "vitest";
import {
  shelemCardPoints,
  shelemMatchWinner,
  shelemPointsIn,
  scoreShelemHand,
  shelemRules,
  standardDeck,
  type ShelemBid,
  type ShelemOptions,
  type Team,
} from "../../../src/index.ts";

/**
 * The same call as `computeRoundPoint` in Shelly, the score keeper that is
 * the source of truth for Shelem scoring. `bidType` is 1 for a number, 2
 * for Shelem and 3 for Blind Shelem.
 */
function computeRoundPoint(
  teamId: Team,
  bid: number,
  bidType: 1 | 2 | 3,
  opposingScore: number,
  game: ShelemOptions & { totalScores?: [number, number] } = {},
) {
  const { totalScores = [0, 0], ...options } = game;
  const kinds: Record<number, ShelemBid> = {
    1: bid,
    2: "shelem",
    3: "blindShelem",
  };
  return scoreShelemHand({
    declarerTeam: teamId,
    bid: kinds[bidType]!,
    defenderPoints: opposingScore,
    totals: totalScores,
    rules: shelemRules(options),
  }).points;
}

// The tests below are the tests of Shelly, one for one. Only the tests for
// a deck with jokers are left out: Charbarg plays without jokers.

describe("Shelem scoring: normal bids (Shelly)", () => {
  it("successful bid scores points made (non-strict)", () => {
    expect(computeRoundPoint(0, 105, 1, 40)).toEqual([125, 40]);
  });

  it("successful bid scores the bid in strict mode", () => {
    const strict = { strictMode: true };
    expect(computeRoundPoint(0, 105, 1, 40, strict)).toEqual([105, 40]);
  });

  it("failed bid loses exactly the bid when opponents made < 85", () => {
    expect(computeRoundPoint(0, 130, 1, 50)).toEqual([-130, 50]);
  });

  it("yasa boundary: opposing 84 → single penalty, 85 → double", () => {
    expect(computeRoundPoint(0, 100, 1, 84)[0]).toBe(-100);
    expect(computeRoundPoint(0, 100, 1, 85)[0]).toBe(-200);
  });

  it("triple tier at opposing >= 125 when enabled", () => {
    expect(computeRoundPoint(0, 100, 1, 125, { triplePenalty: true })[0]).toBe(
      -300,
    );
  });

  it("triple tier disabled by option falls back to double", () => {
    const noTriple = { triplePenalty: false };
    expect(computeRoundPoint(0, 100, 1, 125, noTriple)[0]).toBe(-200);
  });

  it("triple tier enabled when the option is not given", () => {
    expect(computeRoundPoint(0, 100, 1, 125, {})[0]).toBe(-300);
  });

  it("works for team 1 as king", () => {
    expect(computeRoundPoint(1, 130, 1, 60)).toEqual([60, -130]);
  });
});

describe("Shelem scoring: score lock above 1000 (Shelly)", () => {
  it("defenders over 1000 score nothing", () => {
    const locked = { totalScores: [500, 1005] as [number, number] };
    expect(computeRoundPoint(0, 110, 1, 55, locked)).toEqual([110, 0]);
  });

  it("defenders at exactly 1000 still score", () => {
    const atLimit = { totalScores: [500, 1000] as [number, number] };
    expect(computeRoundPoint(0, 110, 1, 55, atLimit)).toEqual([110, 55]);
  });
});

describe("Shelem scoring: Shelem (Shelly)", () => {
  it("success pays 2x pool flat", () => {
    expect(computeRoundPoint(0, 330, 2, 0)).toEqual([330, 0]);
  });

  it("failure costs 2x pool flat regardless of yasa thresholds", () => {
    expect(computeRoundPoint(0, 330, 2, 140)).toEqual([-330, 140]);
  });

  it("strict mode does not distort shelem payouts", () => {
    const strict = { strictMode: true };
    expect(computeRoundPoint(0, 330, 2, 30, strict)).toEqual([-330, 30]);
  });
});

describe("Shelem scoring: Blind Shelem (Shelly)", () => {
  it("success pays 4x pool flat", () => {
    expect(computeRoundPoint(0, 495, 3, 0)).toEqual([660, 0]);
  });

  it("failure costs 4x pool flat", () => {
    expect(computeRoundPoint(1, 495, 3, 20)).toEqual([20, -660]);
  });
});

describe("Shelem match winner (Shelly)", () => {
  // Shelly gives -1 while there is no winner.
  const getWinner = (score: [number, number]) => shelemMatchWinner(score) ?? -1;

  it("no winner while both below goal and diff below goal", () => {
    expect(getWinner([900, 700])).toBe(-1);
  });

  it("team wins by crossing goal strictly", () => {
    expect(getWinner([1166, 300])).toBe(0);
    expect(getWinner([300, 1200])).toBe(1);
    expect(getWinner([1165, 300])).toBe(-1);
  });

  it("team wins when score difference reaches the goal exactly", () => {
    expect(getWinner([1000, -165])).toBe(0);
  });

  it("difference just below goal keeps playing", () => {
    expect(getWinner([995, -165])).toBe(-1);
  });

  it("exact ties continue the game even above goal", () => {
    expect(getWinner([1200, 1200])).toBe(-1);
    expect(getWinner([500, 500])).toBe(-1);
  });

  it("higher team wins once any end condition is met", () => {
    expect(getWinner([1300, 1250])).toBe(0);
  });
});

describe("Shelem scoring: more cases", () => {
  const base = { totals: [0, 0] as const, rules: shelemRules({}) };

  it("counts 10 for an ace, 10 for a ten and 5 for a five", () => {
    expect(shelemCardPoints("AS")).toBe(10);
    expect(shelemCardPoints("TD")).toBe(10);
    expect(shelemCardPoints("5H")).toBe(5);
    expect(shelemCardPoints("KC")).toBe(0);
    expect(shelemPointsIn(["AS", "TD", "5H", "KC"])).toBe(25);
    // With 5 for each of the 13 piles of 4 cards, a hand holds 165.
    expect(shelemPointsIn(standardDeck()) + 13 * 5).toBe(165);
  });

  it("makes a bid with exactly the points bid, and fails with 5 less", () => {
    const hand = { ...base, declarerTeam: 0 as Team, bid: 120 };
    expect(scoreShelemHand({ ...hand, defenderPoints: 45 })).toEqual({
      success: true,
      points: [120, 45],
    });
    expect(scoreShelemHand({ ...hand, defenderPoints: 50 })).toEqual({
      success: false,
      points: [-120, 50],
    });
  });

  it("scores a made bid of 165 once, not as a Shelem", () => {
    const hand = { ...base, declarerTeam: 1 as Team, defenderPoints: 0 };
    expect(scoreShelemHand({ ...hand, bid: 165 }).points).toEqual([0, 165]);
    expect(scoreShelemHand({ ...hand, bid: "shelem" }).points).toEqual([
      0, 330,
    ]);
  });

  it("does not triple a failed Shelem or Blind Shelem", () => {
    const hand = { ...base, declarerTeam: 0 as Team, defenderPoints: 130 };
    expect(scoreShelemHand({ ...hand, bid: "shelem" })).toEqual({
      success: false,
      points: [-330, 130],
    });
    expect(scoreShelemHand({ ...hand, bid: "blindShelem" }).points).toEqual([
      -660, 130,
    ]);
  });

  it("locks only the defenders: a declarer above 1000 still scores", () => {
    const hand = { declarerTeam: 0 as Team, bid: 100, rules: base.rules };
    const totals = [1100, 1100] as const;
    expect(
      scoreShelemHand({ ...hand, defenderPoints: 40, totals }).points,
    ).toEqual([125, 0]);
    expect(
      scoreShelemHand({ ...hand, defenderPoints: 90, totals }).points,
    ).toEqual([-200, 0]);
  });

  it("lets the team that is behind win by a lead of 1165 below zero", () => {
    expect(shelemMatchWinner([-700, 465])).toBe(1);
    expect(shelemMatchWinner([-700, 460])).toBeNull();
  });
});

describe("Shelem table options", () => {
  it("turns strict mode off and the triple penalty on by default", () => {
    expect(shelemRules({})).toEqual({ strictMode: false, triplePenalty: true });
    expect(shelemRules({ strictMode: true, triplePenalty: false })).toEqual({
      strictMode: true,
      triplePenalty: false,
    });
  });

  it("refuses options that are not valid", () => {
    expect(() => shelemRules(null)).toThrow("must be an object");
    expect(() => shelemRules({ jokers: true })).toThrow("unknown");
    expect(() => shelemRules({ strictMode: "yes" })).toThrow("true or false");
  });
});
