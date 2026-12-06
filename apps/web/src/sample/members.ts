import type {
  InviteMembersResponse,
  MemberInviteOutcome,
  TablePerson,
} from "@charbarg/protocol";
import { useMemo } from "react";
import type { Lang } from "../i18n/format.ts";
import { useI18n } from "../i18n/I18n.tsx";
import type { TableMembers } from "../screens/lobby/MemberPicker.tsx";
import { samplePeople, type SampleId } from "./people.ts";

/*
 * The members of the sample site, as the invite sheet of my table lists
 * them. There is no server here, so the sample plays one: a person who
 * is on the site is "told", the others "get an email", and the email to
 * one of them cannot be sent.
 */

/** What a sample member does now. Left out: not on the site. */
const NOW: Partial<
  Record<
    SampleId,
    { online?: true; seated?: true; busy?: true; invited?: "now" | "before" }
  >
> = {
  // My partner sits at my table.
  shirin: { online: true, seated: true },
  babak: { online: true },
  mina: { online: true, busy: true },
  kaveh: { online: true },
  // Invited a moment ago: not again for some minutes.
  omid: { online: true, invited: "now" },
  leila: { online: true },
  // Invited an hour ago, and never came: they can be asked again.
  dariush: { invited: "before" },
  nasrin: { busy: true },
};

/** The email to this member cannot be sent. */
const NO_MAIL: SampleId = "hamid";

/** The first members of the list, for a list that is not long. */
const FEW: readonly SampleId[] = [
  "shirin",
  "babak",
  "mina",
  "kaveh",
  "omid",
  "dariush",
  "hamid",
];

/**
 * The members I can choose from: everyone but me. People who are on the
 * site come first, then by name, as the server sends them. `few`: only
 * seven of them.
 */
export function sampleTablePeople(
  lang: Lang,
  now: number,
  few = false,
): TablePerson[] {
  const people = samplePeople(lang);
  const ids = (Object.keys(people) as SampleId[]).filter(
    (id) => id !== "ali" && (!few || FEW.includes(id)),
  );
  return ids
    .map((id): TablePerson => {
      const state = NOW[id] ?? {};
      const invitedAt =
        state.invited === "now"
          ? now - 2 * 60_000
          : state.invited === "before"
            ? now - 60 * 60_000
            : null;
      return {
        user: people[id],
        online: state.online === true,
        seated: state.seated === true,
        busy: state.busy === true,
        invitedAt,
        canInvite: state.seated !== true && state.invited !== "now",
      };
    })
    .sort(
      (a, b) =>
        Number(b.online) - Number(a.online) ||
        a.user.name.localeCompare(b.user.name, lang),
    );
}

/**
 * The invite sheet of the sample: it lists the sample members, and an
 * invite marks them as invited. It forgets when the page is loaded
 * again.
 */
export function sampleTableMembers(lang: Lang, few = false): TableMembers {
  let people: TablePerson[] | null = null;
  const list = () => (people ??= sampleTablePeople(lang, Date.now(), few));
  return {
    load: async () => list(),
    invite: async (_tableId, userIds): Promise<InviteMembersResponse> => {
      const now = Date.now();
      const results = userIds.flatMap((id) => {
        const one = list().find((person) => person.user.id === id);
        if (!one) return [];
        const outcome: MemberInviteOutcome = one.seated
          ? "seated"
          : !one.canInvite
            ? "recent"
            : one.online
              ? "told"
              : id === NO_MAIL
                ? "mail_failed"
                : "mailed";
        return [{ user: one.user, outcome }];
      });
      const sent = results
        .filter((result) => !["seated", "recent"].includes(result.outcome))
        .map((result) => result.user.id);
      people = list().map((one) =>
        sent.includes(one.user.id)
          ? { ...one, invitedAt: now, canInvite: false }
          : one,
      );
      return { results, people };
    },
  };
}

/** The same for a sample page, in the language of the page. */
export function useSampleMembers(few = false): TableMembers {
  const { lang } = useI18n();
  return useMemo(() => sampleTableMembers(lang, few), [lang, few]);
}
