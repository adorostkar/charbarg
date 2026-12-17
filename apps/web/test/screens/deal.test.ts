import type { Card } from "@charbarg/engine";
import { DEAL, dealMs } from "@charbarg/protocol";
import { describe, expect, test } from "vitest";
import {
  cardsDealt,
  dealerOf,
  dealHoldMs,
  dealingOf,
  dealtCard,
  PACKET_FLY_MS,
  packetsOf,
  packetStartMs,
} from "../../src/screens/table/deal.ts";

/* A deal as the page shows it: packets from the dealer, round by round. */

const dealt = (firstSeat: number, count: number, widow?: number) => ({
  type: "dealt",
  firstSeat,
  count,
  ...(widow === undefined ? {} : { widow }),
});

describe("the deal of a step", () => {
  test("a step with no dealt event has no deal", () => {
    expect(dealingOf([{ type: "cardPlayed" }], 4, [])).toBeNull();
  });

  test("13 cards go out as 5, 4 and 4, and my cards come with their rounds", () => {
    // prettier-ignore
    const hand: Card[] = ["AS", "KS", "QS", "JS", "TS", "9S", "8S", "7S", "6S", "5S", "4S", "3S", "2S"];
    const dealing = dealingOf([dealt(2, 13)], 4, hand)!;
    expect(dealing).toMatchObject({
      firstSeat: 2,
      seats: 4,
      rounds: [5, 4, 4],
      middle: 0,
    });
    expect(cardsDealt(dealing)).toBe(13);
    expect(hand.map((card) => dealing.mine[card])).toEqual([
      0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
    ]);
    // The page shows it as long as the server waits for it.
    expect(dealHoldMs(dealing)).toBe(dealMs(3));
    // The seat before the first seat deals.
    expect(dealerOf(dealing)).toBe(1);
  });

  test("two dealt events of one step are one deal: their rounds follow each other", () => {
    const dealing = dealingOf([dealt(1, 4), dealt(1, 4)], 4, [])!;
    expect(dealing.rounds).toEqual([4, 4]);
    expect(dealHoldMs(dealing)).toBe(dealMs(2));
    // A person who watches holds no cards.
    expect(dealing.mine).toEqual({});
  });

  test("the cards for the middle are counted: the widow of Shelem, the table of Charbarg", () => {
    expect(dealingOf([dealt(1, 12, 4)], 4, [])!.middle).toBe(4);
    expect(dealingOf([dealt(1, 4)], 3, [], 4)!.middle).toBe(4);
  });
});

describe("the packets of a deal", () => {
  const dealing = dealingOf([dealt(3, 13)], 4, [])!;

  test("in a round the seats come one after another, the first seat first, and every packet lands before the deal is over", () => {
    const starts = [3, 0, 1, 2].map((seat) => packetStartMs(dealing, 0, seat));
    expect(starts).toEqual([0, 75, 150, 225]);
    expect(packetStartMs(dealing, 2, 3)).toBe(2 * DEAL.roundMs);
    const last = packetStartMs(dealing, 2, 2) + PACKET_FLY_MS;
    expect(last).toBeLessThanOrEqual(dealHoldMs(dealing));
  });

  test("seen from my seat each packet goes to a side of the cloth", () => {
    // I am seat 0: seat 3 is at my left, seat 1 at my right.
    const packets = packetsOf(dealing, 0);
    expect(packets).toHaveLength(12);
    expect(packets.slice(0, 4).map((packet) => packet.to)).toEqual([
      "w",
      "s",
      "e",
      "n",
    ]);
  });

  test("a table of two has two packets in a round, and the middle gets one more in the first", () => {
    const two = dealingOf([dealt(1, 4)], 2, [], 4)!;
    expect(packetsOf(two, 0).map((packet) => packet.to)).toEqual([
      "n",
      "s",
      "mid",
    ]);
    const mid = packetsOf(two, 0).at(-1)!;
    expect(mid.startMs + PACKET_FLY_MS).toBeLessThanOrEqual(dealHoldMs(two));
  });

  test("a card of my hand comes in when its packet lands, and a card I held before does not move", () => {
    const hand: Card[] = ["AS", "KS", "QS", "JS", "TS", "9S", "8S", "7S"];
    const second = dealingOf([dealt(3, 4), dealt(3, 4)], 4, hand)!;
    expect(dealtCard(second, 0, "AS")).toEqual({
      className: "is-dealt",
      style: { "--deal-at": `${75 + PACKET_FLY_MS}ms` },
    });
    expect(dealtCard(second, 0, "7S")!.style).toEqual({
      "--deal-at": `${DEAL.roundMs + 75 + PACKET_FLY_MS}ms`,
    });
    expect(dealtCard(second, 0, "2H")).toBeNull();
    expect(dealtCard(undefined, 0, "AS")).toBeNull();
  });
});
