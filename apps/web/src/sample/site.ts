import { GAME_IDS, type SiteInfo } from "@charbarg/protocol";

/**
 * Sample site settings, in the shape the server sends them.
 * The design uses the euro as its example.
 */
export const SAMPLE_SITE: SiteInfo = {
  currency: { code: "EUR", decimals: 2 },
  games: [...GAME_IDS],
  voice: true,
  seatGraceSeconds: 120,
  idleTurnSeconds: 300,
};
