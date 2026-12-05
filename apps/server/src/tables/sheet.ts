import type {
  PublicUser,
  SheetHand,
  SheetPlayer,
  TableSheet,
} from "@charbarg/protocol";

/** How many of the last hands a table keeps on its sheet. */
const HANDS_KEPT = 10;

/** What a player bought in for, and what they took away. */
interface Totals {
  buyIns: number;
  boughtIn: number;
  leftWith: number;
}

/**
 * A player who left while their chips were in a hand. The hand is played
 * to its end for them. Then they get what is left.
 */
export interface Leaver {
  gameSeat: number;
  /** The person, or `null` for a bot. */
  user: PublicUser | null;
  /** The buy-ins of the stay that just ended. 0 for a bot. */
  buyIns: number;
  boughtIn: number;
  /** The chips they had before the hand. */
  chips: number;
}

/**
 * The part of the score sheet that the seats do not hold. The table
 * saves it as JSON. It holds no hidden cards.
 */
export interface StoredSheet {
  /** How many hands were played at the table. */
  handCount: number;
  /** The last hands, oldest first. */
  hands: SheetHand[];
  /** The stays that are over, added up per person. */
  gone: (Totals & { user: PublicUser })[];
  /** All the bots that sat at the table, added up. */
  bots: Totals;
  leaving: Leaver[];
}

/** The chips of a seat that count for the sheet. */
export type SheetSeat =
  | { kind: "empty" }
  | {
      kind: "person";
      user: PublicUser;
      chips: number | null;
      buyIns: number;
      boughtIn: number;
    }
  | { kind: "bot"; chips: number | null };

export function emptySheet(): StoredSheet {
  return {
    handCount: 0,
    hands: [],
    gone: [],
    bots: { buyIns: 0, boughtIn: 0, leftWith: 0 },
    leaving: [],
  };
}

const add = (a: Totals, b: Totals): Totals => ({
  buyIns: a.buyIns + b.buyIns,
  boughtIn: a.boughtIn + b.boughtIn,
  leftWith: a.leftWith + b.leftWith,
});

/**
 * A stay is over: a person or a bot (`user` is `null`) took their chips
 * and left the seat. Returns the new sheet.
 */
export function withStayOver(
  sheet: StoredSheet,
  user: PublicUser | null,
  stay: Totals,
): StoredSheet {
  if (user === null) return { ...sheet, bots: add(sheet.bots, stay) };
  const before = sheet.gone.find((line) => line.user.id === user.id);
  return {
    ...sheet,
    gone: [
      ...sheet.gone.filter((line) => line !== before),
      // The newest name of the person.
      { ...add(before ?? { buyIns: 0, boughtIn: 0, leftWith: 0 }, stay), user },
    ],
  };
}

/** A hand is over: it goes on the sheet as the newest hand. */
export function withHand(
  sheet: StoredSheet,
  hand: Omit<SheetHand, "number">,
): StoredSheet {
  const number = sheet.handCount + 1;
  return {
    ...sheet,
    handCount: number,
    hands: [...sheet.hands, { ...hand, number }].slice(-HANDS_KEPT),
  };
}

/** The score sheet as the people at the table see it. */
export function sheetFor(sheet: StoredSheet, seats: SheetSeat[]): TableSheet {
  const line = (
    user: PublicUser | null,
    seat: number | null,
    totals: Totals,
    chips: number | null,
  ): SheetPlayer => ({
    user,
    seat,
    buyIns: totals.buyIns,
    boughtIn: totals.boughtIn,
    chips,
    leftWith: totals.leftWith,
    net: totals.leftWith + (chips ?? 0) - totals.boughtIn,
  });
  const none: Totals = { buyIns: 0, boughtIn: 0, leftWith: 0 };
  const players: SheetPlayer[] = [];

  // The people at the table, with their earlier stays added.
  const seated = new Set<string>();
  seats.forEach((seat, index) => {
    if (seat.kind !== "person") return;
    seated.add(seat.user.id);
    const earlier = sheet.gone.find((gone) => gone.user.id === seat.user.id);
    players.push(
      line(
        seat.user,
        index,
        add(earlier ?? none, { ...seat, leftWith: 0 }),
        seat.chips ?? 0,
      ),
    );
  });

  // The people who left. One who left in the hand in play still has
  // chips in it: they show until the hand is over.
  const away = new Map<
    string,
    { user: PublicUser; totals: Totals; chips: number | null }
  >();
  for (const gone of sheet.gone) {
    if (seated.has(gone.user.id)) continue;
    away.set(gone.user.id, { user: gone.user, totals: gone, chips: null });
  }
  for (const leaver of sheet.leaving) {
    if (leaver.user === null) continue;
    const before = away.get(leaver.user.id);
    away.set(leaver.user.id, {
      user: leaver.user,
      totals: add(before?.totals ?? none, { ...leaver, leftWith: 0 }),
      chips: (before?.chips ?? 0) + leaver.chips,
    });
  }
  for (const { user, totals, chips } of away.values()) {
    players.push(line(user, null, totals, chips));
  }

  // All the bots as one line, so that the lines of a poker table add up
  // to zero.
  const botChips = [
    ...seats.flatMap((seat) => (seat.kind === "bot" ? [seat.chips ?? 0] : [])),
    ...sheet.leaving.flatMap((leaver) =>
      leaver.user === null ? [leaver.chips] : [],
    ),
  ];
  if (sheet.bots.buyIns > 0) {
    players.push(
      line(
        null,
        null,
        sheet.bots,
        botChips.length > 0
          ? botChips.reduce((sum, chips) => sum + chips, 0)
          : null,
      ),
    );
  }
  return { players, hands: sheet.hands };
}
