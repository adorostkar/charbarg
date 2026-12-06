import type {
  AdminSettings,
  InviteAllowance,
  Member,
} from "@charbarg/protocol";
import type { Lang } from "../i18n/format.ts";
import { samplePeople, type SampleId } from "./people.ts";

/* Sample admin data: the settings and the 21 members of the design. */

export const SAMPLE_SETTINGS: AdminSettings = {
  currency: "EUR",
  inviteLimit: 5,
};

/** [member, the month they joined in 2026, who invited them, invites used] */
const MEMBERS: [SampleId, number, SampleId | null, number][] = [
  ["ali", 3, null, 4],
  ["shirin", 3, "ali", 5],
  ["babak", 3, "ali", 2],
  ["kaveh", 4, "ali", 3],
  ["mina", 4, "shirin", 1],
  ["omid", 5, "babak", 0],
  ["leila", 5, "shirin", 2],
  ["dariush", 6, "kaveh", 4],
  ["nasrin", 6, "shirin", 1],
  ["saman", 6, "kaveh", 0],
  ["roya", 7, "kaveh", 0],
  ["farhad", 7, "kaveh", 0],
  ["neda", 7, "dariush", 0],
  ["hamid", 8, "dariush", 0],
  ["sara", 8, "dariush", 1],
  ["behrouz", 8, "dariush", 0],
  ["pari", 9, "mina", 0],
  ["arash", 9, "babak", 0],
  ["golnar", 9, "leila", 0],
  ["yasaman", 10, "leila", 0],
  ["kian", 10, "sara", 0],
];

/**
 * What the admin did for single members:
 * - Shirin invites a lot: a number of her own, 10.
 * - Dariush used 4, and his number was made smaller after that: 2.
 * - Leila has 0: she cannot invite to the site.
 * - The invites of Kaveh were renewed. He used 1 since then.
 */
const OWN: Partial<Record<SampleId, number>> = {
  shirin: 10,
  dariush: 2,
  leila: 0,
};
const RENEWED: Partial<Record<SampleId, { at: number; used: number }>> = {
  kaveh: { at: new Date(2026, 10, 20).getTime(), used: 1 },
};

/** The invites of a member with this number of their own, or none. */
function allowanceOf(
  own: number | null,
  used: number,
  renewedAt: number | null,
): InviteAllowance {
  const limit = own ?? SAMPLE_SETTINGS.inviteLimit;
  return { limit, own, used, left: Math.max(0, limit - used), renewedAt };
}

export function sampleMembers(lang: Lang): Member[] {
  const p = samplePeople(lang);
  return MEMBERS.map(([id, month, by, sent]) => {
    const used = RENEWED[id]?.used ?? sent;
    return {
      ...p[id],
      email: `${id}@example.com`,
      role: by === null ? "admin" : "member",
      joinedAt: new Date(2026, month - 1, 10).getTime(),
      invitedBy: by === null ? null : p[by],
      allowance:
        by === null
          ? { limit: null, own: null, used, left: null, renewedAt: null }
          : allowanceOf(OWN[id] ?? null, used, RENEWED[id]?.at ?? null),
      invitesUsed: used,
    };
  });
}

/**
 * A change the admin made on the sample page, for one member: a number
 * of their own (`null`: the number of the site again), or a renewal at
 * this time. The sample page has no server, so it keeps these itself.
 */
export type SampleMemberChange = { own?: number | null; renewedAt?: number };

export function withSampleChange(
  member: Member,
  change: SampleMemberChange | undefined,
): Member {
  if (!change) return member;
  const { allowance } = member;
  const renewed = change.renewedAt !== undefined;
  const used = renewed ? 0 : allowance.used;
  return {
    ...member,
    allowance: allowanceOf(
      change.own !== undefined ? change.own : allowance.own,
      used,
      renewed ? change.renewedAt! : allowance.renewedAt,
    ),
    invitesUsed: used,
  };
}
