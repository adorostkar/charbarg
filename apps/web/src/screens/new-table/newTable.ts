import { SHUFFLE_LEVELS, type ShuffleLevel } from "@charbarg/engine";
import {
  DEFAULT_TURN_SECONDS,
  GAME_RULES,
  seatRange,
  type CreateTableRequest,
  type GameId,
} from "@charbarg/protocol";
import type { Currency } from "../../i18n/format.ts";

/** What the person chose in the new-table form, before it is sent. */
export interface NewTableDraft {
  game: GameId;
  /** Only used by a game with variants. */
  variant: string | null;
  name: string;
  visibility: "open" | "private";
  botsAllowed: boolean;
  voice: boolean;
  timer: boolean;
  /** The stake or buy-in as typed, in whole units of the currency. */
  stakeText: string;
  /**
   * How many seats the table has, for a game that can have more or
   * fewer. `null`: the most seats the game allows.
   */
  seats: number | null;
  /** Poker: the two blinds as typed, in chips. */
  smallBlindText: string;
  bigBlindText: string;
  /** Shelem: a bid that is made scores only the bid. */
  shelemStrict: boolean;
  /** Shelem: a bid that fails can cost up to triple. */
  shelemTriple: boolean;
  /** Hokm and Shelem: how much the cards are shuffled before a deal. */
  shuffle: ShuffleLevel;
}

/** The games whose table has a choice of how much the cards are shuffled. */
const SHUFFLE_GAMES: readonly GameId[] = ["hokm", "shelem"];

/**
 * The levels of shuffle to choose from at a table of this game. Empty:
 * the game always shuffles in full, and the form has no such field.
 */
export function shuffleChoices(game: GameId): readonly ShuffleLevel[] {
  return SHUFFLE_GAMES.includes(game) ? SHUFFLE_LEVELS : [];
}

/**
 * How much the cards are shuffled at a table, from its settings. A
 * table that says nothing, or a game with no such setting, shuffles in
 * full.
 */
export function shuffleOf(table: {
  game: GameId;
  options: CreateTableRequest["options"];
}): ShuffleLevel {
  const level = shuffleChoices(table.game).find(
    (one) => one === table.options.shuffle,
  );
  return level ?? "full";
}

/**
 * Which fields the form shows for a game. The rules of the protocol decide.
 * - `variants`: the variants to choose from. Empty: no "Variant" field.
 * - `bots`: show "Empty seats".
 * - `stake`: "match" shows "Stake per match", "buy-in" shows "Buy-in",
 *   "none" shows no money field and the line "played for fun".
 */
export function fieldsFor(game: GameId) {
  const rules = GAME_RULES[game];
  return { variants: rules.variants, bots: rules.bots, stake: rules.stake };
}

/**
 * The numbers of seats to choose from, for the game and variant of a
 * draft. One number means that the game has no choice: no "Players" field.
 */
export function seatChoices(draft: NewTableDraft): number[] {
  const { min, max } = seatRange(draft.game, draft.variant);
  return Array.from({ length: max - min + 1 }, (_, index) => min + index);
}

/**
 * The number of seats of a draft: what was chosen if the game allows it,
 * else the most seats, as the server does when nothing is sent.
 */
export function seatsOf(draft: NewTableDraft): number {
  const choices = seatChoices(draft);
  return draft.seats !== null && choices.includes(draft.seats)
    ? draft.seats
    : choices.at(-1)!;
}

/** The form as it opens: the first game, open to all, bots, voice, no timer. */
export function startDraft(games: readonly GameId[]): NewTableDraft {
  const game = games[0] ?? "hokm";
  return {
    game,
    variant: fieldsFor(game).variants[0] ?? null,
    name: "",
    visibility: "open",
    botsAllowed: true,
    voice: true,
    timer: false,
    stakeText: "10",
    seats: null,
    smallBlindText: "1",
    bigBlindText: "2",
    // The settings of Shelem start as the rules of the game have them.
    shelemStrict: false,
    shelemTriple: true,
    shuffle: "full",
  };
}

