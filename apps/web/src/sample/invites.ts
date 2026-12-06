import type { InvitesResponse, SentInvite } from "@charbarg/protocol";

/*
 * Sample invites: the same people as in the approved design, in the
 * shapes of the server. Ali is the admin, so he has no limit.
 */

const DAY = 24 * 60 * 60 * 1000;

const ROWS: [
  email: string,
  kind: SentInvite["kind"],
  days: number,
  status: SentInvite["status"],
][] = [
  ["parisa@example.com", "site", 3, "waiting"],
  ["nima@example.com", "guest", 7, "played"],
  ["kaveh@example.com", "site", 60, "joined"],
  ["babak@example.com", "site", 90, "joined"],
  ["shirin@example.com", "site", 95, "joined"],
];

/** The invites the sample person sent, newest first. */
export function sampleInvites(now: number): InvitesResponse {
  const invites = ROWS.map(
    ([email, kind, days, status], index): SentInvite => ({
      id: `invite-${index}`,
      kind,
      email,
      table: kind === "guest" ? "Friday night Hokm" : null,
      status,
      sentAt: now - days * DAY,
      expiresAt: now - (days - 7) * DAY,
    }),
  );
  const site = invites.filter((invite) => invite.kind === "site").length;
  return {
    invites,
    total: invites.length,
    counts: { site, guest: invites.length - site },
    allowance: {
      limit: null,
      own: null,
      used: site,
      left: null,
      renewedAt: null,
    },
    limit: null,
    used: site,
  };
}

/** A person who has not invited anyone. */
export const NO_INVITES: InvitesResponse = {
  invites: [],
  total: 0,
  counts: { site: 0, guest: 0 },
  allowance: { limit: null, own: null, used: 0, left: null, renewedAt: null },
  limit: null,
  used: 0,
};
