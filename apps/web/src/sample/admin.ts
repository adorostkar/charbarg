import type { AdminSettings, Member } from "@charbarg/protocol";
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

export function sampleMembers(lang: Lang): Member[] {
  const p = samplePeople(lang);
  return MEMBERS.map(([id, month, by, invitesUsed]) => ({
    ...p[id],
    email: `${id}@example.com`,
    role: by === null ? "admin" : "member",
    joinedAt: new Date(2026, month - 1, 10).getTime(),
    invitedBy: by === null ? null : p[by],
    allowance:
      by === null
        ? {
            limit: null,
            own: null,
            used: invitesUsed,
            left: null,
            renewedAt: null,
          }
        : {
            limit: SAMPLE_SETTINGS.inviteLimit,
            own: null,
            used: invitesUsed,
            left: Math.max(0, SAMPLE_SETTINGS.inviteLimit - invitesUsed),
            renewedAt: null,
          },
    invitesUsed,
  }));
}