/** Another game: keep the choices, and pick its first variant if it has any. */
export function withGame(draft: NewTableDraft, game: GameId): NewTableDraft {
  const { variants } = fieldsFor(game);
  const variant =
    draft.variant !== null && variants.includes(draft.variant)
      ? draft.variant
      : (variants[0] ?? null);
  return { ...draft, game, variant };
}

const PERSIAN_ZERO = "۰".charCodeAt(0);
const ARABIC_ZERO = "٠".charCodeAt(0);

/** People may type Persian or Arabic digits. Numbers are read in Latin. */
export function latinDigits(text: string): string {
  return text.replace(/[۰-۹٠-٩]/g, (digit) => {
    const code = digit.charCodeAt(0);
    return String(code - (code >= PERSIAN_ZERO ? PERSIAN_ZERO : ARABIC_ZERO));
  });
}

/**
 * The amount typed, in the smallest unit of the currency.
 * Anything that is not a whole number of zero or more counts as 0.
 */
export function amountFrom(text: string, currency: Currency): number {
  const units = Number.parseInt(latinDigits(text).trim(), 10);
  if (!Number.isFinite(units) || units < 0) return 0;
  return units * 10 ** currency.decimals;
}

/** A whole number of 1 or more as typed, or `null` for anything else. */
function wholeFrom(text: string): number | null {
  const clean = latinDigits(text).trim();
  if (!/^\d+$/.test(clean)) return null;
  const value = Number(clean);
  return Number.isSafeInteger(value) && value >= 1 ? value : null;
}

/**
 * The blinds of a poker table as typed: whole chips of 1 or more, and
 * the small blind is not more than the big blind. `null` if they are not.
 */
export function blindsOf(
  draft: NewTableDraft,
): { smallBlind: number; bigBlind: number } | null {
  const smallBlind = wholeFrom(draft.smallBlindText);
  const bigBlind = wholeFrom(draft.bigBlindText);
  if (smallBlind === null || bigBlind === null) return null;
  return smallBlind <= bigBlind ? { smallBlind, bigBlind } : null;
}

/**
 * The settings of the game, as the server takes them for that game:
 * the blinds of poker, the two rules of Shelem, the shuffle of Hokm and
 * Shelem, nothing for the others. A full shuffle is what a game does
 * when nothing is said, so it is not sent.
 */
export function optionsOf(draft: NewTableDraft): CreateTableRequest["options"] {
  if (draft.game === "poker") return blindsOf(draft) ?? {};
  const shuffle: CreateTableRequest["options"] =
    shuffleChoices(draft.game).length > 0 && draft.shuffle !== "full"
      ? { shuffle: draft.shuffle }
      : {};
  if (draft.game === "shelem") {
    return {
      strictMode: draft.shelemStrict,
      triplePenalty: draft.shelemTriple,
      ...shuffle,
    };
  }
  return shuffle;
}

/**
 * What the form sends to the server. Fields that a game does not show are
 * sent with the value the protocol asks for: no variant, no bots, no stake.
 */
export function toRequest(
  draft: NewTableDraft,
  currency: Currency,
  /** The name to use when the name box is empty. */
  defaultName: string,
): CreateTableRequest {
  const fields = fieldsFor(draft.game);
  return {
    game: draft.game,
    variant: fields.variants.length > 0 ? draft.variant : null,
    name: draft.name.trim() || defaultName,
    visibility: draft.visibility,
    botsAllowed: fields.bots && draft.botsAllowed,
    voice: draft.voice,
    turnSeconds: draft.timer ? DEFAULT_TURN_SECONDS : null,
    stake: fields.stake === "none" ? 0 : amountFrom(draft.stakeText, currency),
    options: optionsOf(draft),
    // Only a game with a choice of seats sends the number.
    ...(seatChoices(draft).length > 1 ? { seats: seatsOf(draft) } : {}),
  };
}
