/**
 * The waits of the server that exist for people: time to see what
 * happened, and time to act. They are all here, so that one of them can
 * be changed in one place.
 */
export const TIMING = {
  /** Hokm: after a trick is won, before the next turn counts. */
  afterTrickMs: 1500,
  /** Hokm: after a hand ends, before the next hand counts. */
  afterHandMs: 4000,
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
} as const;
