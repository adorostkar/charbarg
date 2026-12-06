import { tableSides, type TableInfo } from "@charbarg/protocol";

/*
 * Who plays with whom at a table, and what changed when the host
 * arranged the seats. The people who sit across from each other are one
 * side (`tableSides` of the protocol). The server sends no message of
 * its own for a change: the page reads it from the table before and
 * the table after.
 */

/** How the host arranges the seats: the two calls of the server. */
export interface ArrangeSeats {
  /**
   * Two seats change places. With a free seat as one of them, a person
   * moves there. The answer is the table as it is after it.
   */
  swap: (a: number, b: number) => Promise<TableInfo>;
  /** All seats are mixed at random. The answer is the table after it. */
  mix: () => Promise<TableInfo>;
}

/**
 * The sides of a table: for each side, its table seats. `null` where
 * every seat plays for itself.
 */
export function sidesOf(
  table: Pick<TableInfo, "game" | "seats">,
): number[][] | null {
  return tableSides(table.game, table.seats.length);
}

/** The person in a table seat, or `null` for a seat with no person. */
function personAt(table: Pick<TableInfo, "seats">, seat: number) {
  const info = table.seats[seat];
  return info?.kind === "person" ? info.user : null;
}

/**
 * Who plays with whom, as one text to compare two tables with: the
 * people of each side, whatever their seats are. A table with no sides
 * has every person alone.
 */
export function pairsKey(table: Pick<TableInfo, "game" | "seats">): string {
  const sides = sidesOf(table) ?? table.seats.map((_, seat) => [seat]);
  return sides
    .map((side) =>
      side
        .map((seat) => personAt(table, seat)?.id ?? "")
        .sort()
        .join("+"),
    )
    .sort()
    .join(" / ");
}

/**
 * Did the host arrange the seats between these two pictures of a
 * table? The same people sit at it, and at least one of them sits in
 * another seat. A person who came or went is not that.
 */
export function seatsArranged(
  before: Pick<TableInfo, "seats">,
  after: Pick<TableInfo, "seats">,
): boolean {
  const where = (table: Pick<TableInfo, "seats">) =>
    table.seats.map((_, seat) => personAt(table, seat)?.id ?? "");
  const [was, is] = [where(before), where(after)];
  if (was.length !== is.length) return false;
  if ([...was].sort().join() !== [...is].sort().join()) return false;
  return was.some((id, seat) => id !== is[seat]);
}

/**
 * The person who plays with the person in this seat, or `null`: the
 * table has no sides, or the seat of the partner has no person.
 */
export function partnerOf(
  table: Pick<TableInfo, "game" | "seats">,
  seat: number,
): { id: string; name: string } | null {
  const side = sidesOf(table)?.find((one) => one.includes(seat));
  const other = side?.find((one) => one !== seat);
  return other === undefined ? null : personAt(table, other);
}
