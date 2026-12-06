import {
  type Bot,
  createRng,
  type Game,
  type GameTypes,
  seedRng,
} from "@charbarg/engine";
import {
  CHARBARG_PER_SHODAM_LEVEL_MS,
  GAME_RULES,
  hakemSearchMs,
  seatRange,
  SHELEM_ALL_PASSED,
  shelemAllPassedMs,
  trumpSceneMs,
} from "@charbarg/protocol";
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
      let trumps = 0;
      for (const [index, events] of steps.entries()) {
        const wait = pauseAfter(events);
        if (has(events, "hakemChosen")) {
          // Hokm only, and only the first step: the search for the Hakem
          // takes longer the more cards are turned.
          expect(index).toBe(0);
          const { draws } = events.find(
            (event) => event.type === "hakemChosen",
          ) as unknown as { draws: unknown[] };
          expect(wait).toBe(800 + 620 * draws.length + 3600);
          expect(wait).toBe(hakemSearchMs(draws.length));
        } else if (has(events, "allPassed")) {
          // Shelem only: nobody bid. It has a test of its own below.
          expect(wait).toBe(shelemAllPassedMs());
        } else if (has(events, "trumpChosen")) {
          // Hokm and Shelem: the page shows the trump, whoever chose it.
          // No trick and no hand ends in such a step.
          trumps += 1;
          expect(has(events, "trickWon")).toBe(false);
          expect(wait).toBe(trumpSceneMs());
          expect(wait).toBe(2500);
        } else if (has(events, "handEnded")) {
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
      // The trump is chosen once in every hand that is played. Spades
      // has no such step: its trump is always the same suit.
      expect(trumps).toBe(id === "spades" ? 0 : hands);
    },
  );

  it("holds the next turn of Shelem while the page shows that the cards are dealt again", () => {
    const entry = games.get("shelem")!;
    const game = entry.game as Game<GameTypes>;
    let { state, events } = entry.start({
      seats: Array.from({ length: 4 }, () => ({ userId: null })),
      variant: null,
      options: {},
      stake: 0,
      chipValue: null,
      carry: null,
      seed: "a hand that nobody bids on",
    }).step;
    const types = () => (events as { type: string }[]).map((e) => e.type);
    const pass = () => {
      const [seat] = game.seatsToAct(state);
      ({ state, events } = game.apply(state, seat!, { type: "pass" }));
    };
    // The numbers are the ones the page uses: the three passes for a
    // second, then the words for two and a half.
    expect(TIMING.shelemAllPassed).toBe(SHELEM_ALL_PASSED);
    expect(SHELEM_ALL_PASSED).toEqual({ callsMs: 1000, noteMs: 2500 });
    expect(shelemAllPassedMs()).toBe(3500);

    // The three seats after the dealer pass. The first two passes are
    // plain steps. The third one deals the cards again in the same step.
    for (const last of [false, false, true]) {
      pass();
      if (!last) {
        expect(types()).toEqual(["passed"]);
        expect(entry.pauseAfter!(events as never)).toBe(0);
      }
    }
    expect(types().slice(0, 2)).toEqual(["passed", "allPassed"]);
    expect(types()).toContain("dealt");
    expect(entry.pauseAfter!(events as never)).toBe(3500);
    // A table can be given other numbers, as the tests of whole matches do.
    const quick = defaultGames({
      shelemAllPassed: { callsMs: 2, noteMs: 3 },
    }).get("shelem")!;
    expect(quick.pauseAfter!(events as never)).toBe(5);
    // The next pass, in the new deal, is a plain step again.
    pass();
    expect(types()).toEqual(["passed"]);
    expect(entry.pauseAfter!(events as never)).toBe(0);
  });

  it("waits after each capture, longer after a sur and at the count of Charbarg", () => {
    const { steps, pauseAfter } = playWithBots("charbarg");
    let captures = 0;
    let surs = 0;
    let counts = 0;
    let plain = 0;
    for (const events of steps) {
      // A "per shodam" that left the sides level adds its own time. It
      // has a test of its own below.
      const level = events.some(
        (event) =>
          event.type === "perShodam" &&
          (event as { winner?: unknown }).winner === null,
      );
      const wait =
        pauseAfter(events) - (level ? CHARBARG_PER_SHODAM_LEVEL_MS : 0);
      const sur = (
        events.find((event) => event.type === "cardPlayed") as
          { sur?: string } | undefined
      )?.sur;
      if (events.some((event) => event.type === "handEnded")) {
        counts += 1;
        expect(wait).toBe(TIMING.afterCountMs);
      } else if (sur === "scored" || sur === "cancelled") {
        surs += 1;
        expect(wait).toBe(TIMING.afterSurMs);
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
    // A match of bots has surs, and a sur is shown longer than a capture.
    expect(surs).toBeGreaterThanOrEqual(1);
    expect(TIMING.afterSurMs).toBeGreaterThan(TIMING.afterCaptureMs);
    expect(counts).toBeGreaterThanOrEqual(2);
    // A card that takes nothing needs no wait.
    expect(plain).toBeGreaterThan(10);
  });

  it("holds the next turn of Charbarg for the count after a per shodam that left the sides level", () => {
    const { pauseAfter } = defaultGames().get("charbarg")!;
    const play = (captured: number, sur: "none" | "scored" | "cancelled") => ({
      type: "cardPlayed",
      seat: 0,
      captured: Array.from({ length: captured }, () => "card"),
      sur,
    });
    const said = (winner: number | null) => ({
      type: "perShodam",
      seat: 0,
      points: [],
      score: [],
      winner,
    });
    const wait = (...events: unknown[]) => pauseAfter!(events as never);
    // The number is the one the page uses.
    expect(TIMING.perShodamLevelMs).toBe(CHARBARG_PER_SHODAM_LEVEL_MS);
    expect(CHARBARG_PER_SHODAM_LEVEL_MS).toBe(5000);
    // On top of the wait of the play itself: none, a capture, a sur.
    expect(wait(play(0, "none"), said(null))).toBe(5000);
    expect(wait(play(2, "none"), said(null))).toBe(1200 + 5000);
    expect(wait(play(3, "scored"), said(null))).toBe(2500 + 5000);
    expect(wait(play(3, "cancelled"), said(null))).toBe(2500 + 5000);
    // Nothing said: as before.
    expect(wait(play(0, "none"))).toBe(0);
    expect(wait(play(2, "none"))).toBe(TIMING.afterCaptureMs);
    // With a winner the match is over in that step: the count of a hand.
    expect(
      wait(
        play(2, "none"),
        said(1),
        { type: "handEnded" },
        {
          type: "matchEnded",
        },
      ),
    ).toBe(TIMING.afterCountMs);
  });
});
