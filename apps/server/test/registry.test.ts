import {
  type Bot,
  createRng,
  type Game,
  type GameTypes,
  seedRng,
} from "@charbarg/engine";
import {
  CHARBARG_HAND_END,
  CHARBARG_PER_SHODAM_LEVEL_MS,
  DEAL,
  dealMs,
  dealPackets,
  dealRounds,
  GAME_RULES,
  hakemSearchMs,
  seatRange,
  SHELEM_ALL_PASSED,
  shelemAllPassedMs,
  TRICK_GAME,
  trickGameMs,
  trumpSceneMs,
} from "@charbarg/protocol";
import { describe, expect, it } from "vitest";
import { defaultGames, tableSeats } from "../src/tables/registry.ts";
import { TIMING } from "../src/timing.ts";

const games = defaultGames();
/**
 * The same games with a deal that takes no time, for the tests of the
 * other waits. The deal has tests of its own.
 */
const noDeal = defaultGames({ deal: { roundMs: 0, endMs: 0 } });

/** Play a match with bots on every seat. Returns the events of each step. */
function playWithBots(
  id: "hokm" | "shelem" | "spades" | "charbarg",
  from = games,
) {
  const entry = from.get(id)!;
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

  it("uses the numbers of a trick and of a hand that the page uses", () => {
    expect(TRICK_GAME).toEqual({ trickMs: 1600, handMs: 4000 });
    expect(TIMING.afterTrickMs).toBe(TRICK_GAME.trickMs);
    expect(TIMING.afterHandMs).toBe(TRICK_GAME.handMs);
    const ms = (trickWon: boolean, handEnded: boolean) =>
      trickGameMs({ trickWon, handEnded });
    expect(ms(false, false)).toBe(0);
    expect(ms(true, false)).toBe(1600);
    // The last trick of a hand is a trick too.
    expect(ms(true, true)).toBe(5600);
    expect(
      trickGameMs(
        { trickWon: true, handEnded: true },
        {
          trickMs: 2,
          handMs: 4,
        },
      ),
    ).toBe(6);
    // Charbarg: the last card of a hand, and its count.
    expect(CHARBARG_HAND_END).toEqual({ lastCardMs: 900, countMs: 5000 });
    expect(TIMING.afterLastCardMs).toBe(CHARBARG_HAND_END.lastCardMs);
    expect(TIMING.afterCountMs).toBe(CHARBARG_HAND_END.countMs);
  });

  it.each(["hokm", "shelem", "spades"] as const)(
    "waits after each trick, and for the trick and the result after each hand of %s",
    (id) => {
      const { steps, pauseAfter } = playWithBots(id, noDeal);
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
        } else if (has(events, "matchEnded")) {
          // The match is over: no turn comes, so this wait is not used.
          expect(has(events, "handEnded")).toBe(true);
        } else if (has(events, "handEnded")) {
          // A hand ends with its last trick: the trick, then the result
          // of the hand.
          hands += 1;
          expect(has(events, "trickWon")).toBe(true);
          expect(wait).toBe(1600 + 4000);
        } else if (has(events, "trickWon")) {
          tricks += 1;
          expect(wait).toBe(1600);
        } else {
          expect(wait).toBe(0);
        }
      }
      // The names of the events are those of the real game: a match has
      // many tricks and more than one hand.
      expect(tricks).toBeGreaterThan(10);
      expect(hands).toBeGreaterThanOrEqual(1);
      // The trump is chosen once in every hand that is played, the last
      // one too. Spades has no such step: its trump is always the same
      // suit.
      expect(trumps).toBe(id === "spades" ? 0 : hands + 1);
      // A table can be given other numbers: the two are added there too.
      const quick = defaultGames({
        afterTrickMs: 2,
        afterHandMs: 4,
        deal: { roundMs: 0, endMs: 0 },
      }).get(id)!.pauseAfter!;
      const waits = new Set(
        steps
          .filter(
            (events) => has(events, "trickWon") && !has(events, "matchEnded"),
          )
          .map((events) => quick(events as never)),
      );
      expect([...waits].sort()).toEqual([2, 6]);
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
    // The scene, then the new deal: three rounds of 4 cards.
    expect(entry.pauseAfter!(events as never)).toBe(3500 + 1200);
    expect(noDeal.get("shelem")!.pauseAfter!(events as never)).toBe(3500);
    // A table can be given other numbers, as the tests of whole matches do.
    const quick = defaultGames({
      shelemAllPassed: { callsMs: 2, noteMs: 3 },
      deal: { roundMs: 0, endMs: 0 },
    }).get("shelem")!;
    expect(quick.pauseAfter!(events as never)).toBe(5);
    // The next pass, in the new deal, is a plain step again.
    pass();
    expect(types()).toEqual(["passed"]);
    expect(entry.pauseAfter!(events as never)).toBe(0);
  });

  it("uses the numbers of the deal that the page uses", () => {
    expect(TIMING.deal).toBe(DEAL);
    expect(DEAL).toEqual({ packetCards: 5, roundMs: 300, endMs: 300 });
    // The packets of one seat: as few as can be, the larger ones first.
    expect(dealPackets(5)).toEqual([5]);
    expect(dealPackets(4)).toEqual([4]);
    expect(dealPackets(12)).toEqual([4, 4, 4]);
    expect(dealPackets(13)).toEqual([5, 4, 4]);
    expect(dealPackets(0)).toEqual([]);
    expect([5, 4, 12, 13, 0].map((cards) => dealRounds(cards))).toEqual([
      1, 1, 3, 3, 0,
    ]);
    // One round is 0.6 seconds, a whole pack of three rounds 1.2.
    expect([0, 1, 2, 3].map((rounds) => dealMs(rounds))).toEqual([
      0, 600, 900, 1200,
    ]);
    expect(dealMs(3, { roundMs: 10, endMs: 5 })).toBe(35);
  });

  /**
   * What the deal adds to each step of a match of bots, by the kind of
   * step. Every other wait of the step stays, and the deal comes on top.
   */
  const dealWaits = (id: "hokm" | "shelem" | "spades" | "charbarg") => {
    const { steps, pauseAfter } = playWithBots(id);
    const still = noDeal.get(id)!.pauseAfter!;
    const has = (events: { type: string }[], type: string) =>
      events.some((event) => event.type === type);
    const added: Record<string, number[]> = {};
    for (const [index, events] of steps.entries()) {
      const kind =
        index === 0
          ? "start"
          : has(events, "matchEnded")
            ? "matchEnd"
            : has(events, "handEnded")
              ? "handEnd"
              : has(events, "allPassed")
                ? "allPassed"
                : has(events, "trumpChosen")
                  ? "trump"
                  : has(events, "dealt")
                    ? "round"
                    : "plain";
      (added[kind] ??= []).push(
        pauseAfter(events as never) - still(events as never),
      );
      // The deal is on top of the other waits: none of them is lost.
      expect(pauseAfter(events as never)).toBeGreaterThanOrEqual(
        still(events as never),
      );
    }
    const kinds = Object.fromEntries(
      Object.entries(added).map(([kind, waits]) => [kind, [...new Set(waits)]]),
    );
    return { kinds, count: (kind: string) => added[kind]?.length ?? 0 };
  };

  it("waits for the deal of Hokm: 5 cards at the start of a hand, 4 and 4 after the trump", () => {
    const { kinds, count } = dealWaits("hokm");
    expect(kinds).toEqual({
      // After the search for the first Hakem: one round of 5.
      start: [600],
      // After the scene of the trump: two rounds of 4.
      trump: [900],
      // After the end of a hand: the first 5 cards of the next one.
      handEnd: [600],
      matchEnd: [0],
      plain: [0],
    });
    expect(count("handEnd")).toBeGreaterThanOrEqual(1);
    expect(count("trump")).toBe(count("handEnd") + 1);
  });

  it("waits for the deal of Shelem: three rounds of 4, also when the cards are dealt again", () => {
    const { kinds, count } = dealWaits("shelem");
    expect(kinds).toMatchObject({
      start: [1200],
      handEnd: [1200],
      // The trump is the first card of the declarer: nothing is dealt.
      trump: [0],
      matchEnd: [0],
      plain: [0],
    });
    // Nobody bid: the same deal again, after its own scene.
    if (count("allPassed") > 0) expect(kinds.allPassed).toEqual([1200]);
    expect(count("handEnd")).toBeGreaterThanOrEqual(1);
  });

  it("waits for the deal of Spades: three rounds, 13 cards as 5, 4 and 4", () => {
    const { kinds, count } = dealWaits("spades");
    expect(kinds).toEqual({
      start: [1200],
      handEnd: [1200],
      matchEnd: [0],
      plain: [0],
    });
    expect(count("handEnd")).toBeGreaterThanOrEqual(1);
  });

  it("waits for the deal of Charbarg: one round of 4 at the start of a hand and whenever the hands are empty", () => {
    const { kinds, count } = dealWaits("charbarg");
    expect(kinds).toEqual({
      start: [600],
      // The last card of a round was played, and 4 new ones came.
      round: [600],
      handEnd: [600],
      matchEnd: [0],
      plain: [0],
    });
    // Four play: 12 cards each in a hand, so two more rounds in a hand
    // that is played out.
    expect(count("round")).toBeGreaterThanOrEqual(2);
    expect(count("handEnd")).toBeGreaterThanOrEqual(1);
  });

  it("waits after each capture, longer after a sur, and for the last card and the count at the end of a hand of Charbarg", () => {
    const { steps, pauseAfter } = playWithBots("charbarg", noDeal);
    let captures = 0;
    let surs = 0;
    let counts = 0;
    let plain = 0;
    /** The wait of the last card of each hand that went on to a next one. */
    const lastCards: number[] = [];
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
      const took = events.some(
        (event) => event.type === "cardPlayed" && event.captured!.length > 0,
      );
      if (events.some((event) => event.type === "matchEnded")) {
        // The match is over: no turn comes, so this wait is not used.
      } else if (events.some((event) => event.type === "handEnded")) {
        // The last card of the hand, then the count: a card that took
        // cards as every capture, one that took nothing for 0.9 seconds.
        counts += 1;
        const lastCard = !took
          ? 900
          : sur === "none"
            ? TIMING.afterCaptureMs
            : TIMING.afterSurMs;
        lastCards.push(lastCard);
        expect(wait).toBe(lastCard + 5000);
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
    expect(counts).toBeGreaterThanOrEqual(1);
    expect(lastCards.length).toBe(counts);
    // A card that takes nothing needs no wait, but for the last card of
    // a hand.
    expect(plain).toBeGreaterThan(10);
  });

  it("holds the last card of a hand of Charbarg before the count, whatever it did", () => {
    const { pauseAfter } = defaultGames().get("charbarg")!;
    const play = (captured: number, sur: "none" | "scored" | "cancelled") => ({
      type: "cardPlayed",
      seat: 0,
      captured: Array.from({ length: captured }, () => "card"),
      sur,
    });
    const ended = { type: "handEnded" };
    const next = [
      { type: "handStarted", table: [] },
      { type: "dealt", firstSeat: 1, count: 4 },
    ];
    const wait = (...events: unknown[]) => pauseAfter!(events as never);
    // The last card, then the count, then the deal of the next hand.
    expect(wait(play(0, "none"), ended, ...next)).toBe(900 + 5000 + 600);
    expect(wait(play(2, "none"), ended, ...next)).toBe(1200 + 5000 + 600);
    expect(wait(play(3, "scored"), ended, ...next)).toBe(2500 + 5000 + 600);
    // In the middle of a hand a card that takes nothing is not held.
    expect(wait(play(0, "none"))).toBe(0);
    expect(wait(play(0, "none"), next[1])).toBe(600);
    // A table can be given other numbers.
    const quick = defaultGames({
      afterLastCardMs: 1,
      afterCaptureMs: 2,
      afterCountMs: 4,
      deal: { roundMs: 0, endMs: 0 },
    }).get("charbarg")!.pauseAfter!;
    expect(quick([play(0, "none"), ended, ...next] as never)).toBe(5);
    expect(quick([play(2, "none"), ended, ...next] as never)).toBe(6);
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
    // With a winner the match is over in that step, as at the end of a
    // hand: the capture and the count, and no time for the "per shodam".
    expect(
      wait(
        play(2, "none"),
        said(1),
        { type: "handEnded" },
        {
          type: "matchEnded",
        },
      ),
    ).toBe(TIMING.afterCaptureMs + TIMING.afterCountMs);
  });
});
