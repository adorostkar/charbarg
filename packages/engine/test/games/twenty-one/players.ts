import {
  rankOf,
  twentyOneCardValue,
  twentyOneHandValue,
  type Rng,
  type TwentyOneAction,
  type TwentyOneLegal,
  type TwentyOneView,
} from "../../../src/index.ts";

/** A scripted player for the tests. Like a bot, it sees only its view. */
export type Player = (view: TwentyOneView, rng: Rng) => TwentyOneAction;

type BetRange = Extract<TwentyOneLegal, { type: "bet" }>;

function betRange(view: TwentyOneView): BetRange | undefined {
  return view.legalActions.find((legal) => legal.type === "bet");
}

/** A bet in the legal range, of `steps` steps above the smallest bet at most. */
function randomBet(range: BetRange, rng: Rng, steps: number): TwentyOneAction {
  const most = Math.min(steps, (range.max - range.min) / range.step);
  return { type: "bet", amount: range.min + range.step * rng.int(most + 1) };
}

const can = (view: TwentyOneView, type: TwentyOneAction["type"]) =>
  view.legalActions.some((legal) => legal.type === type);

/** The hand of the viewer that must act now. */
function ownHand(view: TwentyOneView) {
  if (view.viewer === "spectator" || !view.turn) throw new Error("no turn");
  return view.seats[view.viewer]!.hands[view.turn.hand]!;
}

/**
 * Plays close to the usual advice: small bets, no insurance, splits aces
 * and eights, doubles on 10 and 11, and hits a weak hand when the dealer
 * shows a strong card.
 */
export const carefulPlayer: Player = (view, rng) => {
  const range = betRange(view);
  if (range) return randomBet(range, rng, 9);
  if (view.phase === "insurance") return { type: "insurance", take: false };

  const hand = ownHand(view);
  const dealer = view.dealer.total;
  const first = rankOf(hand.cards[0]!);
  if (can(view, "split") && (first === "A" || first === "8")) {
    return { type: "split" };
  }
  if (can(view, "double") && !hand.soft && hand.total >= 10 && dealer < 10) {
    return { type: "double" };
  }
  if (hand.soft) return { type: hand.total <= 17 ? "hit" : "stand" };
  const standOn = dealer >= 7 ? 17 : 12;
  return { type: hand.total < standOn ? "hit" : "stand" };
};

/** Picks any legal action. Now and then it sits out. */
export const randomPlayer: Player = (view, rng) => {
  const range = betRange(view);
  if (range) {
    if (rng.int(6) === 0) return { type: "sitOut" };
    return randomBet(range, rng, Number.MAX_SAFE_INTEGER);
  }
  const legal = view.legalActions[rng.int(view.legalActions.length)]!;
  if (legal.type === "bet") throw new Error("a bet outside the bet phase");
  return legal;
};

/**
 * Puts as many chips on the table as it can: the biggest bet, insurance,
 * every split and every double. It runs out of chips often.
 */
export const wildPlayer: Player = (view) => {
  const range = betRange(view);
  if (range) return { type: "bet", amount: range.max };
  if (view.phase === "insurance") return { type: "insurance", take: true };
  if (can(view, "split")) return { type: "split" };
  const hand = ownHand(view);
  if (can(view, "double") && hand.total <= 11) return { type: "double" };
  return { type: hand.total < 17 ? "hit" : "stand" };
};

/** Splits every pair of the same points and never doubles. */
export const splitter: Player = (view, rng) => {
  const range = betRange(view);
  if (range) return randomBet(range, rng, 4);
  if (view.phase === "insurance") {
    return { type: "insurance", take: rng.int(2) === 0 };
  }
  if (can(view, "split")) return { type: "split" };
  const hand = ownHand(view);
  const [first, second] = hand.cards;
  const pair =
    hand.cards.length === 2 &&
    twentyOneCardValue(first!) === twentyOneCardValue(second!);
  if (pair && twentyOneHandValue(hand.cards).total >= 20) {
    return { type: "stand" };
  }
  return { type: hand.total < 15 ? "hit" : "stand" };
};
