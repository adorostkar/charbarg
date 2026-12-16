import {
  type Bot,
  charbarg,
  charbargBot,
  type Game,
  type GameTypes,
  hokm,
  hokmBot,
  shelem,
  shelemBot,
  spades,
  spadesBot,
  type Step,
} from "@charbarg/engine";
import {
  dealMs,
  dealRounds,
  type GameId,
  type GameOptions,
  hakemSearchMs,
  shelemAllPassedMs,
  trickGameMs,
  trumpSceneMs,
  type SeatRange,
} from "@charbarg/protocol";
import { TIMING } from "../timing.ts";
import { hostPoker } from "./poker.ts";
import { hostedTwentyOne } from "./twenty-one.ts";

/** Who holds a seat when a game starts. */
export interface SeatedPlayer {
  /** The person in the seat, or `null` for a bot. */
  userId: string | null;
  /** At a table with chips: the chips the seat brings to this game. */
  chips?: number;
}

/** The settings of a table that a game may need. */
export interface TableSettings {
  variant: string | null;
  /** The settings the host of the table chose. */
  options: GameOptions;
  /** The stake or the buy-in, in the smallest unit of the currency. */
  stake: number;
  /**
   * What one chip is worth at this table, in the smallest unit of the
   * currency. 0 for play chips. `null` at a table where chips are not
   * money. It is set once, when the table is opened.
   */
  chipValue: number | null;
}

/** What the end of a game leaves at its table. */
export interface GameEnd<Carry> {
  /** What the next game at this table must know. */
  carry: Carry;
  /**
   * At a table with chips: the chips of each game seat after the game.
   * `null` for a game seat with nobody.
   */
  chips?: (number | null)[];
  /**
   * Free chips that the game gave to a game seat, such as the refill of
   * 21. They are in `chips` already. The table counts them as a buy-in.
   */
  given?: (number | null)[];
  /** What the score sheet says about this game. Plain JSON, no secrets. */
  summary?: unknown;
  /**
   * At a table of hands: extra time to show the end of this game, in
   * milliseconds, before the wait for the next hand begins.
   */
  showMs?: number;
}

/** What a game gets from its table to start. */
export interface GameStart<Carry> extends TableSettings {
  /**
   * One entry per seat of the table. `null` for a seat that does not
   * play: it is empty, or its player has no chips.
   */
  seats: (SeatedPlayer | null)[];
  /**
   * What the game before left behind at this table, or `null` for the
   * first game. See `HostedGame.finish`.
   */
  carry: Carry | null;
  /** A fresh secret seed. It must never reach a browser. */
  seed: string;
}

/** A game that was started. */
export interface StartedGame<T extends GameTypes> {
  step: Step<T>;
  /**
   * `seatMap[gameSeat]` is the table seat of that game seat. A game that
   * wants no holes puts only the taken seats here. A game that keeps one
   * game seat per table seat puts 0, 1, 2, ... here.
   */
  seatMap: number[];
}

/**
 * A game the server can host. To add a game to the site, register it
 * here. The table host needs nothing else.
 *
 * `start` and `finish` are the small piece between a table and the
 * engine. A match game like Hokm needs nothing from the table but its
 * seats: see `plainGame`. A game of hands like 21 or poker lives on from
 * hand to hand: chips, a shoe of cards, the dealer button. That data is
 * the `Carry`. The server keeps it with the table and never sends it to a
 * browser.
 */
