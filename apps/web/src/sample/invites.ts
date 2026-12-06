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

/**
 * The invites of a member, who has a number. The three cases:
 * - `some`: 3 of the 5 of the site are left.
 * - `none`: all 3 of their own number are used.
 * - `zero`: their own number is 0, so they cannot invite to the site.
 */
export type SampleAllowance = "some" | "none" | "zero";

export function sampleMemberInvites(
  now: number,
  kind: SampleAllowance,
): InvitesResponse {
  const base = sampleInvites(now);
  const allowance = {
    some: { limit: 5, own: null, used: 2, left: 3, renewedAt: null },
    none: { limit: 3, own: 3, used: 3, left: 0, renewedAt: null },
    zero: { limit: 0, own: 0, used: 0, left: 0, renewedAt: null },
  }[kind];
  // A person who cannot invite to the site has only a guest in the list.
  const invites =
    kind === "zero"
      ? base.invites.filter((invite) => invite.kind === "guest")
      : base.invites.slice(0, allowance.used + 1);
  const site = invites.filter((invite) => invite.kind === "site").length;
  return {
    invites,
    total: invites.length,
    counts: { site, guest: invites.length - site },
    allowance,
    limit: allowance.limit,
    used: allowance.used,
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
