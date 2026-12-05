import {
  type Bot,
  createRng,
  type Game,
  type GameTypes,
  seedRng,
} from "@charbarg/engine";
import { GAME_RULES, seatRange } from "@charbarg/protocol";
import { describe, expect, it } from "vitest";
import { defaultGames, tableSeats } from "../src/tables/registry.ts";
import { TIMING } from "../src/timing.ts";

const games = defaultGames();

/** Play a match with bots on every seat. Returns the events of each step. */
function playWithBots(id: "hokm" | "shelem" | "spades" | "charbarg") {
  const entry = games.get(id)!;
  const game = entry.game as Game<GameTypes>;
  const bot = entry.bot as Bot<GameTypes>;
  const rng = createRng(seedRng("the bots of a test"));
  let { state, events } = entry.start({
    seats: Array.from({ length: game.maxSeats }, () => ({ userId: null })),
    variant: null,
    options: {},
    stake: 0,
    chipValue: null,
    carry: null,
    seed: "a match of a test",
  }).step;
  const steps = [events as { type: string; captured?: unknown[] }[]];
  while (game.result(state) === null) {
    const [seat] = game.seatsToAct(state);
    ({ state, events } = game.apply(
      state,
      seat!,
      bot(game.view(state, seat!), rng),
    ));
    steps.push(events as { type: string }[]);
  }
  return { steps, pauseAfter: entry.pauseAfter! };
}

describe("the games of the server", () => {
  it("gives every game the seats that the forms of the site know", () => {
    expect(games.ids().length).toBeGreaterThanOrEqual(4);
    for (const id of games.ids()) {
      const variants = GAME_RULES[id].variants;
      for (const variant of variants.length > 0 ? variants : [null]) {
        expect(tableSeats(games.get(id)!, variant), id).toEqual(
          seatRange(id, variant),
        );
      }
    }
  });

  it("lets every match game play with its own bot", () => {
    for (const id of ["hokm", "shelem", "spades", "charbarg"] as const) {
      expect(games.get(id)!.bot, id).toBeTypeOf("function");
      expect(games.get(id)!.mode, id).toBe("match");
    }
  });

  it.each(["hokm", "shelem", "spades"] as const)(
    "waits after each trick and longer after each hand of %s",
    (id) => {
      const { steps, pauseAfter } = playWithBots(id);
      const has = (events: { type: string }[], type: string) =>
        events.some((event) => event.type === type);
      let tricks = 0;
      let hands = 0;
      for (const events of steps) {
        const wait = pauseAfter(events);
        if (has(events, "handEnded")) {
          hands += 1;
          expect(wait).toBe(TIMING.afterHandMs);
        } else if (has(events, "trickWon")) {
          tricks += 1;
          expect(wait).toBe(TIMING.afterTrickMs);
        } else {
          expect(wait).toBe(0);
        }
      }
      // The names of the events are those of the real game: a match has
      // many tricks and more than one hand.
      expect(tricks).toBeGreaterThan(10);
      expect(hands).toBeGreaterThanOrEqual(2);
    },
  );

  it("waits after each capture and longer at the count of Charbarg", () => {
    const { steps, pauseAfter } = playWithBots("charbarg");
    let captures = 0;
    let counts = 0;
    let plain = 0;
    for (const events of steps) {
      const wait = pauseAfter(events);
      if (events.some((event) => event.type === "handEnded")) {
        counts += 1;
        expect(wait).toBe(TIMING.afterCountMs);
      } else if (
        events.some(
          (event) => event.type === "cardPlayed" && event.captured!.length > 0,
        )
      ) {
        captures += 1;
        expect(wait).toBe(TIMING.afterCaptureMs);
      } else {
        plain += 1;
        expect(wait).toBe(0);
      }
    }
    expect(captures).toBeGreaterThan(10);
    expect(counts).toBeGreaterThanOrEqual(2);
    // A card that takes nothing needs no wait.
    expect(plain).toBeGreaterThan(10);
  });
});
