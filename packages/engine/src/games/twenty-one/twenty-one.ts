import { rankOf, type Card } from "../../core/cards.ts";
import { cloneData } from "../../core/clone.ts";
import {
  IllegalActionError,
  type Game,
  type Seat,
  type Step,
} from "../../core/game.ts";
import { createRng, seedRng, type Rng } from "../../core/rng.ts";
import {
  isTwentyOneNatural,
  TWENTY_ONE,
  twentyOneCardValue,
  twentyOneHandValue,
} from "./hand.ts";
import {
  drawFromTwentyOneShoe,
  isWholeTwentyOneShoe,
  newTwentyOneShoe,
  TWENTY_ONE_CUT,
  type TwentyOneShoe,
} from "./shoe.ts";
import {
  TWENTY_ONE_BET_STEP,
  TWENTY_ONE_DEALER_STANDS_ON,
  TWENTY_ONE_MAX_BET,
  TWENTY_ONE_MAX_HANDS,
  TWENTY_ONE_MIN_BET,
  TWENTY_ONE_SEATS,
  TWENTY_ONE_STARTING_CHIPS,
  type TwentyOneAction,
  type TwentyOneEvent,
  type TwentyOneHand,
  type TwentyOneLegal,
  type TwentyOneOutcome,
  type TwentyOneResult,
  type TwentyOneRoundSetup,
  type TwentyOneSeat,
  type TwentyOneState,
  type TwentyOneTypes,
} from "./types.ts";

/** What the rules work on while they apply one action. */
interface Round {
  state: TwentyOneState;
  events: TwentyOneEvent[];
  rng: Rng;
}

function playerAt(state: TwentyOneState, seat: Seat): TwentyOneSeat {
  const player = state.seats[seat];
  if (!player) throw new Error(`no player at seat ${seat}`);
  return player;
}

/** The seats of the players, in play order. */
function playerSeats(state: TwentyOneState): Seat[] {
  return state.seats.flatMap((player, seat) => (player ? [seat] : []));
}

/** The seats of the players that have a hand in this round. */
function seatsWithHands(state: TwentyOneState): Seat[] {
  return playerSeats(state).filter(
    (seat) => playerAt(state, seat).hands.length > 0,
  );
}

function newHand(
  cards: Card[],
  bet: number,
  fromSplit: boolean,
): TwentyOneHand {
  return {
    cards,
    bet,
    doubled: false,
    fromSplit,
    done: false,
    outcome: null,
    net: 0,
  };
}

/** A Blackjack: 21 with the first two cards, and not after a split. */
function isBlackjack(hand: TwentyOneHand): boolean {
  return !hand.fromSplit && isTwentyOneNatural(hand.cards);
}

function isBust(hand: TwentyOneHand): boolean {
  return twentyOneHandValue(hand.cards).total > TWENTY_ONE;
}

/** The next card of the shoe. An empty shoe gets the discards, shuffled. */
function draw({ state, events, rng }: Round): Card {
  const { card, shuffled } = drawFromTwentyOneShoe(state.shoe, rng);
  if (shuffled) events.push({ type: "shuffled", midRound: true });
  return card;
}

