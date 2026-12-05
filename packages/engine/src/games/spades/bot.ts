import { aceHighValue, suitOf, type Card } from "../../core/cards.ts";
import type { Bot, Seat } from "../../core/game.ts";
import {
  isTopCard,
  lowestCard,
  pickCard,
  winningCards,
} from "../../trick/choose.ts";
import { partnerOf } from "../../trick/teams.ts";
import { winningPlay } from "../../trick/trick.ts";
import { isSpadesNil, type SpadesBid } from "./scoring.ts";
import { spadesTrickCount } from "./spades.ts";
import {
  SPADES_MAX_BID,
  SPADES_SEATS,
  type SpadesTypes,
  type SpadesView,
} from "./types.ts";

const isSpade = (card: Card) => suitOf(card) === "S";
const lowest = (cards: readonly Card[]) => pickCard(cards, aceHighValue);
const highest = (cards: readonly Card[]) =>
  pickCard(cards, (card) => -aceHighValue(card));

/**
 * The bid of the bot for a hand: the tricks it should win, where a half
 * trick counts as one. It bids Nil with a hand that should win nothing:
 * no ace, no king with a second card, and at most 3 low spades.
 */
export function spadesBotBid(hand: readonly Card[]): SpadesBid {
  const spadeCards = hand.filter(isSpade);
  const hasLowSpades =
    spadeCards.length <= 3 &&
    spadeCards.every((card) => aceHighValue(card) < aceHighValue("JS"));
  if (spadesTrickCount(hand) === 0 && hasLowSpades) return "nil";
  const tricks = Math.round(spadesTrickCount(hand));
  return Math.min(SPADES_MAX_BID, Math.max(1, tricks));
}

function chooseCard(
  view: SpadesView,
  seat: Seat,
  cards: readonly Card[],
): Card {
  const partner = partnerOf(seat);
  // A Nil is alive as long as the seat that bid it has won no trick.
  const hasLiveNil = (who: Seat) =>
    isSpadesNil(view.bids[who] ?? null) && view.tricksWon[who] === 0;

  // The bid of the team: the number bids of the two partners, and the
  // tricks that count for it.
  let teamBid = 0;
  let teamTricks = 0;
  for (const who of [seat, partner]) {
    const bid = view.bids[who];
    if (typeof bid !== "number") continue;
    teamBid += bid;
    teamTricks += view.tricksWon[who] ?? 0;
  }
  // A seat that bid Nil wants no trick. A team that made its bid wants no
  // more tricks, because they are bags.
  const wantsNoTrick =
    isSpadesNil(view.bids[seat] ?? null) || teamTricks >= teamBid;

  // Cards the bot has seen: its own hand and every card played in this hand.
  const seen = new Set<Card>([
    ...view.hand,
    ...view.trick.map((play) => play.card),
    ...view.completedTricks.flatMap((t) => t.plays.map((play) => play.card)),
  ]);
  // A top card cannot be beaten by a higher card of its own suit.
  const isTop = (card: Card) => isTopCard(card, seen);
  // The card that is the least loss: no spade and no top card if possible.
  const throwAway = () =>
    pickCard(
      cards,
      (card) =>
        (isSpade(card) ? 200 : isTop(card) ? 100 : 0) + aceHighValue(card),
    );

  if (view.trick.length === 0) {
    if (wantsNoTrick) return lowestCard(cards, "S");
    const tops = cards.filter(isTop);
    const sideTops = tops.filter((card) => !isSpade(card));
    if (sideTops.length > 0) return highest(sideTops);
    if (tops.length > 0) return highest(tops);
    return throwAway();
  }

  const best = winningPlay(view.trick, "S");
  const partnerWins = best.seat === partner;
  const isLast = view.trick.length === SPADES_SEATS - 1;
  const winners = winningCards(cards, view.trick, seat, "S");
  const losers = cards.filter((card) => !winners.includes(card));

  // Take the trick from a partner whose Nil is about to fail.
  if (partnerWins && hasLiveNil(partner) && winners.length > 0) {
    return lowest(winners);
  }
  if (wantsNoTrick) {
    // Get rid of the highest card that does not win the trick.
    if (losers.length > 0) {
      return pickCard(
        losers,
        (card) => -(2 * aceHighValue(card) + (isSpade(card) ? 1 : 0)),
      );
    }
    // The last seat wins for sure. A seat before it may still be beaten.
    return isLast ? highest(winners) : lowest(winners);
  }

  if (winners.length === 0) return throwAway();
  if (isLast) return partnerWins ? throwAway() : lowest(winners);
  // Do not take a trick from a partner who will most likely win it.
  if (partnerWins && isTop(best.card)) return throwAway();
  // Other seats still play. A top card of the winning suit is the safe win.
  const topWinners = winners.filter(
    (card) => isTop(card) && suitOf(card) === suitOf(best.card),
  );
  if (topWinners.length > 0) return lowest(topWinners);
  return partnerWins ? throwAway() : lowest(winners);
}

/**
 * A simple Spades bot. It always looks at its cards, so it never bids
 * Blind Nil. It bids the tricks its hand should win, or Nil with a hand
 * that should win nothing. Until its team has made its bid, it leads cards
 * that cannot be beaten and wins a trick as cheaply as it can. After that,
 * and when it bid Nil, it stays away from tricks. It takes a trick from a
 * partner whose Nil is about to fail.
 */
export const spadesBot: Bot<SpadesTypes> = (view) => {
  const seat = view.viewer;
  if (seat === "spectator") throw new Error("a spectator cannot act");
  if (view.legalActions.length === 0) {
    throw new Error(`seat ${seat} has nothing to do`);
  }
  if (view.phase === "bidding") {
    if (!view.looked[seat]) return { type: "look" };
    return { type: "bid", bid: spadesBotBid(view.hand) };
  }
  const cards = view.legalActions.flatMap((action) =>
    action.type === "playCard" ? [action.card] : [],
  );
  return { type: "playCard", card: chooseCard(view, seat, cards) };
};
