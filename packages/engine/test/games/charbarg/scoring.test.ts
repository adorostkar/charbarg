import { describe, expect, it } from "vitest";
import {
  charbargClubsWinner,
  charbargPointsSoFar,
  scoreCharbargHand,
  standardDeck,
  type Card,
} from "../../../src/index.ts";

const CLUBS = standardDeck().filter((card) => card[1] === "C");

/** The points of a side that captured these cards, against one other side. */
function scoreOf(cards: Card[], surs = 0) {
  const rest = standardDeck().filter((card) => !cards.includes(card));
  return scoreCharbargHand([cards, rest], [surs, 0])[0]!;
}

describe("Charbarg: who wins the clubs", () => {
  it("is the side with 7 clubs or more, when there are two sides", () => {
    expect(charbargClubsWinner([7, 6])).toBe(0);
    expect(charbargClubsWinner([6, 7])).toBe(1);
    expect(charbargClubsWinner([0, 13])).toBe(1);
  });

  it("is the side with the most clubs, when there are three sides", () => {
    expect(charbargClubsWinner([6, 4, 3])).toBe(0);
    expect(charbargClubsWinner([2, 3, 8])).toBe(2);
    // Two sides are level, but not for the most.
    expect(charbargClubsWinner([4, 5, 4])).toBe(1);
  });

  it("is the third side when two sides are level for the most", () => {
    expect(charbargClubsWinner([5, 5, 3])).toBe(2);
    expect(charbargClubsWinner([6, 1, 6])).toBe(1);
    expect(charbargClubsWinner([0, 6, 6])).toBe(0);
  });
});

describe("Charbarg: the points of a hand", () => {
  it("gives 7 points for the clubs", () => {
    const sevenClubs = scoreOf(["3C", "4C", "5C", "6C", "7C", "8C", "9C"]);
    expect(sevenClubs).toMatchObject({ clubs: 7, clubsPoints: 7, total: 7 });
    const sixClubs = scoreOf(["3C", "4C", "5C", "6C", "7C", "8C"]);
    expect(sixClubs).toMatchObject({ clubs: 6, clubsPoints: 0, total: 0 });
  });

  it("gives 3 points for the ten of diamonds", () => {
    expect(scoreOf(["TD"])).toMatchObject({ tenOfDiamonds: 3, total: 3 });
    expect(scoreOf(["TH", "9D"]).total).toBe(0);
  });

  it("gives 2 points for the two of clubs", () => {
    expect(scoreOf(["2C"])).toMatchObject({ twoOfClubs: 2, total: 2 });
    expect(scoreOf(["2D", "3C"]).total).toBe(0);
  });

  it("gives 1 point for each ace", () => {
    expect(scoreOf(["AS"])).toMatchObject({ aces: 1, total: 1 });
    expect(scoreOf(["AS", "AD", "AH"])).toMatchObject({ aces: 3, total: 3 });
  });

  it("gives 1 point for each jack", () => {
    expect(scoreOf(["JS"])).toMatchObject({ jacks: 1, total: 1 });
    expect(scoreOf(["JS", "JD", "JH", "JC"])).toMatchObject({
      jacks: 4,
      total: 4,
    });
  });

  it("gives 5 points for each sur", () => {
    expect(scoreOf(["9H"], 1)).toMatchObject({
      surs: 1,
      surPoints: 5,
      total: 5,
    });
    expect(scoreOf(["9H"], 3)).toMatchObject({
      surs: 3,
      surPoints: 15,
      total: 15,
    });
  });

  it("gives nothing for the other cards", () => {
    expect(scoreOf(["KS", "QD", "9H", "TS", "2H", "3D"]).total).toBe(0);
  });

  it("adds all of it up", () => {
    // 8 clubs with the ace, the jack and the two: 7 + 1 + 1 + 2.
    // The ten of diamonds: 3. One more ace: 1. Two surs: 10.
    const cards: Card[] = [
      ...(["AC", "JC", "2C", "3C", "4C", "5C", "6C", "7C"] as const),
      "TD",
      "AH",
      "KS",
    ];
    expect(scoreOf(cards, 2)).toEqual({
      clubs: 8,
      clubsPoints: 7,
      aces: 2,
      jacks: 1,
      tenOfDiamonds: 3,
      twoOfClubs: 2,
      surs: 2,
      surPoints: 10,
      total: 25,
    });
  });

  it("gives out 20 points in a hand, and 5 more for each sur", () => {
    const deck = standardDeck();
    const two = scoreCharbargHand([deck.slice(0, 20), deck.slice(20)], [0, 0]);
    expect(two[0]!.total + two[1]!.total).toBe(20);

    const three = scoreCharbargHand(
      [deck.slice(0, 10), deck.slice(10, 30), deck.slice(30)],
      [0, 2, 0],
    );
    expect(three.reduce((sum, side) => sum + side.total, 0)).toBe(30);
    expect(three.filter((side) => side.clubsPoints === 7)).toHaveLength(1);
  });

  it("gives the clubs to the third side when two sides are level", () => {
    const spades = standardDeck().filter((card) => card[1] === "S");
    const scores = scoreCharbargHand(
      [CLUBS.slice(0, 5), [...CLUBS.slice(5, 10), ...spades], CLUBS.slice(10)],
      [0, 0, 0],
    );
    expect(scores.map((side) => side.clubs)).toEqual([5, 5, 3]);
    expect(scores.map((side) => side.clubsPoints)).toEqual([0, 0, 7]);
  });
});

describe("Charbarg: the points a side has for sure", () => {
  it("counts the cards and the surs as at the end of a hand", () => {
    expect(charbargPointsSoFar(["AS", "JD", "TD", "2C", "KH"], 2)).toEqual({
      clubs: 1,
      clubsPoints: 0,
      aces: 1,
      jacks: 1,
      tenOfDiamonds: 3,
      twoOfClubs: 2,
      surs: 2,
      surPoints: 10,
      total: 17,
    });
    expect(charbargPointsSoFar([], 0).total).toBe(0);
  });

  it("counts the clubs only when the side has 7 of them or more", () => {
    const six = CLUBS.slice(1, 7);
    expect(charbargPointsSoFar(six, 0)).toMatchObject({
      clubs: 6,
      clubsPoints: 0,
      total: 0,
    });
    expect(charbargPointsSoFar([...six, "9C"], 0)).toMatchObject({
      clubs: 7,
      clubsPoints: 7,
      total: 7,
    });
  });
});