/** Pay every hand and end the round. */
function settle({ state, events }: Round): void {
  const dealer = twentyOneHandValue(state.dealer.cards).total;
  const dealerBlackjack = isTwentyOneNatural(state.dealer.cards);

  const outcomeOf = (hand: TwentyOneHand): TwentyOneOutcome => {
    const total = twentyOneHandValue(hand.cards).total;
    if (total > TWENTY_ONE) return "bust";
    if (isBlackjack(hand)) return dealerBlackjack ? "push" : "blackjack";
    if (dealerBlackjack) return "lose";
    if (dealer > TWENTY_ONE || total > dealer) return "win";
    return total === dealer ? "push" : "lose";
  };
  const netOf = (outcome: TwentyOneOutcome, bet: number): number => {
    if (outcome === "blackjack") return (bet * 3) / 2;
    if (outcome === "win") return bet;
    return outcome === "push" ? 0 : -bet;
  };

  for (const seat of playerSeats(state)) {
    const player = playerAt(state, seat);
    player.hands.forEach((hand, index) => {
      hand.done = true;
      hand.outcome = outcomeOf(hand);
      hand.net = netOf(hand.outcome, hand.bet);
      player.stack += hand.bet + hand.net;
      player.net += hand.net;
      const { outcome, net } = hand;
      events.push({ type: "handSettled", seat, hand: index, outcome, net });
    });
    if (player.insurance) {
      // Insurance pays 2 to 1 if the dealer has a Blackjack.
      const net = dealerBlackjack ? player.insurance * 2 : -player.insurance;
      player.stack += player.insurance + net;
      player.net += net;
      events.push({ type: "insuranceSettled", seat, net });
    }
    if (player.stack < TWENTY_ONE_MIN_BET) {
      // Too few chips for the next bet: a free refill.
      player.refill = TWENTY_ONE_STARTING_CHIPS - player.stack;
      player.stack = TWENTY_ONE_STARTING_CHIPS;
      events.push({ type: "refilled", seat, amount: player.refill });
    }
  }

  state.phase = "finished";
  state.turn = null;
  events.push({ type: "roundEnded", seats: seatResults(state) });
}

function showHoleCard({ state, events }: Round): void {
  const card = state.dealer.cards[1];
  if (!card) throw new Error("the dealer has no hole card");
  state.dealer.holeHidden = false;
  events.push({ type: "holeCardShown", card });
}

/** The dealer turns the hole card and takes cards up to 17 or more. */
function playDealer(round: Round): void {
  const { state, events } = round;
  state.turn = null;
  showHoleCard(round);
  // A bust hand has lost and a Blackjack has won, whatever the dealer
  // draws. The dealer takes cards only if another hand is still in play.
  const mustDraw = seatsWithHands(state).some((seat) =>
    playerAt(state, seat).hands.some(
      (hand) => !isBust(hand) && !isBlackjack(hand),
    ),
  );
  if (mustDraw) {
    // The dealer stands on every 17, also on a soft 17.
    while (
      twentyOneHandValue(state.dealer.cards).total < TWENTY_ONE_DEALER_STANDS_ON
    ) {
      const card = draw(round);
      state.dealer.cards.push(card);
      events.push({ type: "dealerDrew", card });
    }
  }
  settle(round);
}

/** Give the turn to the first hand that is not done. If none, the dealer plays. */
function nextTurn(round: Round): void {
  const { state } = round;
  for (const seat of seatsWithHands(state)) {
    const hand = playerAt(state, seat).hands.findIndex((h) => !h.done);
    if (hand >= 0) {
      state.phase = "play";
      state.turn = { seat, hand };
      return;
    }
  }
  playDealer(round);
}

/** The dealer looks at the hole card. A Blackjack ends the round at once. */
function peek(round: Round): void {
  const blackjack = isTwentyOneNatural(round.state.dealer.cards);
  round.events.push({ type: "dealerPeeked", blackjack });
  if (blackjack) {
    showHoleCard(round);
    settle(round);
  } else {
    nextTurn(round);
  }
}

/** Two cards to every player with a bet, and two to the dealer. */
function deal(round: Round): void {
  const { state, events } = round;
  const seats = playerSeats(state).filter((seat) => playerAt(state, seat).bet);
  // Nobody plays: the round is over with no cards dealt.
  if (seats.length === 0) return settle(round);

  for (const seat of seats) {
    const player = playerAt(state, seat);
    player.hands = [newHand([], player.bet ?? 0, false)];
  }
  for (const faceDown of [false, true]) {
    for (const seat of seats) {
      const card = draw(round);
      playerAt(state, seat).hands[0]!.cards.push(card);
      events.push({ type: "cardDealt", to: seat, card });
    }
    const card = draw(round);
    state.dealer.cards.push(card);
    events.push({
      type: "cardDealt",
      to: "dealer",
      card: faceDown ? null : card,
    });
  }
  state.dealer.holeHidden = true;
  for (const seat of seats) {
    const hand = playerAt(state, seat).hands[0]!;
    hand.done = isBlackjack(hand);
  }

  const upCard = state.dealer.cards[0]!;
  if (rankOf(upCard) === "A") {
    // Insurance is half the bet. A player with too few chips is not asked.
    let asked = false;
    for (const seat of seats) {
      const player = playerAt(state, seat);
      const canPay = player.stack >= (player.bet ?? 0) / 2;
      player.insurance = canPay ? null : 0;
      asked ||= canPay;
    }
    if (asked) {
      state.phase = "insurance";
      return;
    }
  }
  // The dealer peeks only when a Blackjack is possible.
  if (twentyOneCardValue(upCard) === 10 || rankOf(upCard) === "A") peek(round);
  else nextTurn(round);
}

