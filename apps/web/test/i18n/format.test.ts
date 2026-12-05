import { describe, expect, test } from "vitest";
import {
  currencyLabel,
  currencyName,
  digits,
  fill,
  money,
  percent,
  signedMoney,
  type Currency,
} from "../../src/i18n/format.ts";
import { en, fa, type MessageKey } from "../../src/i18n/messages.ts";

const euro: Currency = { code: "EUR", decimals: 2 };

describe("numbers", () => {
  test("Persian uses Persian digits, English keeps the digits", () => {
    expect(digits("fa", 2045)).toBe("۲۰۴۵");
    expect(digits("fa", "7 – 4")).toBe("۷ – ۴");
    expect(digits("en", 2045)).toBe("2045");
  });

  test("a number below zero has the true minus sign in front, not a hyphen", () => {
    expect(digits("en", -40)).toBe("−40");
    expect(digits("fa", -40)).toBe("−۴۰");
    expect(fill("fa", "امتیاز {0}", [-5])).toBe("امتیاز −۵");
  });

  test("a percentage is whole, and has no sign in Persian", () => {
    expect(percent("en", 27, 46)).toBe("59%");
    expect(percent("fa", 27, 46)).toBe("۵۹");
    expect(percent("en", 0, 0)).toBe("0%");
  });
});

describe("text with values", () => {
  test("values go to their places, in any order", () => {
    expect(fill("en", "{0} of {1} seats", [2, 4])).toBe("2 of 4 seats");
    expect(fill("fa", "از {2} بازی، {1} تا", ["x", 19, 28])).toBe(
      "از ۲۸ بازی، ۱۹ تا",
    );
  });

  test("a number takes the digits of the language, a string stays", () => {
    expect(fill("fa", "{0} / {1}", [12, "12"])).toBe("۱۲ / 12");
  });

  test("a place with no value is left as it is", () => {
    expect(fill("en", "{0} and {1}", ["a"])).toBe("a and {1}");
  });
});

describe("money", () => {
  test("English shows the sign first, Persian shows the name after", () => {
    expect(money("en", euro, 1000)).toBe("€10");
    expect(money("fa", euro, 1000)).toBe("۱۰ یورو");
  });

  test("decimals show only when the amount has some", () => {
    expect(money("en", euro, 1050)).toBe("€10.50");
    expect(money("fa", euro, 1050)).toBe("۱۰٫۵۰ یورو");
    expect(money("en", { code: "IRR", decimals: 0 }, 5000)).toBe(
      "IRR\u00a05,000",
    );
  });

  test("the currency has a name for notes and a short form for labels", () => {
    expect(currencyName("en", euro)).toBe("euro");
    expect(currencyName("fa", euro)).toBe("یورو");
    expect(currencyLabel("en", euro)).toBe("€");
    expect(currencyLabel("fa", euro)).toBe("یورو");
  });

  test("a signed amount keeps its sign in front of the number", () => {
    expect(signedMoney("en", euro, 8500)).toEqual({
      tone: "plus",
      number: "+€85",
      unit: null,
    });
    expect(signedMoney("en", euro, -6000)).toEqual({
      tone: "minus",
      number: "−€60",
      unit: null,
    });
    expect(signedMoney("fa", euro, -6000)).toEqual({
      tone: "minus",
      number: "−۶۰",
      unit: "یورو",
    });
    expect(signedMoney("fa", euro, 0)).toEqual({
      tone: "zero",
      number: "۰",
      unit: "یورو",
    });
  });
});

test("every Persian text has the same places as the English text", () => {
  // One language may say a name twice where the other says "them".
  const places = (text: string) =>
    [...new Set(text.match(/\{\d+\}/g) ?? [])].sort();
  for (const key of Object.keys(en) as MessageKey[]) {
    expect(places(fa[key]), key).toEqual(places(en[key]));
  }
});
