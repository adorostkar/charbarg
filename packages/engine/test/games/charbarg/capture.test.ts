import { describe, expect, it } from "vitest";
import {
  charbargCaptures,
  charbargNumber,
  type Card,
} from "../../../src/index.ts";

describe("Charbarg: the numbers of the cards", () => {
  it("counts an ace as 1 and the cards from two to ten at face value", () => {
    expect(charbargNumber("AS")).toBe(1);
    expect(charbargNumber("2C")).toBe(2);
    expect(charbargNumber("9H")).toBe(9);
    expect(charbargNumber("TD")).toBe(10);
  });

  it("gives no number to a jack, a queen and a king", () => {
    for (const card of ["JS", "QD", "KC"] as const) {
      expect(charbargNumber(card)).toBeNull();
    }
  });
});

describe("Charbarg: what a number card captures", () => {
  it("takes one card that makes 11 with it", () => {
    expect(charbargCaptures("4H", ["7C", "KS"])).toEqual([["7C"]]);
    expect(charbargCaptures("AS", ["TD", "3C"])).toEqual([["TD"]]);
    expect(charbargCaptures("TD", ["AS", "3C"])).toEqual([["AS"]]);
  });

  it("takes several cards that make 11 with it", () => {
    expect(charbargCaptures("6H", ["3C", "KS", "2D"])).toEqual([["3C", "2D"]]);
    expect(charbargCaptures("2H", ["AS", "3C", "5D"])).toEqual([
      ["AS", "3C", "5D"],
    ]);
  });

  it("gives every group to choose from, each in table order", () => {
    // The example of pagat.com: a five can take 5 + 1 or 4 + 2.
    expect(charbargCaptures("5H", ["AS", "2C", "4D", "5C"])).toEqual([
      ["AS", "5C"],
      ["2C", "4D"],
    ]);
    expect(charbargCaptures("4H", ["7C", "7D", "3S", "4S"])).toEqual([
      ["7C"],
      ["7D"],
      ["3S", "4S"],
    ]);
  });

  it("takes one group only, not two groups at once", () => {
    const groups = charbargCaptures("4H", ["7C", "7D"]);
    expect(groups).toEqual([["7C"], ["7D"]]);
    expect(groups).not.toContainEqual(["7C", "7D"]);
  });

  it("takes nothing when no group makes 11", () => {
    expect(charbargCaptures("4H", [])).toEqual([]);
    expect(charbargCaptures("4H", ["6C", "8D"])).toEqual([]);
    expect(charbargCaptures("TD", ["2C", "3S"])).toEqual([]);
    // 4 + 4 + 4 is 12: one too many.
    expect(charbargCaptures("4H", ["4C", "4D"])).toEqual([]);
  });

  it("never takes a jack, a queen or a king", () => {
    expect(charbargCaptures("AS", ["KC", "QD", "JH"])).toEqual([]);
    expect(charbargCaptures("4H", ["KC", "7D", "JH"])).toEqual([["7D"]]);
  });

  it("finds all the groups on a full table", () => {
    const table: Card[] = ["AS", "AC", "2D", "2H", "3S", "3C", "4D", "5H"];
    const groups = charbargCaptures("5S", table);
    // Every group adds up to 6, and no group is there twice.
    for (const group of groups) {
      const sum = group.reduce((n, card) => n + charbargNumber(card)!, 0);
      expect(sum).toBe(6);
      expect(new Set(group).size).toBe(group.length);
    }
    expect(new Set(groups.map((group) => group.join())).size).toBe(
      groups.length,
    );
    // 5+1 (2 ways), 4+2 (2), 4+1+1, 3+3, 3+2+1 (8), 2+2+1+1.
    expect(groups).toHaveLength(15);
  });
});

describe("Charbarg: what a king and a queen capture", () => {
  it("takes one card of its own rank", () => {
    expect(charbargCaptures("KS", ["KC", "QD", "5H"])).toEqual([["KC"]]);
    expect(charbargCaptures("QS", ["KC", "QD", "5H"])).toEqual([["QD"]]);
  });

  it("lets the player choose when two of them lie on the table", () => {
    expect(charbargCaptures("KS", ["KC", "5H", "KD"])).toEqual([
      ["KC"],
      ["KD"],
    ]);
  });

  it("takes nothing else", () => {
    expect(charbargCaptures("KS", ["QD", "JH", "AS", "TD"])).toEqual([]);
    expect(charbargCaptures("QS", ["KD", "JH", "AS", "TD"])).toEqual([]);
    expect(charbargCaptures("KS", [])).toEqual([]);
  });
});

describe("Charbarg: what a jack captures", () => {
  it("takes every card but the kings and the queens", () => {
    expect(
      charbargCaptures("JS", ["KC", "5H", "JD", "QD", "AS", "TD"]),
    ).toEqual([["5H", "JD", "AS", "TD"]]);
    expect(charbargCaptures("JS", ["2C"])).toEqual([["2C"]]);
  });

  it("takes nothing from a table with only kings and queens, or no cards", () => {
    expect(charbargCaptures("JS", [])).toEqual([]);
    expect(charbargCaptures("JS", ["KC", "QD", "QH"])).toEqual([]);
  });
});
