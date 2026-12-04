import {
  aceHighValue,
  makeCard,
  rankOf,
  RANKS,
  suitOf,
  type Card,
} from "../../core/cards.ts";
import type { Bot, Seat } from "../../core/game.ts";
import { partnerOf } from "../../trick/teams.ts";
import { winningPlay } from "../../trick/trick.ts";
import { longestSuit } from "./hokm.ts";
import { HOKM_SEATS, type HokmTypes, type HokmView } from "./types.ts";

function pick(cards: readonly Card[], cost: (card: Card) => number): Card {
  const [first, ...rest] = cards;
  if (!first) throw new Error("no cards to choose from");
  return rest.reduce(
    (best, card) => (cost(card) < cost(best) ? card : best),
    first,
  );
}

const lowest = (cards: readonly Card[]) => pick(cards, aceHighValue);
const highest = (cards: readonly Card[]) =>
  pick(cards, (card) => -aceHighValue(card));

function chooseCard(view: HokmView, seat: Seat, cards: readonly Card[]): Card {
  const isTrump = (card: Card) => suitOf(card) === view.trump;

  // Cards the bot has seen: its own hand and every card played in this hand.
  const seen = new Set<Card>([
    ...view.hand,
    ...view.trick.map((play) => play.card),
    ...view.completedTricks.flatMap((t) => t.plays.map((play) => play.card)),
  ]);
  // A top card cannot be beaten by a higher card of its own suit.
  const isTop = (card: Card) =>
    RANKS.slice(RANKS.indexOf(rankOf(card)) + 1).every((rank) =>
      seen.has(makeCard(rank, suitOf(card))),
    );
  // The card that is the least loss: no trump and no top card if possible.
  const throwAway = () =>
    pick(
      cards,
      (card) =>
        (isTrump(card) ? 200 : isTop(card) ? 100 : 0) + aceHighValue(card),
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
  const isLast = view.trick.length === HOKM_SEATS - 1;
  const winners = cards.filter(
    (card) =>
      winningPlay([...view.trick, { seat, card }], view.trump).seat === seat,
  );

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
 * A simple Hokm bot. It picks its longest suit as trump. It leads cards
 * that cannot be beaten, wins a trick as cheaply as it can, leaves a trick
 * that its partner is winning, and throws away its lowest card otherwise.
 */
export const hokmBot: Bot<HokmTypes> = (view) => {
  if (view.viewer === "spectator") throw new Error("a spectator cannot act");
  if (view.legalActions.length === 0) {
    throw new Error(`seat ${view.viewer} has nothing to do`);
  }
  if (view.phase === "chooseTrump") {
    return { type: "chooseTrump", suit: longestSuit(view.hand) };
  }
  const cards = view.legalActions.flatMap((action) =>
    action.type === "playCard" ? [action.card] : [],
  );
  return { type: "playCard", card: chooseCard(view, view.viewer, cards) };
};
