import {
  aceHighValue,
  standardDeck,
  suitOf,
  SUITS,
  type Card,
  type Suit,
} from "../core/cards.ts";
import type { Seat } from "../core/game.ts";
import type { Rng } from "../core/rng.ts";
import { shuffle } from "../core/shuffle.ts";
import { lowestCard, pickCard, winningCards } from "./choose.ts";
import { otherTeam, partnerOf, teamOf } from "./teams.ts";
import {
  followSuitCards,
  nextSeat,
  winningPlay,
  type TrickPlay,
} from "./trick.ts";

/**
 * How much the pack is shuffled before a deal.
 * - `full`: every order of the 52 cards is equally likely.
 * - `light`: the pack looks like a pack at a table, where the tricks of a
 *   hand were gathered and then shuffled a little by hand. Cards of one
 *   suit lie together more often, so hands have longer suits.
 * - `barely`: the same, but the pack is only cut, not shuffled.
 */
export const SHUFFLE_LEVELS = ["full", "light", "barely"] as const;
export type ShuffleLevel = (typeof SHUFFLE_LEVELS)[number];
/** A level that is not the full shuffle. */
export type LightShuffle = Exclude<ShuffleLevel, "full">;

/** How many overhand passes the pack gets at each level, before the cut. */
export const OVERHAND_PASSES: Record<LightShuffle, number> = {
  light: 3,
  barely: 0,
};
/** One overhand pass takes the pack apart in packets of 1 to this many cards. */
export const OVERHAND_PACKET_MAX = 9;

const SEATS = 4;

/**
 * Read a shuffle level from table settings, which may be any data. A
 * setting that is left out means the full shuffle.
 */
export function readShuffleLevel(value: unknown): ShuffleLevel {
  if (value === undefined) return "full";
  const level = SHUFFLE_LEVELS.find((item) => item === value);
  if (!level) {
    throw new Error(`shuffle must be one of: ${SHUFFLE_LEVELS.join(", ")}`);
  }
  return level;
}

/**
 * The cards in a fixed order: by suit, then from low to high.
 *
 * After a light shuffle, the order in which a seat got its cards says
 * something about the pack: cards that came together lay together, and
 * the cards next to them went to the seats next to it. So a game puts
 * every hand in this order after a light deal. Then a hand tells its owner
 * nothing more than the cards in it.
 */
export function sortedCards(cards: readonly Card[]): Card[] {
  const place = (card: Card) =>
    SUITS.indexOf(suitOf(card)) * 100 + aceHighValue(card);
  return [...cards].sort((a, b) => place(a) - place(b));
}

/** The suit a hand holds the most cards of. Ties go to the higher cards. */
function longSuit(hand: readonly Card[]): Suit {
  const strength = (suit: Suit) =>
    hand
      .filter((card) => suitOf(card) === suit)
      .reduce((sum, card) => sum + 100 + aceHighValue(card), 0);
  return SUITS.reduce((best, suit) =>
    strength(suit) > strength(best) ? suit : best,
  );
}

/**
 * The card a seat plays in the hand that nobody sees. The play is simple:
 * lead the top card of the longest suit, win a trick as cheaply as
 * possible, leave a trick that the partner is winning, and throw the
 * lowest card otherwise.
 */
function simpleCard(
  hand: readonly Card[],
  plays: readonly TrickPlay[],
  seat: Seat,
  trump: Suit,
): Card {
  if (plays.length === 0) {
    const suit = longSuit(hand);
    return pickCard(
      hand.filter((card) => suitOf(card) === suit),
      (card) => -aceHighValue(card),
    );
  }
  const cards = followSuitCards(hand, plays);
  const partnerWins = winningPlay(plays, trump).seat === partnerOf(seat);
  const winners = partnerWins ? [] : winningCards(cards, plays, seat, trump);
  return lowestCard(winners.length > 0 ? winners : cards, trump);
}

/**
 * Play a hand out in a simple way and gather the cards as a table does.
 * The result is the pack as it lies after the hand, top card first.
 *
 * Seat 0 leads the first trick, and its longest suit is trump. Each side
 * stacks the tricks it wins, in the order they are won, each trick in the
 * order it was played. At the end one stack goes on the other. Most tricks
 * hold four cards of one suit, so the pack is full of runs of one suit.
 *
 * `rest` are the cards that no seat got. They go under the stack of the
 * side that led first, like the cards a Shelem declarer puts down.
 */
