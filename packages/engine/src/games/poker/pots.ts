import type { Seat } from "../../core/game.ts";

/** What one seat put in during a hand, and if it is still in the hand. */
export interface PotEntry {
  seat: Seat;
  /** All the chips the seat put in during this hand. */
  committed: number;
  folded: boolean;
}

/** The main pot or a side pot. */
export interface PokerPot {
  amount: number;
  /** The seats that can win this pot. */
  eligible: Seat[];
}

/** A share of a pot. */
export interface PotShare {
  seat: Seat;
  amount: number;
}

/** A pot that was won. */
export interface PokerPotResult extends PokerPot {
  winners: PotShare[];
}

/**
 * The part of the highest bet that no other seat matched. It goes back to
 * the seat that made it. `null` if every chip of the highest bet is
 * matched.
 */
export function uncalledBet(entries: readonly PotEntry[]): PotShare | null {
  const sorted = [...entries].sort((a, b) => b.committed - a.committed);
  const [top, second] = sorted;
  if (!top || top.folded) return null;
  const amount = top.committed - (second?.committed ?? 0);
  return amount > 0 ? { seat: top.seat, amount } : null;
}

/**
 * Split the chips into the main pot and the side pots. The main pot is
 * first. A seat that is all-in can win from each other seat only as much
 * as it put in itself. The chips of a seat that folded stay in the pots,
 * but that seat can win nothing.
 */
export function buildPots(entries: readonly PotEntry[]): PokerPot[] {
  const live = entries.filter((entry) => !entry.folded);
  const levels = [...new Set(live.map((entry) => entry.committed))]
    .filter((level) => level > 0)
    .sort((a, b) => a - b);
  const pots: PokerPot[] = [];
  let previous = 0;
  levels.forEach((level, i) => {
    // The last pot also takes any chips above its level, so none get lost.
    const top = i === levels.length - 1 ? Infinity : level;
    const amount = entries.reduce(
      (sum, { committed }) =>
        sum + Math.max(0, Math.min(committed, top) - previous),
      0,
    );
    pots.push({
      amount,
      eligible: live
        .filter((entry) => entry.committed >= level)
        .map((entry) => entry.seat),
    });
    previous = level;
  });
  return pots;
}

/**
 * Share a pot between its winners. If it cannot be split evenly, the odd
 * chips go one by one to the winners that come first in `order`. The
 * rules give `order` as the seats after the button, in play order.
 */
export function splitPot(
  amount: number,
  winners: readonly Seat[],
  order: readonly Seat[],
): PotShare[] {
  const inOrder = order.filter((seat) => winners.includes(seat));
  if (inOrder.length === 0) throw new Error("a pot needs a winner");
  const share = Math.floor(amount / inOrder.length);
  const oddChips = amount - share * inOrder.length;
  return inOrder.map((seat, i) => ({
    seat,
    amount: share + (i < oddChips ? 1 : 0),
  }));
}

/**
 * Give each pot to the best hand among the seats that can win it. Equal
 * hands share the pot. `score` gives the strength of the hand of a seat.
 */
export function awardPots(
  pots: readonly PokerPot[],
  score: (seat: Seat) => number,
  order: readonly Seat[],
): PokerPotResult[] {
  return pots.map((pot) => {
    const best = Math.max(...pot.eligible.map(score));
    const winners = pot.eligible.filter((seat) => score(seat) === best);
    return {
      amount: pot.amount,
      eligible: [...pot.eligible],
      winners: splitPot(pot.amount, winners, order),
    };
  });
}
