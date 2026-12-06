import { createHash } from "node:crypto";
import type { GameId, GameOptions } from "@charbarg/protocol";
import type { GameRegistry } from "./registry.ts";

/*
 * Deals that repeat, for tests in a browser. See TEST_DEAL_SEED in the
 * README. Nothing in here is used on a real site: there every game gets
 * a fresh secret seed.
 */

const hash = (...parts: (string | number)[]): string =>
  createHash("sha256").update(parts.join("\n")).digest("hex");

/**
 * The seed of a game on a test server with TEST_DEAL_SEED. It comes
 * from that setting, the game, and which game of its table it is: 1 for
 * the first game that was started at the table. Nothing else goes in,
 * so every table gets the same cards in its first game.
 */
export function testGameSeed(
  setting: string,
  game: GameId,
  gameNumber: number,
): string {
  return hash("charbarg test deal", setting, game, gameNumber);
}

/**
 * The seed of the bots of a game on such a server, so that they choose
 * the same every time. On a real site the bots have a random source of
 * their own, which has nothing to do with the cards.
 */
export function testBotSeed(gameSeed: string): string {
  return hash("charbarg test bots", gameSeed);
}

/**
 * The seed of a mix of the seats on such a server, so that a story
 * knows who sits where after it. It comes from the setting, the game,
 * and which mix of its table it is: 1 for the first.
 */
export function testSeatSeed(
  setting: string,
  game: GameId,
  mixNumber: number,
): string {
  return hash("charbarg test seats", setting, game, mixNumber);
}

/** Lists longer than this are cut in what `showTestDeal` gives. */
const SHOWN = 24;

/** A state without its random source, and with long lists cut. */
function shorten(value: unknown): unknown {
  if (Array.isArray(value)) {
    const shown = value.slice(0, SHOWN).map(shorten);
    return value.length > SHOWN
      ? [...shown, `... and ${value.length - SHOWN} more`]
      : shown;
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== "rng")
        .map(([key, inner]) => [key, shorten(inner)]),
    );
  }
  return value;
}

/**
 * What a game on a test server starts with: the state of the engine
 * right after the start, with all hidden cards. A person who writes a
 * test reads it to find a seed with the cards the test needs.
 */
export function showTestDeal(
  games: GameRegistry,
  deal: {
    /** The value of TEST_DEAL_SEED. */
    setting: string;
    game: GameId;
    variant: string | null;
    options: GameOptions;
    /** The stake or the buy-in of the table. */
    stake: number;
    /** How many seats the table has. */
    seats: number;
    /** The seats of the table that play. Others are empty. */
    players: number[];
    /** Which game of its table: 1 for the first. */
    gameNumber: number;
  },
): unknown {
  const entry = games.get(deal.game);
  if (!entry) throw new Error(`This server does not host ${deal.game}`);
  const settings = {
    variant: deal.variant,
    options: deal.options,
    stake: deal.stake,
    chipValue: entry.chips?.moneyPerChip?.({ decimals: 2 }, deal.stake) ?? null,
  };
  const chips = entry.chips?.buyIn(settings);
  const { step } = entry.start({
    ...settings,
    seats: Array.from({ length: deal.seats }, (_, seat) =>
      deal.players.includes(seat)
        ? { userId: null, ...(chips === undefined ? {} : { chips }) }
        : null,
    ),
    carry: null,
    seed: testGameSeed(deal.setting, deal.game, deal.gameNumber),
  });
  return shorten(step.state);
}
