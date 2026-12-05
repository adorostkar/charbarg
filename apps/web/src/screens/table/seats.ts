import type { TableInfo } from "@charbarg/protocol";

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