function placeBet(round: Round, seat: Seat, amount: number): void {
  const { state, events } = round;
  const player = playerAt(state, seat);
  player.bet = amount;
  player.stack -= amount;
  events.push(
    amount > 0 ? { type: "betPlaced", seat, amount } : { type: "satOut", seat },
  );
  const allChose = playerSeats(state).every(
    (s) => playerAt(state, s).bet !== null,
  );
  if (allChose) deal(round);
}

function chooseInsurance(round: Round, seat: Seat, take: boolean): void {
  const { state, events } = round;
  const player = playerAt(state, seat);
  const amount = take ? (player.bet ?? 0) / 2 : 0;
  player.insurance = amount;
  player.stack -= amount;
  events.push({ type: "insuranceChosen", seat, amount });
  const allChose = seatsWithHands(state).every(
    (s) => playerAt(state, s).insurance !== null,
  );
  if (allChose) peek(round);
}

function playHand(
  round: Round,
  seat: Seat,
  type: "hit" | "stand" | "double" | "split",
): void {
  const { state, events } = round;
  const player = playerAt(state, seat);
  const index = state.turn?.hand ?? 0;
  const hand = player.hands[index];
  if (!hand) throw new Error(`seat ${seat} has no hand ${index}`);
  const isDone = (cards: Card[]) =>
    twentyOneHandValue(cards).total >= TWENTY_ONE;

  if (type === "stand") {
    hand.done = true;
    events.push({ type: "stood", seat, hand: index });
  } else if (type === "hit") {
    const card = draw(round);
    hand.cards.push(card);
    // A hand that is bust or has 21 takes no more cards.
    hand.done = isDone(hand.cards);
    events.push({ type: "hit", seat, hand: index, card });
  } else if (type === "double") {
    player.stack -= hand.bet;
    hand.bet *= 2;
    hand.doubled = true;
    const card = draw(round);
    hand.cards.push(card);
    hand.done = true;
    events.push({ type: "doubled", seat, hand: index, card, bet: hand.bet });
  } else {
    player.stack -= hand.bet;
    const [first, second] = hand.cards as [Card, Card];
    const cards: [Card, Card] = [draw(round), draw(round)];
    // Split aces get one card each and take no more.
    const aces = rankOf(first) === "A";
    const hands = [
      newHand([first, cards[0]], hand.bet, true),
      newHand([second, cards[1]], hand.bet, true),
    ];
    for (const made of hands) made.done = aces || isDone(made.cards);
    player.hands.splice(index, 1, ...hands);
    events.push({ type: "split", seat, hand: index, cards });
  }
  nextTurn(round);
}

/** The most a player with this many chips may bet. */
function maxBet(stack: number): number {
  const whole = Math.floor(stack / TWENTY_ONE_BET_STEP) * TWENTY_ONE_BET_STEP;
  return Math.min(TWENTY_ONE_MAX_BET, whole);
}

