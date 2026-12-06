import {
  HOKM_SHUFFLE_LEVELS,
  SHUFFLE_LEVELS,
  type ShuffleLevel,
} from "@charbarg/engine";
import {
  GAME_RULES,
  type GameId,
  type PublicUser,
  type TableInfo,
} from "@charbarg/protocol";
import type { MessageKey } from "../../i18n/messages.ts";

/**
 * One line of who owes whom: `from` owes `amount` to `to`.
 * The amount is in the smallest unit of the site currency.
 * This shape is not in the protocol yet.
 */
export interface Debt {
  from: PublicUser;
  to: PublicUser;
  amount: number;
}

/** The filter of the table list: one game, or all of them. */
export type GameFilter = "all" | GameId;

/** The greeting follows the time of day. */
export function greetingKey(now: Date): MessageKey {
  const hour = now.getHours();
  if (hour >= 5 && hour < 12) return "helloMorning";
  if (hour >= 12 && hour < 18) return "helloAfternoon";
  return "helloEvening";
}

/** The table where I sit, if any. A person sits at one table at most. */
export function myTable(tables: readonly TableInfo[]): TableInfo | null {
  return tables.find((table) => table.you.seat !== null) ?? null;
}

/**
 * The table where a bot plays in my seat: I was away too long, or I
 * left the match. The result there still counts for me.
 */
export function botTable(
  tables: readonly TableInfo[],
  meId: string,
): TableInfo | null {
  return (
    tables.find(
      (table) =>
        table.you.seat === null &&
        table.seats.some(
          (seat) => seat.kind === "bot" && seat.standsInFor?.id === meId,
        ),
    ) ?? null
  );
}

/**
 * The tables of the list: all but the one where I sit, and the one
 * where a bot plays for me (`meId` given). Those are my tables.
 *
 * A table I am invited to stands first, the newest invite at the top.
 * The others keep the order of the server.
 */
export function otherTables(
  tables: readonly TableInfo[],
  filter: GameFilter,
  meId?: string,
): TableInfo[] {
  const held = meId === undefined ? null : botTable(tables, meId);
  const list = tables.filter(
    (table) =>
      table.you.seat === null &&
      table !== held &&
      (filter === "all" || table.game === filter),
  );
  const invitedAt = (table: TableInfo) => table.you.invited?.at ?? null;
  return [
    ...list
      .filter((table) => invitedAt(table) !== null)
      .sort((a, b) => invitedAt(b)! - invitedAt(a)!),
    ...list.filter((table) => invitedAt(table) === null),
  ];
}

export function freeSeats(table: TableInfo): number {
  return table.seats.filter((seat) => seat.kind === "empty").length;
}

/**
 * The one button of a table row. The server says what I may do:
 * - `invite`: it is my own table.
 * - `sit`: a seat is free for me. A 21 table lets people sit down while a
 *   hand is in play, so the server allows it there too.
 * - `watch`: everything else.
 */
export function rowAction(table: TableInfo): "invite" | "sit" | "watch" {
  if (table.you.isHost && table.you.canInvite) return "invite";
  if (table.you.canSit) return "sit";
  return "watch";
}

/** What the money of a table means: a stake, a buy-in, or nothing. */
export function stakeKind(game: GameId) {
  return GAME_RULES[game].stake;
}

/**
 * The line under the greeting: how many tables are open, and whether I
 * sit at one. English needs its own text for none and for one.
 */
export function openTablesKey(
  seated: boolean,
  others: number,
  /** A bot plays for me at a table. */
  bot = false,
): MessageKey {
  if (bot && seated) {
    return others === 0 ? "ot_hello0" : others === 1 ? "ot_hello1" : "ot_hello";
  }
  if (bot) {
    return others === 0 ? "sb_hello0" : others === 1 ? "sb_hello1" : "sb_hello";
  }
  if (seated) {
    return others === 0 ? "helloSub0" : others === 1 ? "helloSub1" : "helloSub";
  }
  return others === 0
    ? "em_helloSub"
    : others === 1
      ? "helloSubFree1"
      : "helloSubFree";
}

/**
 * The rules of a Shelem table that differ from the rules the game has
 * when nothing is chosen. `strict`: a bid that is made scores only the
 * bid. `double`: a bid that fails costs double at most, not triple.
 */
export function shelemRulesOf(
  table: Pick<TableInfo, "game" | "options">,
): ("strict" | "double")[] {
  if (table.game !== "shelem") return [];
  const rules: ("strict" | "double")[] = [];
  if (table.options.strictMode === true) rules.push("strict");
  if (table.options.triplePenalty === false) rules.push("double");
  return rules;
}

/**
 * The levels of shuffle a person may choose for a new table of each
 * game, as the game takes them. Shelem has all three. Hokm has no
 * "barely": with it the side of the Hakem wins too many hands. A game
 * that is not here always shuffles in full.
 */
const SHUFFLE_CHOICES: Partial<Record<GameId, readonly ShuffleLevel[]>> = {
  hokm: HOKM_SHUFFLE_LEVELS,
  shelem: SHUFFLE_LEVELS,
};

/**
 * The levels of shuffle to choose from at a table of this game. Empty:
 * the game always shuffles in full, and the form has no such field.
 */
export function shuffleChoices(game: GameId): readonly ShuffleLevel[] {
  return SHUFFLE_CHOICES[game] ?? [];
}

/**
 * How much the cards are shuffled at a table, from its settings. A
 * table that says nothing, or a game with no such setting, shuffles in
 * full.
 *
 * It reads what the table has, not what the form offers today: a Hokm
 * table that was opened with "barely" before that choice went away
 * still says so.
 */
export function shuffleOf(
  table: Pick<TableInfo, "game" | "options">,
): ShuffleLevel {
  if (shuffleChoices(table.game).length === 0) return "full";
  const level = SHUFFLE_LEVELS.find((one) => one === table.options.shuffle);
  return level ?? "full";
}
