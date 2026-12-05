import { describe, expect, it } from "vitest";
import {
  isTwentyOneNatural,
  twentyOneCardValue,
  twentyOneHandValue,
} from "../../../src/index.ts";

describe("21: hand values", () => {
  it("counts number cards at face value, pictures as 10, an ace as 1", () => {
    expect(twentyOneCardValue("2C")).toBe(2);
    expect(twentyOneCardValue("9H")).toBe(9);
    for (const card of ["TS", "JD", "QC", "KH"] as const) {
      expect(twentyOneCardValue(card)).toBe(10);
    }
    expect(twentyOneCardValue("AS")).toBe(1);
  });

  it("adds up a hand with no ace", () => {
    expect(twentyOneHandValue([])).toEqual({ total: 0, soft: false });
    expect(twentyOneHandValue(["TS", "7D"])).toEqual({
      total: 17,
      soft: false,
    });
    expect(twentyOneHandValue(["TS", "7D", "8C"])).toEqual({
      total: 25,
      soft: false,
    });
  });

  it("counts an ace as 11 when that is not a bust", () => {
    expect(twentyOneHandValue(["AS", "6D"])).toEqual({ total: 17, soft: true });
    expect(twentyOneHandValue(["AS", "KD"])).toEqual({ total: 21, soft: true });
    expect(twentyOneHandValue(["AS", "5D", "5C"])).toEqual({
      total: 21,
      soft: true,
    });
  });

  it("counts an ace as 1 when 11 would be a bust", () => {
    expect(twentyOneHandValue(["AS", "6D", "9C"])).toEqual({
      total: 16,
      soft: false,
    });
    expect(twentyOneHandValue(["AS", "KD", "QC"])).toEqual({
      total: 21,
      soft: false,
    });
  });

  it("counts only one ace as 11", () => {
    expect(twentyOneHandValue(["AS", "AD"])).toEqual({ total: 12, soft: true });
    expect(twentyOneHandValue(["AS", "AD", "9C"])).toEqual({
      total: 21,
      soft: true,
    });
    expect(twentyOneHandValue(["AS", "AD", "AC", "AH", "8S", "KD"])).toEqual({
      total: 22,
      soft: false,
    });
  });

  it("knows a natural: an ace and a ten-point card, and nothing more", () => {
    expect(isTwentyOneNatural(["AS", "KD"])).toBe(true);
    expect(isTwentyOneNatural(["TC", "AH"])).toBe(true);
    expect(isTwentyOneNatural(["AS", "9D"])).toBe(false);
    expect(isTwentyOneNatural(["7S", "7D", "7C"])).toBe(false);
    expect(isTwentyOneNatural(["AS", "5D", "5C"])).toBe(false);
  });
});
