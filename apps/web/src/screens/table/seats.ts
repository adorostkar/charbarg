import type { GameMessage, TableInfo } from "@charbarg/protocol";
import { useI18n } from "../../i18n/I18n.tsx";
import { seatAt, type Side } from "./common.ts";

/** Who is in a seat, as the cloth shows it. */
export interface SeatFace {
  kind: "person" | "bot" | "empty";
  /** The name to show: of the person, or the word for a bot or an empty seat. */
  name: string;
  /** A bot that plays for a person who left: the name of that person. */
  standsInFor: string | null;
  /** A person with no open connection to the table. */
  away: boolean;
  /**
   * A player who left the game, where no bot took the seat: the server
   * plays the cards of this player to the end of the hand.
   */
  left?: boolean;
}

/** The words of the page for a bot and for an empty seat. */
export interface SeatWords {
  bot: string;
  empty: string;
  /**
   * The name of one bot among several: "Bot 1", "Bot 2". Without it
   * every bot has the same name.
   */
  botN?: (number: number) => string;
}

/**
 * The name of the bot in a table seat. Where more than one bot sits at
 * the table they are numbered in the order of their seats.
 */
function botName(
  table: TableInfo,
  tableSeat: number,
  words: SeatWords,
): string {
  const bots = table.seats.flatMap((seat, at) =>
    seat.kind === "bot" ? [at] : [],
  );
  return bots.length > 1 && words.botN
    ? words.botN(bots.indexOf(tableSeat) + 1)
    : words.bot;
}

/** The face of a table seat. `words` gives the names of a bot and of an empty seat. */
export function seatFace(
  table: TableInfo,
  tableSeat: number,
  words: SeatWords,
): SeatFace {
  const seat = table.seats[tableSeat];
  if (seat?.kind === "person") {
    return {
      kind: "person",
      name: seat.user.name,
      standsInFor: null,
      away: !seat.connected,
    };
  }
  if (seat?.kind === "bot") {
    return {
      kind: "bot",
      name: botName(table, tableSeat, words),
      standsInFor: seat.standsInFor?.name ?? null,
      away: false,
    };
  }
  return { kind: "empty", name: words.empty, standsInFor: null, away: false };
}

/** A seat with a person in it, for pictures that have only names. */
export function personFace(name: string): SeatFace {
  return { kind: "person", name, standsInFor: null, away: false };
}

function useSeatWords(): SeatWords {
  const { t } = useI18n();
  return {
    bot: t("bot"),
    empty: t("emptySeat"),
    botN: (number) => t("botN", number),
  };
}

/** Who is in each table seat, with the words of the page for a bot and an empty seat. */
export function useSeatFaces(
  table: TableInfo,
): (tableSeat: number) => SeatFace {
  const words = useSeatWords();
  return (tableSeat) => seatFace(table, tableSeat, words);
}

/** The part of a `game` message that says who plays which game seat. */
export interface GameSeats {
  /** `seatMap[gameSeat]` is the table seat. */
  seatMap: readonly number[];
  /** Who started the game in each game seat, and who left since. */
  players?: GameMessage["players"];
}

/** Who plays a game seat, as the cloth shows it beside the cards of that seat. */
export interface GameFace extends SeatFace {
  /**
   * The table seat where this player sits now, for the speaker mark.
   * `null` when the player is not in that seat any more.
   */
  tableSeat: number | null;
}

/**
 * The face of a game seat: the player the cards of that seat belong to.
 * This is the player who started the game there, whoever sits in that
 * seat of the table now. A person who leaves in a hand frees the seat
 * at once, and another person may sit down and wait for the next hand.
 *
 * - The person is still there: the face of the table seat.
 * - A bot took the seat for a person who left: that bot, "for Mina".
 * - The person left and no bot plays: the name, marked `left`.
 *
 * With no `game`, or a message that does not name the players, it is
 * the face of the table seat.
 */
export function gameFace(
  table: TableInfo,
  game: GameSeats | null,
  gameSeat: number,
  words: SeatWords,
): GameFace {
  const tableSeat = game?.seatMap[gameSeat] ?? gameSeat;
  const atTable = { ...seatFace(table, tableSeat, words), tableSeat };
  const player = game?.players?.[gameSeat];
  if (!player) return atTable;
  const seat = table.seats[tableSeat];
  const gone = { standsInFor: null, away: false, tableSeat: null };
  if (player.user === null) {
    return seat?.kind === "bot"
      ? atTable
      : { ...gone, kind: "bot", name: words.bot };
  }
  const { id, name } = player.user;
  if (!player.left) {
    return seat?.kind === "person" && seat.user.id === id
      ? atTable
      : { ...gone, kind: "person", name };
  }
  return seat?.kind === "bot" && seat.standsInFor?.id === id
    ? atTable
    : { ...gone, kind: "person", name, left: true };
}

/** Who plays each game seat. See `gameFace`. */
export function useGameFaces(
  table: TableInfo,
  game: GameSeats | null,
): (gameSeat: number) => GameFace {
  const words = useSeatWords();
  return (gameSeat) => gameFace(table, game, gameSeat, words);
}

/** The seat the cloth is drawn from when no game is in play: mine, or seat 0. */
export function viewerTableSeat(table: TableInfo): number {
  return table.you.seat ?? 0;
}

/**
 * The table seat at a side of the cloth when no game is in play, seen
 * from my seat. `null` for a side with no seat.
 */
export function tableSeatAt(table: TableInfo, side: Side): number | null {
  return seatAt(side, viewerTableSeat(table), table.seats.length);
}

/**
 * The table seat where a bot plays for this person: they were away too
 * long, or they left the match. `null` when no bot plays for them.
 */
export function standInSeat(table: TableInfo, userId: string): number | null {
  const seat = table.seats.findIndex(
    (one) => one.kind === "bot" && one.standsInFor?.id === userId,
  );
  return seat === -1 ? null : seat;
}

/**
 * The game seat where a bot plays for this person. A game draws the
 * cloth from this seat for them, as if they still sat there: their old
 * seat is at the bottom, with the bot in it.
 */
export function standInGameSeat(
  table: TableInfo,
  seatMap: readonly number[] | null,
  userId: string,
): number | null {
  const tableSeat = standInSeat(table, userId);
  if (tableSeat === null || seatMap === null) return tableSeat;
  const gameSeat = seatMap.indexOf(tableSeat);
  return gameSeat === -1 ? null : gameSeat;
}
