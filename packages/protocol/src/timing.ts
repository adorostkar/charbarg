/**
 * Scenes that take longer than a moment. The page plays them, and the
 * server holds the turn timer for as long, so that nobody loses time of
 * a turn while a scene runs. Both sides read the numbers here, so they
 * cannot drift apart.
 */

/**
 * Hokm, Shelem and Spades: a trick is won, and a hand ends. The page
 * holds the trick on the cloth, and the cards go to the seat that won
 * it. At the end of a hand the page then shows the result of the hand.
 * Nobody plays in that time: the next turn and its timer start after
 * it, and a bot waits as long.
 *
 * - A step with a `trickWon` event waits `trickMs`.
 * - A step with a `handEnded` event waits `handMs` more: the last trick
 *   of a hand is a trick too, so such a step waits `trickMs + handMs`.
 *   The cards of the next hand are dealt in the same step: the deal
 *   comes after both (`DEAL`).
 *
 * The step that ends the match has no next turn, and so no wait.
 */
export const TRICK_GAME = {
  /** The trick that was won stays on the cloth this long. */
  trickMs: 1600,
  /** Then, at the end of a hand, its result stays this long. */
  handMs: 4000,
} as const;

/**
 * How long a step of Hokm, Shelem or Spades is shown for a trick that
 * was won and a hand that ended in it. 0 for a step with neither. The
 * other scenes of the step, such as the deal, come on top.
 */
export function trickGameMs(
  step: { trickWon: boolean; handEnded: boolean },
  scene: { trickMs: number; handMs: number } = TRICK_GAME,
): number {
  return (
    (step.trickWon ? scene.trickMs : 0) + (step.handEnded ? scene.handMs : 0)
  );
}

/**
 * Charbarg: a hand ends. The page first holds the last card of the hand
 * on the table, then shows the count of the hand. Nobody plays in that
 * time: the next turn and its timer start after both, and after the
 * deal of the next hand (`DEAL`).
 *
 * A last card that took cards is held like every capture, for the wait
 * of a capture. Only a last card that took nothing has a time of its
 * own: `lastCardMs`.
 */
export const CHARBARG_HAND_END = {
  /** A last card that took nothing lies on the table this long. */
  lastCardMs: 900,
  /** Then the count of the hand stays this long. */
  countMs: 5000,
} as const;

/**
 * Hokm: how the first Hakem is found. Cards are turned one by one until
 * the first ace. The first 5 cards of each seat are dealt in the same
 * step: the page shows that deal after the search (`DEAL`).
 */
export const HAKEM_SEARCH = {
  /** Before the first card is turned. */
  startMs: 800,
  /** For each card that is turned. */
  cardMs: 620,
  /** The result stays this long. */
  doneMs: 3600,
} as const;

/** How long the search for the first Hakem takes. */
export function hakemSearchMs(
  cardsTurned: number,
  scene: { startMs: number; cardMs: number; doneMs: number } = HAKEM_SEARCH,
): number {
  return scene.startMs + cardsTurned * scene.cardMs + scene.doneMs;
}

/**
 * Shelem: the three seats after the dealer all passed, so the same
 * dealer deals the cards again. The page shows the three passes, then
 * the words that say so, then the new deal (`DEAL`). Nobody can call in
 * that time: the next turn and its timer start after all three.
 */
export const SHELEM_ALL_PASSED = {
  /** The pad with the three passes stays this long. */
  callsMs: 1000,
  /** Then the words that everyone passed stay this long. */
  noteMs: 2500,
} as const;

/** How long the scene of a Shelem hand that is dealt again takes. */
export function shelemAllPassedMs(
  scene: { callsMs: number; noteMs: number } = SHELEM_ALL_PASSED,
): number {
  return scene.callsMs + scene.noteMs;
}

/**
 * Hokm and Shelem: the trump is chosen, by a person or by a bot. The
 * page shows the suit large in the middle of the cloth, then moves it
 * to its corner. Nobody plays in that time: the next turn and its timer
 * start after both, and a bot waits as long.
 *
 * The step has a `trumpChosen` event with the suit and the seat that
 * chose it. In Hokm it is the step in which the Hakem names the suit,
 * and the last 8 cards of each seat are dealt in the same step: the
 * page shows that deal after this scene (`DEAL`). In
 * Shelem it is the step in which the declarer plays the first card of
 * the hand: the suit of that card is the trump.
 */