function legalActions(state: TwentyOneState, seat: Seat): TwentyOneLegal[] {
  const player = Number.isInteger(seat) ? state.seats[seat] : undefined;
  if (!player) return [];

  if (state.phase === "bet") {
    if (player.bet !== null) return [];
    return [
      {
        type: "bet",
        min: TWENTY_ONE_MIN_BET,
        max: maxBet(player.stack),
        step: TWENTY_ONE_BET_STEP,
      },
      { type: "sitOut" },
    ];
  }

  if (state.phase === "insurance") {
    if (player.hands.length === 0 || player.insurance !== null) return [];
    return [
      { type: "insurance", take: true },
      { type: "insurance", take: false },
    ];
  }

  if (state.phase !== "play" || state.turn?.seat !== seat) return [];
  const hand = player.hands[state.turn.hand];
  if (!hand) return [];
  const legal: TwentyOneLegal[] = [{ type: "hit" }, { type: "stand" }];
  // A double and a split both cost one more bet, on the first two cards.
  const [first, second] = hand.cards;
  if (hand.cards.length === 2 && player.stack >= hand.bet) {
    legal.push({ type: "double" });
    const sameValue =
      twentyOneCardValue(first!) === twentyOneCardValue(second!);
    if (sameValue && player.hands.length < TWENTY_ONE_MAX_HANDS) {
      legal.push({ type: "split" });
    }
  }
  return legal;
}

/**
 * The legal action that `given` means, or `null`. `given` may be any data
 * from a browser.
 */
function chosenAction(
  legal: TwentyOneLegal[],
  given: unknown,
): TwentyOneAction | null {
  if (typeof given !== "object" || given === null) return null;
  const action = given as Record<string, unknown>;
  for (const item of legal) {
    if (item.type !== action.type) continue;
    if (item.type === "bet") {
      const { amount } = action;
      const inRange =
        typeof amount === "number" &&
        Number.isInteger(amount) &&
        amount >= item.min &&
        amount <= item.max &&
        amount % item.step === 0;
      if (inRange) return { type: "bet", amount };
    } else if (item.type === "insurance") {
      if (action.take === item.take) return item;
    } else {
      return item;
    }
  }
  return null;
}

function seatResults(state: TwentyOneState): TwentyOneResult["seats"] {
  return state.seats.map(
    (player) =>
      player && {
        stack: player.stack,
        net: player.net,
        refill: player.refill,
      },
  );
}

function result(state: TwentyOneState): TwentyOneResult | null {
  return state.phase === "finished" ? { seats: seatResults(state) } : null;
}

function seatsToAct(state: TwentyOneState): Seat[] {
  if (state.phase === "play") return state.turn ? [state.turn.seat] : [];
  return playerSeats(state).filter(
    (seat) => legalActions(state, seat).length > 0,
  );
}

/**
 * Start a round at a table that goes on from round to round. The server
 * keeps the seats, the chips and the shoe between the rounds:
 * - `stacks` come from the `result` of the round before. Put `null` for a
 *   seat that is empty now and `TWENTY_ONE_STARTING_CHIPS` for a new player.
 * - `shoe` comes from `twentyOneShoeAfterRound`.
 *
 * Throws an `Error` if the setup is not valid.
 */
export function startTwentyOneRound(
  setup: TwentyOneRoundSetup,
): Step<TwentyOneTypes> {
  const { stacks, seed } = setup;
  if (stacks.length < 1 || stacks.length > TWENTY_ONE_SEATS) {
    throw new Error(
      `21 needs 1 to ${TWENTY_ONE_SEATS} seats, got ${stacks.length}`,
    );
  }
  if (stacks.every((stack) => stack === null)) {
    throw new Error("a round of 21 needs a player");
  }
  for (const stack of stacks) {
    if (stack === null) continue;
    if (!Number.isSafeInteger(stack) || stack < TWENTY_ONE_MIN_BET) {
      throw new Error(
        `a player needs ${TWENTY_ONE_MIN_BET} chips or more, got ${stack}`,
      );
    }
  }
  if (setup.shoe !== null && !isWholeTwentyOneShoe(setup.shoe)) {
    throw new Error("the shoe does not hold the right cards");
  }

  const rng = createRng(seedRng(seed));
  const events: TwentyOneEvent[] = [];
  let shoe = setup.shoe && cloneData(setup.shoe);
  // The cut card came out in the round before: shuffle all the cards.
  if (!shoe || shoe.cards.length < TWENTY_ONE_CUT) {
    shoe = newTwentyOneShoe(rng);
    events.push({ type: "shuffled", midRound: false });
  }

  const state: TwentyOneState = {
    rng: rng.state(),
    phase: "bet",
    seats: stacks.map((stack) =>
      stack === null
        ? null
        : { stack, bet: null, insurance: null, hands: [], net: 0, refill: 0 },
    ),
    dealer: { cards: [], holeHidden: false },
    turn: null,
    shoe,
  };
  return { state, events };
}