export interface HostedGame<T extends GameTypes = GameTypes, Carry = unknown> {
  id: GameId;
  game: Game<T>;
  /** Plays a bot seat. Without it, a bot plays the default action. */
  bot?: Bot<T>;
  /**
   * - `match`: one game from sitting down to the end, like a Hokm match.
   *   Nobody joins while it is in play.
   * - `hands`: one game is one hand, like in 21 or poker. Hands follow
   *   each other. People sit down and leave between hands.
   */
  mode: "match" | "hands";
  /**
   * How many seats a table of this game can have. Without it, the range
   * of the game itself counts. A game needs its own answer when a table
   * has more seats than the fewest players (21), or when a variant has
   * fewer seats than the game (poker).
   */
  seats?(variant: string | null): SeatRange;
  /** Start the next game at a table. Throws if the setup is not valid. */
  start(input: GameStart<Carry>): StartedGame<T>;
  /**
   * Called when a game was played to its end. Returns what it leaves at
   * the table. Without it, nothing is carried over.
   */
  finish?(input: {
    state: T["state"];
    result: T["result"];
    /** The public events of the last step. */
    events: T["event"][];
    /** The seats this game was started with: who played where. */
    seats: (SeatedPlayer | null)[];
    seatMap: number[];
    carry: Carry | null;
  }): GameEnd<Carry>;
  /**
   * For a game that is played with chips which stay at the table from
   * hand to hand (21, poker). The table keeps the chips of each seat and
   * the score sheet. Such a game gives `chips` back from `finish`.
   */
  chips?: {
    /**
     * The chips a player gets on sitting down, and on buying in again.
     * Throws if the settings of the table are not valid.
     */
    buyIn(table: TableSettings): number;
    /**
     * The most chips a seat may bring into a game, if the game has such
     * a limit. A table with a seat over it starts no game: it waits,
     * and says why (`stopped` in the info of the table).
     */
    maxStack?: number;
    /**
     * For a game where chips are money: what one chip is worth, in the
     * smallest unit of the site currency. It may be 0 for play chips.
     * The table asks once, when it is opened, and keeps the answer: a
     * later change of the site currency does not change a table. With
     * it, every stay of a person at the table is written to
     * `poker_visits` when it ends. Without it, the chips are only chips.
     */
    moneyPerChip?(currency: { decimals: number }, stake: number): number;
  };
  /**
   * How long to wait after these events before the next turn starts, in
   * milliseconds. It leaves people time to see the end of a trick or of a
   * hand. The default is no wait.
   */
  pauseAfter?(events: T["event"][]): number;
}

/**
 * The `start` of a game that needs only its seats: the taken seats sit
 * next to each other in the game, and the settings of the table are the
 * settings of the game.
 */
export function plainStart<T extends GameTypes>(
  game: Game<T>,
): HostedGame<T, never>["start"] {
  return ({ seats, options, seed }) => {
    const seatMap = seats.flatMap((seat, index) => (seat ? [index] : []));
    return {
      step: game.create({ seatCount: seatMap.length, options, seed }),
      seatMap,
    };
  };
}

/** How many seats a table of this game and variant can have. */
export function tableSeats(
  entry: HostedGame,
  variant: string | null,
): SeatRange {
  return (
    entry.seats?.(variant) ?? {
      min: entry.game.minSeats,
      max: entry.game.maxSeats,
    }
  );
}

/** The games of one server, by id. */
export class GameRegistry {
  readonly #games = new Map<GameId, HostedGame>();

  register<T extends GameTypes, Carry>(entry: HostedGame<T, Carry>): this {
    // The host treats states, views, actions and carried data as plain
    // data, so it does not need the types of each game.
    this.#games.set(entry.id, entry as unknown as HostedGame);
    return this;
  }

  get(id: GameId): HostedGame | undefined {
    return this.#games.get(id);
  }

