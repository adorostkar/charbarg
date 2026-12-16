import {
  CHARBARG_HAND_END,
  CHARBARG_PER_SHODAM_LEVEL_MS,
  DEAL,
  HAKEM_SEARCH,
  POKER_HAND_END,
  SHELEM_ALL_PASSED,
  TRICK_GAME,
  TRUMP_SCENE,
} from "@charbarg/protocol";

/**
 * The waits of the server that exist for people: time to see what
 * happened, and time to act. They are all here, so that one of them can
 * be changed in one place.
 */
export const TIMING = {
  /**
   * Hokm: the search for the first Hakem. The page shows it card by
   * card, so its numbers are in the protocol package, for both sides.
   */
  hakemSearch: HAKEM_SEARCH,
  /**
   * Poker: how much longer the end of a hand is shown after a showdown
   * and for board cards that are turned at the end. Also in the protocol
   * package. It comes on top of `nextHandSeconds`.
   */
  pokerHandEnd: POKER_HAND_END,
  /**
   * Shelem: the three seats after the dealer all passed, and the cards
   * are dealt again. The page shows it in two parts, so its numbers are
   * in the protocol package, for both sides.
   */
  shelemAllPassed: SHELEM_ALL_PASSED,
  /**
   * Hokm and Shelem: the trump is chosen. The page shows the suit in
   * the middle of the cloth, then moves it to its corner. Also in the
   * protocol package, for both sides.
   */
  trumpScene: TRUMP_SCENE,
  /**
   * Hokm, Shelem, Spades, Charbarg: cards are dealt. The page shows the
   * packets go out round by round. Also in the protocol package, for
   * both sides. It comes after every other wait of the same step.
   */
  deal: DEAL,
  /**
   * Hokm, Shelem, Spades: after a trick is won, before the next turn
   * counts. The page holds the trick for this long, so the number is in
   * the protocol package, for both sides.
   */
  afterTrickMs: TRICK_GAME.trickMs,
  /**
   * Hokm, Shelem, Spades: after a hand ends, on top of the wait of its
   * last trick, before the next hand counts. The page shows the result
   * of the hand for this long. Also in the protocol package.
   */
  afterHandMs: TRICK_GAME.handMs,
  /**
   * Charbarg: after a card took cards from the table, before the next
   * turn counts.
   */
  afterCaptureMs: 1200,
  /**
   * Charbarg: after a sur (a card that cleared the table), before the
   * next turn counts. The page shows the sur stamp for this long.
   */
  afterSurMs: 2500,
  /**
   * Charbarg: at the end of a hand, after a last card that took
   * nothing, before the count. The page holds the card for this long,
   * so the number is in the protocol package, for both sides. A last
   * card that took cards has the wait of a capture or of a sur.
   */
  afterLastCardMs: CHARBARG_HAND_END.lastCardMs,
  /**
   * Charbarg: the count at the end of a hand, on top of the wait of
   * its last card, before the next hand counts. Also in the protocol
   * package.
   */
  afterCountMs: CHARBARG_HAND_END.countMs,
  /**
   * Charbarg: after a "per shodam" that left the best sides level, on
   * top of the wait of that play. The page shows the count for this
   * long, so the number is in the protocol package, for both sides.
   */
  perShodamLevelMs: CHARBARG_PER_SHODAM_LEVEL_MS,
  /**
   * At a table of hands (21, poker): from the end of one hand to the
   * start of the next. The default of the setting NEXT_HAND_SECONDS.
   */
  nextHandSeconds: 4,
  /**
   * When several seats must act at the same time, at a table with no
   * turn timer: how long each of them has. Without it, one person who
   * walked away would hold up all the others. The default of the setting
   * ACT_TOGETHER_SECONDS.
   */
  actTogetherSeconds: 30,
  /**
   * At a table with no turn timer: how long a person may take for one
   * turn while other people wait. Without it, a person who never plays
   * could hold a game for ever, and the others could only leave. The
   * default of the setting IDLE_TURN_SECONDS.
   */
  idleTurnSeconds: 300,
} as const;