/**
 * The shoe to carry into the next round: the cards not dealt yet, and the
 * cards of this round added to the discards. Call it when the round is
 * over. The shoe holds hidden cards, so it must never be sent to a browser.
 */
export function twentyOneShoeAfterRound(state: TwentyOneState): TwentyOneShoe {
  if (state.phase !== "finished") throw new Error("the round is not over");
  return {
    cards: [...state.shoe.cards],
    discards: [
      ...state.shoe.discards,
      ...state.seats.flatMap((player) =>
        player ? player.hands.flatMap((hand) => hand.cards) : [],
      ),
      ...state.dealer.cards,
    ],
  };
}

/**
 * 21 (Blackjack) against a dealer that the engine plays. One game is one
 * round: bets, the deal, the hands of the players, the dealer, the payout.
 *
 * `create` starts the first round of a new table, where every seat has a
 * player with new chips. For the rounds after it use `startTwentyOneRound`.
 */
export const twentyOne: Game<TwentyOneTypes> = {
  id: "twenty-one",
  minSeats: 1,
  maxSeats: TWENTY_ONE_SEATS,

  create({ seatCount, options, seed }) {
    const isEmpty =
      typeof options === "object" &&
      options !== null &&
      !Array.isArray(options) &&
      Object.keys(options).length === 0;
    if (!isEmpty) throw new Error("21 has no options");
    if (!Number.isInteger(seatCount) || seatCount < 1) {
      throw new Error(
        `21 needs 1 to ${TWENTY_ONE_SEATS} seats, got ${seatCount}`,
      );
    }
    const stacks = Array.from(
      { length: seatCount },
      () => TWENTY_ONE_STARTING_CHIPS,
    );
    return startTwentyOneRound({ stacks, shoe: null, seed });
  },

  seatsToAct,

  legalActions,

  apply(state, seat, action) {
    if (state.phase === "finished") {
      throw new IllegalActionError("the round is over");
    }
    const legal = legalActions(state, seat);
    if (legal.length === 0) {
      throw new IllegalActionError(`seat ${seat} has nothing to do now`);
    }
    const chosen = chosenAction(legal, action);
    if (!chosen) {
      throw new IllegalActionError("this action is not allowed now");
    }

    const next = cloneData(state);
    const rng = createRng(next.rng);
    const round: Round = { state: next, events: [], rng };
    if (chosen.type === "bet") placeBet(round, seat, chosen.amount);
    else if (chosen.type === "sitOut") placeBet(round, seat, 0);
    else if (chosen.type === "insurance") {
      chooseInsurance(round, seat, chosen.take);
    } else playHand(round, seat, chosen.type);
    next.rng = rng.state();
    return { state: next, events: round.events };
  },

  defaultAction(state, seat) {
    if (legalActions(state, seat).length === 0) {
      throw new IllegalActionError(`seat ${seat} has nothing to do`);
    }
    // The safe choice puts no more chips on the table.
    if (state.phase === "bet") return { type: "sitOut" };
    if (state.phase === "insurance") return { type: "insurance", take: false };
    return { type: "stand" };
  },

  view(state, viewer) {
    if (viewer !== "spectator") {
      const isSeat =
        Number.isInteger(viewer) && viewer >= 0 && viewer < state.seats.length;
      if (!isSeat) throw new Error(`no such seat: ${viewer}`);
    }
    const { cards, holeHidden } = state.dealer;
    const shown = holeHidden ? cards.slice(0, 1) : cards;
    return cloneData({
      viewer,
      phase: state.phase,
      seats: state.seats.map(
        (player) =>
          player && {
            ...player,
            hands: player.hands.map((hand) => ({
              ...hand,
              ...twentyOneHandValue(hand.cards),
            })),
          },
      ),
      dealer: { cards: shown, holeHidden, ...twentyOneHandValue(shown) },
      turn: state.turn,
      legalActions: viewer === "spectator" ? [] : legalActions(state, viewer),
      result: result(state),
    });
  },

  result,
};
