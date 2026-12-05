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
