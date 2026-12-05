import {
  DEFAULT_TURN_SECONDS,
  GAME_RULES,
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
    options: {},
  };
}