export function gatherPlayedHand(
  hands: readonly (readonly Card[])[],
  rest: readonly Card[],
): Card[] {
  const left = hands.map((hand) => [...hand]);
  const first = left[0];
  if (left.length !== SEATS || !first) throw new Error("a hand needs 4 seats");
  const trump = longSuit(first);
  const stacks: [Card[], Card[]] = [[], []];
  let lead: Seat = 0;
  while (first.length > 0) {
    const plays: TrickPlay[] = [];
    let seat = lead;
    for (let i = 0; i < SEATS; i++) {
      const hand = left[seat]!;
      const card = simpleCard(hand, plays, seat, trump);
      hand.splice(hand.indexOf(card), 1);
      plays.push({ seat, card });
      seat = nextSeat(seat, SEATS);
    }
    const winner = winningPlay(plays, trump).seat;
    stacks[teamOf(winner)].push(...plays.map((play) => play.card));
    // The winner of a trick leads the next one.
    lead = winner;
  }
  const side = teamOf(0);
  return [...stacks[side], ...rest, ...stacks[otherTeam(side)]];
}

/**
 * One pass of an overhand shuffle, the shuffle most people do at a table.
 * Small packets are taken off the top of the pack, one after the other,
 * and each packet is dropped on top of the packets before it. So the
 * packets come out in the opposite order, but the cards inside a packet
 * stay as they were.
 */
export function overhandPass(pack: readonly Card[], rng: Rng): Card[] {
  const packets: Card[][] = [];
  let taken = 0;
  while (taken < pack.length) {
    const size = 1 + rng.int(OVERHAND_PACKET_MAX);
    packets.push(pack.slice(taken, taken + size));
    taken += size;
  }
  return packets.reverse().flat();
}

/**
 * Cut the pack once: lift some cards off the top and put them under the
 * rest. Every card is equally likely to be the new top card.
 */
export function cutPack(pack: readonly Card[], rng: Rng): Card[] {
  const at = rng.int(pack.length);
  return [...pack.slice(at), ...pack.slice(0, at)];
}

/**
 * Lay the pack in the order it is dealt, when the seat that gets the first
 * packet is not the first seat but the seat `turn` places after it.
 *
 * A pack is dealt in rounds: in round `i` each of the four seats gets
 * `rounds[i]` cards, one seat after the other. The cards left at the end
 * go to nobody. In the result, the first seat of every round gets the
 * cards that the seat `turn` places after it would have got.
 */
export function turnDeal(
  pack: readonly Card[],
  rounds: readonly number[],
  turn: number,
): Card[] {
  const result: Card[] = [];
  let taken = 0;
  for (const size of rounds) {
    for (let seat = 0; seat < SEATS; seat++) {
      const from = taken + ((seat + turn) % SEATS) * size;
      result.push(...pack.slice(from, from + size));
    }
    taken += SEATS * size;
  }
  return [...result, ...pack.slice(taken)];
}

/**
 * A pack for one deal at the `light` or `barely` level, in the order it is
 * dealt: `rounds[0]` cards to each of the four seats in turn, then
 * `rounds[1]` cards to each, and so on. The cards left at the end are for
 * the middle of the table.
 *
 * The pack is not made from the cards of a hand that people played: then
 * a player could guess cards from what they saw. It is made like this:
 * 1. A fresh pack gets a full shuffle and is dealt to four hands that
 *    nobody ever sees.
 * 2. These hands are played out in a simple way and the tricks are
 *    gathered, as at a table.
 * 3. That pack gets a light hand shuffle, or none, and is cut once at a
 *    random place.
 * 4. The seat that gets the first packet is chosen at random and stays
 *    hidden. So every seat has the same chance of every hand, and no seat
 *    or side can get better cards than another.
 *
 * Every deal is made this way, the first of a match too. No deal depends
 * on a deal before it. A game that deals this pack must put the cards of
 * every seat in a fixed order: see `sortedCards`.
 */
export function tablePack(
  rng: Rng,
  level: LightShuffle,
  rounds: readonly number[],
): Card[] {
  const handSize = rounds.reduce((sum, size) => sum + size, 0);
  const fresh = shuffle(standardDeck(), rng);
  const hands = Array.from({ length: SEATS }, (_, seat) =>
    fresh.slice(seat * handSize, (seat + 1) * handSize),
  );
  let pack = gatherPlayedHand(hands, fresh.slice(SEATS * handSize));
  for (let pass = 0; pass < OVERHAND_PASSES[level]; pass++) {
    pack = overhandPass(pack, rng);
  }
  pack = cutPack(pack, rng);
  return turnDeal(pack, rounds, rng.int(SEATS));
}
