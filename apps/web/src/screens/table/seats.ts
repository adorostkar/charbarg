import type { TableInfo } from "@charbarg/protocol";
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
}

/** The face of a table seat. `words` gives the names of a bot and of an empty seat. */
export function seatFace(
  table: TableInfo,
  tableSeat: number,
  words: { bot: string; empty: string },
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
      name: words.bot,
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

/** Who is in each table seat, with the words of the page for a bot and an empty seat. */
export function useSeatFaces(
  table: TableInfo,
): (tableSeat: number) => SeatFace {
  const { t } = useI18n();
  const words = { bot: t("bot"), empty: t("emptySeat") };
  return (tableSeat) => seatFace(table, tableSeat, words);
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