export const TRUMP_SCENE = {
  /** The suit stays in the middle of the cloth this long. */
  shownMs: 1700,
  /** Then it moves to its corner in this time. */
  moveMs: 800,
} as const;

/** How long the scene of a trump that is chosen takes. */
export function trumpSceneMs(
  scene: { shownMs: number; moveMs: number } = TRUMP_SCENE,
): number {
  return scene.shownMs + scene.moveMs;
}

/**
 * Hokm, Shelem, Spades and Charbarg: cards are dealt. The page shows
 * them go out from the dealer in packets, round by round: in one round
 * every seat gets one packet, the first seat first. Nobody plays in
 * that time: the next turn and its timer start after it, and a bot
 * waits as long.
 *
 * A step with a deal has a `dealt` event: every seat got `count` cards,
 * `firstSeat` first. One `dealt` event is `dealRounds(count)` rounds,
 * and a seat gets the packets of `dealPackets(count)`. A step can hold
 * more than one `dealt` event: add their rounds, and the deal takes
 * `dealMs` of the sum.
 *
 * - Hokm: 5 cards to each seat at the start of a hand: 1 round. Then 4
 *   and 4 in the step in which the Hakem names the trump: two `dealt`
 *   events, 2 rounds.
 * - Shelem: 12 cards to each seat, as 4, 4 and 4: 3 rounds. And 4 to
 *   the middle (`widow`). The same when the cards are dealt again after
 *   three passes.
 * - Spades: 13 cards to each seat, as 5, 4 and 4: 3 rounds.
 * - Charbarg: 4 cards to each seat: 1 round. At the start of a hand 4
 *   more lie face up on the table (`handStarted.table`).
 *
 * Cards for the middle are one more packet of the first round. They add
 * no time.
 *
 * The deal is the last thing its step shows. All the rest comes first:
 * the search for the first Hakem, the end of a hand, the three passes
 * of Shelem, the scene of the trump, a capture of Charbarg. The wait of
 * the step is the sum of them and the deal.
 */
export const DEAL = {
  /** A packet holds this many cards at the most. */
  packetCards: 5,
  /** For each round: one packet to every seat, one after another. */
  roundMs: 300,
  /** After the last round: the last packet lands. */
  endMs: 300,
} as const;

/**
 * The packets one seat gets when `cards` cards are dealt to it, in the
 * order they come: 13 gives 5, 4, 4. As few packets as can be, and as
 * even as can be, the larger ones first.
 */
export function dealPackets(
  cards: number,
  packetCards: number = DEAL.packetCards,
): number[] {
  if (cards <= 0) return [];
  const rounds = Math.ceil(cards / packetCards);
  const small = Math.floor(cards / rounds);
  const larger = cards - small * rounds;
  return Array.from({ length: rounds }, (_, round) =>
    round < larger ? small + 1 : small,
  );
}

/** How many rounds a deal of `cards` cards to each seat takes. */
export function dealRounds(
  cards: number,
  packetCards: number = DEAL.packetCards,
): number {
  return dealPackets(cards, packetCards).length;
}

/** How long a deal of this many rounds takes. 0 with no round. */
export function dealMs(
  rounds: number,
  scene: { roundMs: number; endMs: number } = DEAL,
): number {
  return rounds <= 0 ? 0 : rounds * scene.roundMs + scene.endMs;
}

/**
 * Charbarg: a player says "per shodam" and the best sides are level, so
 * the hand goes on. The page shows the count that was made. The next
 * turn waits this much longer than after the same play with nothing
 * said: on top of the wait for a capture or a sur, if the card took
 * cards. A "per shodam" that wins the match ends the game: it needs no
 * wait of its own.
 */
export const CHARBARG_PER_SHODAM_LEVEL_MS = 5000;

/**
 * Poker: the end of a hand stays on the cloth for longer when there is
 * more to see. This time comes on top of the wait for the next hand.
 */
export const POKER_HAND_END = {
  /**
   * For each card of the board that is shown in the last step. After an
   * all-in the page turns the rest of the board, one card after another.
   */
  boardCardMs: 800,
  /** For a showdown: the hands and the pots, also the side pots. */
  showdownMs: 3000,
} as const;

/** The extra time the end of a poker hand is shown. 0 after a fold. */
export function pokerHandEndMs(
  end: { boardCards: number; showdown: boolean },
  scene: { boardCardMs: number; showdownMs: number } = POKER_HAND_END,
): number {
  return (
    end.boardCards * scene.boardCardMs + (end.showdown ? scene.showdownMs : 0)
  );
}
