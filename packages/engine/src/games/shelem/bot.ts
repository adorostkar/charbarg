import { aceHighValue, rankOf, suitOf, type Card } from "../../core/cards.ts";
import type { Bot, Seat } from "../../core/game.ts";
import { isTopCard, pickCard, winningCards } from "../../trick/choose.ts";
import { partnerOf } from "../../trick/teams.ts";
import { winningPlay } from "../../trick/trick.ts";
import { SHELEM_HAND_POINTS, shelemCardPoints } from "./scoring.ts";
import {
  isShelemLastCall,
  shelemDiscard,
  shelemFirstLead,
  shelemTrumpSuit,
} from "./shelem.ts";
import {
  SHELEM_BID_STEP,
  SHELEM_MIN_BID,
  SHELEM_REDEAL_LIMIT,
  SHELEM_SEATS,
  type ShelemAction,
  type ShelemTypes,
  type ShelemView,
} from "./types.ts";

const lowest = (cards: readonly Card[]) => pickCard(cards, aceHighValue);
const highest = (cards: readonly Card[]) =>
  pickCard(cards, (card) => -aceHighValue(card));

/**
 * The highest bid the bot makes with this hand, or `null` if it passes.
 * The bot counts the tricks it hopes to win with its longest suit as
 * trump. It hopes for some help from its partner and from the widow.
 */
export function shelemBidLimit(
  hand: readonly Card[],
): number | "shelem" | null {
  const trump = shelemTrumpSuit(hand);
  let tricks = 0;
  for (const card of hand) {
    const suit = suitOf(card);
    const length = hand.filter((other) => suitOf(other) === suit).length;
    const rank = rankOf(card);
    if (rank === "A") tricks += 1;
    else if (rank === "K" && length > 1) tricks += suit === trump ? 1 : 0.5;
  }
  // Every trump after the third is most likely a trick too.
  const trumps = hand.filter((card) => suitOf(card) === trump).length;
  tricks += Math.max(0, trumps - 3);

  if (tricks >= 11) return "shelem";
  const points = 70 + 12 * tricks;
  const limit = Math.min(
    SHELEM_HAND_POINTS,
    Math.floor(points / SHELEM_BID_STEP) * SHELEM_BID_STEP,
  );
  return limit >= SHELEM_MIN_BID ? limit : null;
}

function chooseCall(view: ShelemView, seat: Seat): ShelemAction {
  const bids = view.legalActions.flatMap((action) =>
    action.type === "bid" ? [action.bid] : [],
  );
  const lowestBid = bids[0];
  if (lowestBid === undefined) return { type: "pass" };
  // If the three seats after the dealer pass, the cards are dealt again.
  // After too many redeals the third of them bids, so that bots cannot
  // pass for ever.
  const endRedeals =
    isShelemLastCall(view.bidding) && view.redeals >= SHELEM_REDEAL_LIMIT;
  if (endRedeals) return { type: "bid", bid: lowestBid };

  const limit = shelemBidLimit(view.hand);
  if (limit === null) return { type: "pass" };
  if (limit === "shelem") {
    return bids.includes(limit)
      ? { type: "bid", bid: limit }
      : { type: "pass" };
  }
  // Do not bid against a partner who holds the highest bid.
  const high = view.bidding.findLast((call) => call.bid !== "pass");
  if (high && high.seat === partnerOf(seat)) return { type: "pass" };
  return typeof lowestBid === "number" && lowestBid <= limit
    ? { type: "bid", bid: lowestBid }
    : { type: "pass" };
}

function chooseCard(
  view: ShelemView,
  seat: Seat,
  cards: readonly Card[],
): Card {
  // The declarer's first card makes trump.
  if (view.trump === null) return shelemFirstLead(view.hand);
  const isTrump = (card: Card) => suitOf(card) === view.trump;

  // Cards the bot has seen: its own cards and every card played in this hand.
  const seen = new Set<Card>([
    ...view.hand,
    ...view.discard,
    ...view.trick.map((play) => play.card),
    ...view.completedTricks.flatMap((t) => t.plays.map((play) => play.card)),
  ]);
  // A top card cannot be beaten by a higher card of its own suit.
  const isTop = (card: Card) => isTopCard(card, seen);
  const keep = (card: Card) => (isTrump(card) ? 400 : isTop(card) ? 200 : 0);
  // The card that is the least loss: no trump, no top card and no points.
  const throwAway = () =>
    pickCard(
      cards,
      (card) => keep(card) + 4 * shelemCardPoints(card) + aceHighValue(card),
    );
  // A gift for a trick the partner wins: the card with the most points.
  const givePoints = () =>
    pickCard(
      cards,
      (card) => keep(card) - 4 * shelemCardPoints(card) + aceHighValue(card),
    );

  if (view.trick.length === 0) {
    const tops = cards.filter(isTop);
    const sideTops = tops.filter((card) => !isTrump(card));
    if (sideTops.length > 0) return highest(sideTops);
    if (tops.length > 0) return highest(tops);
    return throwAway();
  }

  const best = winningPlay(view.trick, view.trump);
  const partnerWins = best.seat === partnerOf(seat);
  const isLast = view.trick.length === SHELEM_SEATS - 1;
  // The partner is sure to win if no seat after this one can beat the card.
  const partnerIsSafe = partnerWins && (isLast || isTop(best.card));
  const winners = winningCards(cards, view.trick, seat, view.trump);

  if (partnerIsSafe) return givePoints();
  if (winners.length === 0) return throwAway();
  if (isLast) return lowest(winners);
  // Other seats still play. A top card of the winning suit is the safe win.
  const topWinners = winners.filter(
    (card) => isTop(card) && suitOf(card) === suitOf(best.card),
  );
  if (topWinners.length > 0) return lowest(topWinners);
  return partnerWins ? throwAway() : lowest(winners);
}

/**
 * A simple Shelem bot. It bids as long as its hand looks good enough, and
 * it does not bid against its partner. With a weak hand it passes, also
 * when that deals the cards again, but not for ever: after 3 redeals of a
 * hand the seat before the dealer makes the lowest bid. It puts down tens,
 * fives and low cards, and leads its longest suit to make it trump. In
 * play it leads cards that cannot be beaten, wins a trick as cheaply as it
 * can, gives points to a trick that its partner wins, and keeps points
 * away from the other team.
 */
export const shelemBot: Bot<ShelemTypes> = (view) => {
  const seat = view.viewer;
  if (seat === "spectator") throw new Error("a spectator cannot act");
  if (view.legalActions.length === 0) {
    throw new Error(`seat ${seat} has nothing to do`);
  }
  if (view.phase === "bidding") return chooseCall(view, seat);
  if (view.phase === "discard") {
    return { type: "discard", cards: shelemDiscard(view.hand) };
  }
  const cards = view.legalActions.flatMap((action) =>
    action.type === "playCard" ? [action.card] : [],
  );
  return { type: "playCard", card: chooseCard(view, seat, cards) };
};