  ids(): GameId[] {
    return [...this.#games.keys()];
  }
}

/** The waits of the games, in milliseconds. See `TIMING`. */
export interface GameWaits {
  afterTrickMs: number;
  afterHandMs: number;
  afterCaptureMs: number;
  afterSurMs: number;
  afterLastCardMs: number;
  afterCountMs: number;
  perShodamLevelMs: number;
  shelemAllPassed: { callsMs: number; noteMs: number };
  trumpScene: { shownMs: number; moveMs: number };
  deal: { roundMs: number; endMs: number };
  hakemSearch: { startMs: number; cardMs: number; doneMs: number };
  pokerHandEnd: { boardCardMs: number; showdownMs: number };
}

/**
 * The wait of a trick game: for a trick that was won, and on top of it
 * for a hand that ended. The last trick of a hand is a trick too: the
 * page holds it before it shows the result of the hand. The engine
 * deals the next hand in the same step that ends a hand, so the end of
 * a hand is known from the events.
 */
function trickWaits(waits: GameWaits) {
  return (events: { type: string }[]): number =>
    trickGameMs(
      {
        trickWon: events.some((event) => event.type === "trickWon"),
        handEnded: events.some((event) => event.type === "handEnded"),
      },
      { trickMs: waits.afterTrickMs, handMs: waits.afterHandMs },
    );
}

/**
 * Hokm and Shelem: the wait of a step in which the trump is chosen. The
 * page shows the suit before anyone plays on. It makes no difference
 * who chose it, a person or a bot.
 */
function trumpWait(waits: GameWaits) {
  return (events: { type: string }[]): number =>
    events.some((event) => event.type === "trumpChosen")
      ? trumpSceneMs(waits.trumpScene)
      : 0;
}

/**
 * Hokm, Shelem, Spades and Charbarg: the wait of a step in which cards
 * are dealt. The page shows the packets go out round by round. The deal
 * is the last thing a step shows, so this is added to the other waits
 * of the step. A step can deal more than once: Hokm deals 4 and 4 after
 * the trump.
 */
function dealWait(waits: GameWaits) {
  const isDeal = (event: {
    type: string;
  }): event is { type: "dealt"; count: number } => event.type === "dealt";
  return (events: { type: string }[]): number => {
    let rounds = 0;
    for (const event of events) {
      if (isDeal(event)) rounds += dealRounds(event.count);
    }
    return dealMs(rounds, waits.deal);
  };
}

/**
 * The games this server hosts. The waits for people come from `TIMING`.
 * A test can give shorter ones, to play a whole match in a moment.
 */
export function defaultGames(shorter: Partial<GameWaits> = {}): GameRegistry {
  const waits: GameWaits = { ...TIMING, ...shorter };
  const deal = dealWait(waits);
  return new GameRegistry()
    .register({
      id: "hokm",
      game: hokm,
      bot: hokmBot,
      mode: "match",
      start: plainStart(hokm),
      pauseAfter(events) {
        // The match starts with the search for the first Hakem. The page
        // shows it card by card. Then the first 5 cards are dealt, and
        // the first turn counts after both.
        for (const event of events) {
          if (event.type === "hakemChosen") {
            return (
              hakemSearchMs(event.draws.length, waits.hakemSearch) +
              deal(events)
            );
          }
        }
        // The Hakem named the trump: the scene, then the last 4 and 4
        // cards, then the Hakem leads. After a hand: its end, then the
        // first 5 cards of the next one.
        return (
          trumpWait(waits)(events) + trickWaits(waits)(events) + deal(events)
        );
      },
    })
    .register({
      id: "shelem",
      game: shelem,
      bot: shelemBot,
      mode: "match",
      // The settings of the table (strict mode, triple penalty) are the
      // settings of the game. The game refuses what it does not know.
      start: plainStart(shelem),
      pauseAfter(events) {
        // Nobody bid, and the cards were dealt again in the same step.
        // The page shows that, then the new deal, before anyone can
        // call.
        if (events.some((event) => event.type === "allPassed")) {
          return shelemAllPassedMs(waits.shelemAllPassed) + deal(events);
        }
        // The first card of the declarer made the trump: the next seat
        // plays after the scene. After a hand: its end, then the deal
        // of the next one.
        return (
          trumpWait(waits)(events) + trickWaits(waits)(events) + deal(events)
        );
      },
    })
    .register({
      id: "spades",
      game: spades,
      bot: spadesBot,
      mode: "match",
      start: plainStart(spades),
      // After a hand: its end, then the deal of the next one.
      pauseAfter: (events) => trickWaits(waits)(events) + deal(events),
    })
    .register({
      id: "charbarg",
      game: charbarg,
      bot: charbargBot,
      mode: "match",
      // 2, 3 or 4 play: as many as the table has seats.
      start: plainStart(charbarg),
      pauseAfter(events) {
        // The hands were empty, and 4 new cards went to each seat: the
        // deal comes after everything else of the step.
        const dealt = deal(events);
        // "Per shodam" with the best sides level: the hand goes on, and
        // the page shows the count first. (With a winner the match is
        // over, and the step has `handEnded`.)
        const level = events.some(
          (event) => event.type === "perShodam" && event.winner === null,
        );
        const shown = level ? waits.perShodamLevelMs : 0;
        const played = events.find((event) => event.type === "cardPlayed");
        const took = played !== undefined && played.captured.length > 0;
        // What the card did. A sur is a capture that gets a longer
        // look. So does a capture that took a sur away from another
        // side.
        const capture = !took
          ? 0
          : played.sur === "none"
            ? waits.afterCaptureMs
            : waits.afterSurMs;
        // The end of a hand: the page holds the last card, then shows
        // the count, then the deal of the next hand. A last card that
        // took nothing is held too, only here.
        if (events.some((event) => event.type === "handEnded")) {
          return (
            (took ? capture : waits.afterLastCardMs) +
            waits.afterCountMs +
            dealt
          );
        }
        return shown + capture + dealt;
      },
    })
    .register(hostedTwentyOne)
    .register(hostPoker(waits.pokerHandEnd));
}
