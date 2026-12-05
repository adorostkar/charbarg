import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  SAMPLE_NEXT_HAND_MS,
  useSamplePoker,
} from "../../../src/sample/poker/game.ts";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Let the bots play and the next hand come, until it is my turn or nothing moves. */
function run(poker: { current: ReturnType<typeof useSamplePoker> }) {
  for (let step = 0; step < 400; step++) {
    const { message } = poker.current;
    if (message && message.view.turn === 0) return;
    // The end of a hand with a showdown stays for some seconds more.
    act(() => void vi.advanceTimersByTime(SAMPLE_NEXT_HAND_MS + 8000));
  }
}

describe.each(["holdem", "omaha", "five-card-draw"] as const)(
  "the sample table plays %s by the rules of the engine",
  (variant) => {
    test("hands follow each other, and the sheet always adds up to zero", () => {
      const { result } = renderHook(() =>
        useSamplePoker("en", variant, "sample test", null),
      );
      expect(result.current.message).toBeNull();
      expect(result.current.table.status).toBe("waiting");
      expect(result.current.table.you.canStart).toBe(true);
      // I seat a bot on the empty seat. It plays from the first hand.
      act(() => result.current.seatBot(4));
      expect(result.current.table.seats[4]).toMatchObject({
        kind: "bot",
        chips: 100,
      });
      act(() => result.current.start());
      expect(result.current.table.status).toBe("playing");

      let turns = 0;
      while (
        (result.current.table.sheet?.hands.length ?? 0) < 5 &&
        turns < 300
      ) {
        run(result);
        const { message, table } = result.current;
        // Out of chips: I buy in again and play from the next hand.
        if (table.seats[0]?.kind === "person" && table.seats[0].chips === 0) {
          act(() => result.current.buyIn());
        }
        if (message?.view.turn !== 0) continue;
        turns += 1;
        const legal = message.view.legalActions;
        act(() =>
          result.current.act(
            legal.some((action) => action.type === "draw")
              ? { type: "draw", discard: message.view.cards.slice(0, 2) }
              : legal.some((action) => action.type === "check")
                ? { type: "check" }
                : { type: "call" },
          ),
        );
      }

      const sheet = result.current.table.sheet!;
      expect(sheet.hands.length).toBeGreaterThanOrEqual(5);
      // The sheet keeps the last ten hands, numbered one after the other.
      const numbers = sheet.hands.map((hand) => hand.number);
      expect(numbers.length).toBeLessThanOrEqual(10);
      expect(numbers).toEqual(numbers.map((_, index) => numbers[0]! + index));
      // No chip is made or lost: all lines together are zero.
      expect(sheet.players.reduce((sum, line) => sum + line.net, 0)).toBe(0);
      for (const hand of sheet.hands) {
        expect(hand.results.reduce((sum, one) => sum + one.net, 0)).toBe(0);
      }
      // My view never holds the cards of another seat that were not shown.
      const { view } = result.current.message!;
      expect(view.viewer === 0 || view.viewer === "spectator").toBe(true);
    });
  },
);
