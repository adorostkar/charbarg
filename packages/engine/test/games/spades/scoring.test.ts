import { describe, expect, it } from "vitest";
import {
  canBidSpadesBlindNil,
  scoreSpadesHand,
  spadesMatchWinner,
  type SpadesBid,
} from "../../../src/index.ts";

/**
 * The points and bags of team 0 (seats 0 and 2) for one hand. The other
 * team bids 1 and 1 and takes the tricks that are left.
 */
function team0(
  bids: [SpadesBid, SpadesBid],
  tricks: [number, number],
  bagsBefore = 0,
) {
  const rest = 13 - tricks[0] - tricks[1];
  const score = scoreSpadesHand({
    bids: [bids[0], 1, bids[1], 1],
    tricksWon: [tricks[0], rest, tricks[1], 0],
    bags: [bagsBefore, 0],
  });
  return {
    points: score.points[0],
    bagsTaken: score.bagsTaken[0],
    bagPenalty: score.bagPenalty[0],
    bags: score.bags[0],
  };
}

describe("Spades scoring: number bids", () => {
  it("adds up the bids and the tricks of two partners", () => {
    // 3 and 4 make a bid of 7. The tricks are 5 and 2: just made.
    expect(team0([3, 4], [5, 2])).toEqual({
      points: 70,
      bagsTaken: 0,
      bagPenalty: 0,
      bags: 0,
    });
  });

  it("gives 10 points for each trick bid and 1 for each trick more", () => {
    expect(team0([3, 2], [4, 3])).toMatchObject({ points: 52, bagsTaken: 2 });
  });

  it("takes 10 points for each trick bid when the bid fails", () => {
    expect(team0([3, 4], [4, 2])).toMatchObject({ points: -70, bagsTaken: 0 });
    expect(team0([6, 7], [0, 0])).toMatchObject({ points: -130 });
  });

  it("scores both teams", () => {
    const score = scoreSpadesHand({
      bids: [3, 2, 4, 3],
      tricksWon: [4, 1, 4, 4],
      bags: [0, 0],
    });
    // Team 0 bid 7 and won 8. Team 1 bid 5 and won 5.
    expect(score.points).toEqual([71, 50]);
    expect(score.bagsTaken).toEqual([1, 0]);
  });
});

describe("Spades scoring: bags", () => {
  it("keeps count of the bags from hand to hand", () => {
    expect(team0([3, 2], [4, 3], 4)).toMatchObject({ bagsTaken: 2, bags: 6 });
  });

  it("takes 100 points at the 10th bag and starts to count again", () => {
    // The example from pagat.com: a bid of 5 by a team with 7 bags.
    expect(team0([3, 2], [4, 3], 7)).toMatchObject({ points: 52, bags: 9 });
    expect(team0([3, 2], [4, 4], 7)).toEqual({
      points: 53 - 100,
      bagsTaken: 3,
      bagPenalty: 100,
      bags: 0,
    });
    expect(team0([3, 2], [5, 4], 7)).toMatchObject({
      points: 54 - 100,
      bagPenalty: 100,
      bags: 1,
    });
  });

  it("takes 200 points when one hand brings 20 bags", () => {
    expect(team0([1, 1], [7, 6], 9)).toMatchObject({
      points: 20 + 11 - 200,
      bagPenalty: 200,
      bags: 0,
    });
  });
});

describe("Spades scoring: Nil", () => {
  it("gives 100 points for a Nil that wins no trick", () => {
    // The partner bid 4 and made 5: 41. The Nil adds 100.
    expect(team0(["nil", 4], [0, 5])).toMatchObject({
      points: 141,
      bagsTaken: 1,
    });
  });

  it("takes 100 points for a Nil that wins a trick", () => {
    expect(team0(["nil", 4], [1, 4]).points).toBe(-100 + 40 + 1);
  });

  it("does not count the tricks of a failed Nil for the partner's bid", () => {
    // The team won 4 tricks, but the partner won only 3 of the 4 bid.
    expect(team0(["nil", 4], [1, 3])).toMatchObject({
      points: -100 - 40 + 1,
      bagsTaken: 1,
    });
  });

  it("counts the tricks of a failed Nil as bags", () => {
    expect(team0(["nil", 4], [2, 5], 7)).toEqual({
      points: -100 + 40 + 3 - 100,
      bagsTaken: 3,
      bagPenalty: 100,
      bags: 0,
    });
  });

  it("still scores the Nil when the partner's bid fails", () => {
    expect(team0(["nil", 4], [0, 3]).points).toBe(100 - 40);
  });

  it("gives or takes 200 points for a Blind Nil", () => {
    expect(team0(["blindNil", 4], [0, 4]).points).toBe(200 + 40);
    expect(team0(["blindNil", 4], [1, 4]).points).toBe(-200 + 40 + 1);
  });

  it("scores two Nil bids of one team each on its own", () => {
    expect(team0(["nil", "nil"], [0, 0]).points).toBe(200);
    expect(team0(["nil", "blindNil"], [0, 2])).toMatchObject({
      points: 100 - 200 + 2,
      bagsTaken: 2,
    });
  });
});

describe("Spades match winner", () => {
  it("goes on while no team has 500 or more", () => {
    expect(spadesMatchWinner([499, 300])).toBeNull();
    expect(spadesMatchWinner([0, 0])).toBeNull();
  });

  it("gives the win to the team that reaches 500", () => {
    expect(spadesMatchWinner([500, 300])).toBe(0);
    expect(spadesMatchWinner([120, 541])).toBe(1);
  });

  it("gives the win to the higher score when both teams pass 500", () => {
    expect(spadesMatchWinner([520, 512])).toBe(0);
    expect(spadesMatchWinner([503, 561])).toBe(1);
  });

  it("goes on while the scores are equal", () => {
    expect(spadesMatchWinner([510, 510])).toBeNull();
    expect(spadesMatchWinner([-200, -200])).toBeNull();
  });

  it("makes a team lose at -200 or less", () => {
    expect(spadesMatchWinner([-199, 40])).toBeNull();
    expect(spadesMatchWinner([-200, 40])).toBe(1);
    expect(spadesMatchWinner([130, -260])).toBe(0);
    expect(spadesMatchWinner([-230, -210])).toBe(1);
  });
});

describe("Spades: who may bid Blind Nil", () => {
  it("allows it only for a team that is 100 or more behind", () => {
    expect(canBidSpadesBlindNil([0, 0], 0)).toBe(false);
    expect(canBidSpadesBlindNil([100, 199], 0)).toBe(false);
    expect(canBidSpadesBlindNil([100, 200], 0)).toBe(true);
    expect(canBidSpadesBlindNil([100, 200], 2)).toBe(true);
    expect(canBidSpadesBlindNil([100, 200], 1)).toBe(false);
    expect(canBidSpadesBlindNil([-50, -150], 3)).toBe(true);
  });
});
