import { describe, expect, it } from "vitest";
import {
  charbarg,
  charbargBot,
  createRng,
  seedRng,
  type Card,
  type CharbargAction,
  type CharbargState,
  type CharbargView,
  type Rng,
} from "../../../src/index.ts";
import { handState } from "./support.ts";

const rng = createRng(seedRng("any"));

/** What the bot plays from this hand on this table, as seat 0 of two. */
function botMove(
  hand: Card[],
  table: Card[],
  overrides: Partial<CharbargState> = {},
) {
  const state = handState({ hands: [hand, ["5D"]], table, ...overrides });
  const { card, capture } = charbargBot(charbarg.view(state, 0), rng);
  return [card, ...capture];
}

describe("Charbarg bot", () => {
  it("captures when it can", () => {
    expect(botMove(["4H", "9S"], ["7H", "KD", "QS"])).toEqual(["4H", "7H"]);
  });

  it("takes the capture with the most points", () => {
    // The ace can take the ten of diamonds or the ten of hearts.
    expect(botMove(["AS", "9S"], ["TH", "TD", "KD"])).toEqual(["AS", "TD"]);
    // The five can take a five and an ace, or a four and a two.
    expect(botMove(["5H"], ["4D", "2H", "5S", "AD", "KD"])).toEqual([
      "5H",
      "5S",
      "AD",
    ]);
  });

  it("takes a club when two captures are the same in points", () => {
    expect(botMove(["4H", "9S"], ["7H", "7C", "KD"])).toEqual(["4H", "7C"]);
  });

  it("clears the table for a sur", () => {
    // The six takes both cards. The nine would take only the two.
    expect(botMove(["9S", "6H"], ["3D", "2H"])).toEqual(["6H", "3D", "2H"]);
    expect(botMove(["9S", "QH"], ["QD"])).toEqual(["QH", "QD"]);
  });

  it("does not go for a sur in the last round, where it does not count", () => {
    // The three clears the table. The eight of clubs wins a club.
    expect(botMove(["3D", "8C"], ["5S", "3H"])).toEqual(["3D", "5S", "3H"]);
    expect(botMove(["3D", "8C"], ["5S", "3H"], { stock: [] })).toEqual([
      "8C",
      "3H",
    ]);
  });

  it("uses a jack on a table with points", () => {
    expect(botMove(["JS", "9H"], ["TD", "AS", "4C"])).toEqual([
      "JS",
      "TD",
      "AS",
      "4C",
    ]);
  });

  it("keeps a jack when the table is poor", () => {
    expect(botMove(["JS", "9H"], ["KD", "3S"])).toEqual(["9H"]);
  });

  it("does not put a jack on an empty table", () => {
    expect(botMove(["JS", "8H"], [])).toEqual(["8H"]);
    expect(botMove(["8H", "JS"], ["KD", "QS"])).toEqual(["8H"]);
  });

  it("puts down a card with no points when it cannot capture", () => {
    expect(botMove(["AS", "9H", "2C"], ["KD", "5S"])).toEqual(["9H"]);
    expect(botMove(["TD", "8C", "8H"], ["KD", "5S"])).toEqual(["8H"]);
  });

  it("does not leave a table that the next player can clear", () => {
    // With the five, the table is 4 + 5: a two would clear it.
    expect(botMove(["5S", "9H"], ["4D"])).toEqual(["9H"]);
    expect(botMove(["9H", "5S"], ["4D"])).toEqual(["9H"]);
    // In the last round a clear table is no sur, so it does not matter.
    expect(botMove(["3S", "9C"], ["4D"], { stock: [] })).toEqual(["3S"]);
    expect(botMove(["3S", "9C"], ["4D"])).toEqual(["9C"]);
  });

  it("says per shodam as soon as it may", () => {
    // 55 points and 7 clubs: 62 for sure, with any play.
    const full: Partial<CharbargState> = {
      score: [55, 40],
      captured: [["3C", "4C", "5C", "6C", "7C", "8C", "9C"], []],
    };
    const view = charbarg.view(
      handState({ hands: [["9H", "KS"], ["5D"]], table: ["4D"], ...full }),
      0,
    );
    expect(charbargBot(view, rng)).toMatchObject({ perShodam: true });
    // With one point less it just plays.
    const notYet = handState({
      hands: [["9H", "KS"], ["5D"]],
      table: ["4D"],
      ...full,
      score: [54, 40],
    });
    expect(charbargBot(charbarg.view(notYet, 0), rng)).not.toHaveProperty(
      "perShodam",
    );
  });

  it("says per shodam with the play that gives it the most points", () => {
    const full: Partial<CharbargState> = {
      score: [55, 40],
      captured: [["3C", "4C", "5C", "6C", "7C", "8C", "9C"], []],
    };
    // The ten takes an ace. The four would take a seven with no points.
    expect(botMove(["4S", "TS"], ["7D", "AH", "KD"], full)).toEqual([
      "TS",
      "AH",
    ]);
    // It does not keep a jack for later: the jack and the ace are 2.
    expect(botMove(["TS", "JS"], ["AH", "KD", "QD"], full)).toEqual([
      "JS",
      "AH",
    ]);
    // 49 points: the six clears the table for a sur and takes the ace
    // too. The ten would take only the ace.
    const view = charbarg.view(
      handState({
        hands: [["TS", "6S"], ["5D"]],
        table: ["AH", "4D"],
        score: [49, 40],
        captured: [["3C", "4C", "5C", "6C", "7C", "8C", "9C"], []],
        surs: [1, 0],
      }),
      0,
    );
    expect(view.legalActions.filter((a) => a.perShodam)).toHaveLength(2);
    expect(charbargBot(view, rng)).toEqual({
      type: "play",
      card: "6S",
      capture: ["AH", "4D"],
      perShodam: true,
    });
  });

  it("refuses to act for a spectator or a seat with nothing to do", () => {
    const state = handState({ hands: [["7C"], ["8C"]] });
    expect(() => charbargBot(charbarg.view(state, "spectator"), rng)).toThrow();
    expect(() => charbargBot(charbarg.view(state, 1), rng)).toThrow();
  });

  it("wins most matches against a player that plays any legal card", () => {
    const anyCard = (view: CharbargView, random: Rng): CharbargAction =>
      view.legalActions[random.int(view.legalActions.length)]!;
    let wins = 0;
    for (let i = 0; i < 40; i++) {
      const random = createRng(seedRng(`random-${i}`));
      let { state } = charbarg.create({
        seatCount: 2,
        options: {},
        seed: `bot-match-${i}`,
      });
      // The bot sits at seat 0 in one half of the matches.
      const botSeat = i % 2;
      for (let step = 0; charbarg.result(state) === null; step++) {
        if (step > 5000) throw new Error("the match does not end");
        const seat = state.turn!;
        const view = charbarg.view(state, seat);
        const action =
          seat === botSeat ? charbargBot(view, random) : anyCard(view, random);
        state = charbarg.apply(state, seat, action).state;
      }
      if (charbarg.result(state)!.winner === botSeat) wins += 1;
    }
    expect(wins).toBeGreaterThanOrEqual(32);
  });
});
