import { aceHighValue, suitOf, type Card, type Suit } from "../core/cards.ts";
import type { Seat } from "../core/game.ts";

/** One card played to a trick. The first play in a trick is the lead. */
export interface TrickPlay {
  seat: Seat;
  card: Card;
}

/** The seat that plays after this one. */
export function nextSeat(seat: Seat, seatCount: number): Seat {
  return (seat + 1) % seatCount;
}

/** The suit of the first card of the trick, or `null` if no card is played. */
export function ledSuit(plays: readonly TrickPlay[]): Suit | null {
  const lead = plays[0];
  return lead ? suitOf(lead.card) : null;
}

/**
 * The cards a hand may play to a trick. A player must follow the suit led
 * if they can. If they cannot, or if they lead, any card is allowed.
 */
export function followSuitCards(
  hand: readonly Card[],
  plays: readonly TrickPlay[],
): Card[] {
  const led = ledSuit(plays);
  const sameSuit = hand.filter((card) => suitOf(card) === led);
  return sameSuit.length > 0 ? sameSuit : [...hand];
}

/**
 * The play that wins the trick so far. The highest trump wins. If no trump
 * was played, the highest card of the suit led wins. The ace is high.
 * Pass `null` as trump for a trick with no trump suit.
 */
export function winningPlay(
  plays: readonly TrickPlay[],
  trump: Suit | null,
): TrickPlay {
  const [lead, ...rest] = plays;
  if (!lead) throw new Error("a trick with no cards has no winner");
  let best = lead;
  for (const play of rest) {
    const suit = suitOf(play.card);
    const bestSuit = suitOf(best.card);
    const wins =
      suit === bestSuit
        ? aceHighValue(play.card) > aceHighValue(best.card)
        : suit === trump;
    if (wins) best = play;
  }
  return best;
}
