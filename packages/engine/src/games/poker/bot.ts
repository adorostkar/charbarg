import {
  aceHighValue,
  standardDeck,
  suitOf,
  type Card,
} from "../../core/cards.ts";
import type { Bot } from "../../core/game.ts";
import type { Rng } from "../../core/rng.ts";
import { bestOmahaScore, bestScore, evaluateFive } from "./hand.ts";
import type { PokerTypes, PokerView } from "./types.ts";

/** How many random deals the bot tries to judge its hand. */
const SAMPLES = 60;

/**
 * The chance that the cards of the viewer beat one other hand at the
 * showdown. The bot does not know the other cards, so it deals them at
 * random many times, with the rest of the board, and counts how often it
 * wins. A tie counts as half a win. In Five-Card Draw it compares the
 * hand as it is now with five random cards.
 */
export function pokerWinChance(view: PokerView, rng: Rng): number {
  const known = new Set<Card>([...view.cards, ...view.board]);
  const unseen = standardDeck().filter((card) => !known.has(card));
  const hasBoard = view.variant !== "five-card-draw";
  const boardCards = hasBoard ? 5 - view.board.length : 0;
  const needed = boardCards + view.cards.length;
  const score = (hole: Card[], board: Card[]) =>
    view.variant === "omaha"
      ? bestOmahaScore(hole, board)
      : bestScore([...hole, ...board]);
  let wins = 0;
  for (let sample = 0; sample < SAMPLES; sample++) {
    // Move `needed` random cards to the front of the unseen cards.
    for (let i = 0; i < needed; i++) {
      const j = i + rng.int(unseen.length - i);
      const picked = unseen[j]!;
      unseen[j] = unseen[i]!;
      unseen[i] = picked;
    }
    const board = [...view.board, ...unseen.slice(0, boardCards)];
    const mine = score(view.cards, board);
    const theirs = score(unseen.slice(boardCards, needed), board);
    wins += mine > theirs ? 1 : mine === theirs ? 0.5 : 0;
  }
  return wins / SAMPLES;
}

/**
 * The cards to throw away in the draw. The bot keeps a hand that is a
 * straight or better. It keeps the cards of a pair, of two pairs and of
 * three of a kind, and changes the rest. With four cards to a flush or to
 * a straight it changes the fifth. With nothing, it keeps its two highest
 * cards if they are a jack or higher, or else only its highest card.
 */
export function pokerDrawDiscards(cards: readonly Card[]): Card[] {
  const hand = evaluateFive(cards);
  switch (hand.category) {
    case "pair":
      return hand.cards.slice(2);
    case "two-pair":
      return hand.cards.slice(4);
    case "three-of-a-kind":
      return hand.cards.slice(3);
    case "high-card":
      break;
    default:
      return [];
  }
  // Four cards of one suit: change the other card.
  const offSuit = cards.filter(
    (card) => cards.filter((o) => suitOf(o) === suitOf(card)).length === 1,
  );
  if (offSuit.length === 1) return offSuit;
  // Four cards in a row: change the card that does not fit.
  for (const odd of cards) {
    const values = cards.filter((c) => c !== odd).map(aceHighValue);
    if (Math.max(...values) - Math.min(...values) === 3) return [odd];
  }
  // The cards of a high-card hand are in order from high to low.
  const keep = hand.cards.filter((card) => aceHighValue(card) >= 11).length;
  return hand.cards.slice(Math.max(1, Math.min(2, keep)));
}

/**
 * A simple poker bot. It judges its hand by how often it beats a random
 * hand. It folds when the price of a call is too high for that chance,
 * and it never folds when it can check. It bets and raises with a strong
 * hand, about the size of the pot, and bluffs once in a while. It needs a
 * very strong hand to put all its chips in.
 */
export const pokerBot: Bot<PokerTypes> = (view, rng) => {
  if (view.viewer === "spectator") throw new Error("a spectator cannot act");
  const own = view.seats[view.viewer];
  if (!own || view.legalActions.length === 0) {
    throw new Error(`seat ${view.viewer} has nothing to do`);
  }
  if (view.legalActions.some((action) => action.type === "draw")) {
    return { type: "draw", discard: pokerDrawDiscards(view.cards) };
  }
  const call = view.legalActions.find((action) => action.type === "call");
  const raise = view.legalActions.find(
    (action) => action.type === "bet" || action.type === "raise",
  );
  const toCall = call?.amount ?? 0;
  const others = view.seats.filter((seat) => seat && !seat.folded).length - 1;
  const strength = pokerWinChance(view, rng);
  // With more seats in the hand, a hand must be better to go on.
  const crowd = 0.03 * (others - 1);

  if (toCall > 0) {
    // The share of the pot that the call pays for.
    const price = toCall / (view.totalPot + toCall);
    // A call for a big part of the stack needs a better hand.
    const risk = toCall / own.stack;
    // A very strong hand always goes on, at any price.
    const needed = Math.min(0.65, price + 0.1 + 0.25 * risk + crowd);
    if (strength < needed) return { type: "fold" };
  }

  if (raise) {
    // A raise over a real bet needs more than a bet or a raise of a blind.
    const strong = strength > (toCall > view.bigBlind ? 0.8 : 0.68) + crowd / 3;
    const bluff = toCall === 0 && rng.int(12) === 0;
    if (strong || bluff) {
      // From half the pot to the whole pot, on top of the call.
      const pot = view.totalPot + toCall;
      const size = Math.round((pot * (2 + rng.int(3))) / 4);
      const amount = view.currentBet + size;
      return {
        type: raise.type,
        amount: Math.max(raise.min, Math.min(raise.max, amount)),
      };
    }
  }
  return { type: toCall > 0 ? "call" : "check" };
};
