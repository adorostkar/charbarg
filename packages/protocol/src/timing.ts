/**
 * Scenes that take longer than a moment. The page plays them, and the
 * server holds the turn timer for as long, so that nobody loses time of
 * a turn while a scene runs. Both sides read the numbers here, so they
 * cannot drift apart.
 */

/**
 * Hokm: how the first Hakem is found. Cards are turned one by one until
 * the first ace.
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
 * the words that say so. Nobody can call in that time: the next turn
 * and its timer start after both.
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
 * and the last 8 cards of each seat are dealt in the same step. In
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
