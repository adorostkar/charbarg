import {
  MEMBER_INVITES_PER_CALL,
  type InviteMembersResponse,
  type MemberInviteOutcome,
  type TablePerson,
} from "@charbarg/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import { failureCode, type FailureCode } from "../../api/client.ts";
import { errorKey } from "../../api/errorText.ts";
import { useSubmit } from "../../api/useSubmit.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import type { MessageKey } from "../../i18n/messages.ts";
import { Button, LinkButton } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { FormResult, TextField } from "../../ui/Field.tsx";
import { Icon } from "../../ui/Icon.tsx";

/** How the invite form reaches the members of the site, for one table. */
export interface TableMembers {
  /** The members I can invite to this table, by name. */
  load: (tableId: string) => Promise<TablePerson[]>;
  /**
   * Invite the chosen members. The answer says what happened with each
   * of them, and has the list as it is after it. A refusal is thrown.
   */
  invite: (
    tableId: string,
    userIds: string[],
  ) => Promise<InviteMembersResponse>;
}

/** The list is asked again this often while it shows, in milliseconds. */
export const MEMBERS_FRESH_MS = 15_000;

/** A list longer than this gets a box to find a name. */
const FIND_FROM = 8;

/** What happened with one invited member, in a sentence. */
const OUTCOME: Record<MemberInviteOutcome, MessageKey> = {
  told: "im_told",
  mailed: "im_mailed",
  mail_failed: "im_mailFailed",
  seated: "im_seated",
  recent: "im_recent",
};

type People =
  | { status: "loading" }
  | { status: "ok"; people: TablePerson[] }
  | { status: "failed"; code: FailureCode };

/**
 * The members of the site, to invite some of them to a table: a list of
 * names, each with what the person does now (on the site, at this
 * table, at another table, invited already). A tap chooses a person, a
 * second tap takes the choice back, and one button invites all who are
 * chosen. Under the button stands what happened with each of them.
 *
 * Names only: the list never has an email address.
 *
 * The list is asked when it opens, and again every few seconds while it
 * shows, so a friend who opens the site gets their mark by itself.
 */
export function MemberPicker(props: {
  tableId: string;
  members: TableMembers;
}) {
  const { t, lang } = useI18n();
  const { tableId, members } = props;
  const [state, setState] = useState<People>({ status: "loading" });
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [results, setResults] = useState<InviteMembersResponse["results"]>([]);
  const [find, setFind] = useState("");
  const { busy, error, run } = useSubmit();

  // The newest way to ask, without asking again when it changes.
  const latest = useRef(members);
  useEffect(() => {
    latest.current = members;
  });
  // Each ask has a number. Only the answer to the newest one counts: a
  // slow answer must not undo the marks of an invite that came after.
  const asked = useRef(0);
  const ask = useCallback(async () => {
    const mine = ++asked.current;
    try {
      const people = await latest.current.load(tableId);
      if (mine === asked.current) setState({ status: "ok", people });
    } catch (failure) {
      if (mine !== asked.current) return;
      // A list that is there stays: the next ask may do better.
      setState((old) =>
        old.status === "ok"
          ? old
          : { status: "failed", code: failureCode(failure) },
      );
    }
  }, [tableId]);
  useEffect(() => {
    void ask();
    const timer = setInterval(() => void ask(), MEMBERS_FRESH_MS);
    return () => {
      clearInterval(timer);
      // An answer that comes after this is for nobody.
      asked.current += 1;
    };
  }, [ask]);

  // The answers stand under the button, which may be at the very end
  // of a sheet: they come into view when they are there.
  const answers = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (results.length > 0) {
      answers.current?.scrollIntoView?.({ block: "nearest" });
    }
  }, [results]);

  if (state.status === "loading") {
    return (
      <p className="note members__wait" role="status">
        {t("wait")}
      </p>
    );
  }
  if (state.status === "failed") {
    return (
      <div className="empty-state members__none" role="alert">
        <b>{t("im_fail")}</b>
        <span>{t(errorKey(state.code))}</span>
        <LinkButton onClick={() => void ask()}>{t("tryAgain")}</LinkButton>
      </div>
    );
  }
  const { people } = state;
  if (people.length === 0) {
    return (
      <div className="empty-state members__none">
        <b>{t("im_none")}</b>
        <span>{t("im_noneText")}</span>
      </div>
    );
  }

  // A person who cannot be invited any more is not chosen any more.
  const chosen = picked.filter(
    (id) => people.find((one) => one.user.id === id)?.canInvite,
  );
  const full = chosen.length >= MEMBER_INVITES_PER_CALL;
  const wanted = find.trim().toLocaleLowerCase(lang);
  const shown =
    wanted === ""
      ? people
      : people.filter((one) =>
          one.user.name.toLocaleLowerCase(lang).includes(wanted),
        );
  const toggle = (id: string) =>
    setPicked(
      chosen.includes(id)
        ? chosen.filter((one) => one !== id)
        : [...chosen, id],
    );
  const send = () =>
    run(async () => {
      setResults([]);
      const mine = ++asked.current;
      const answer = await latest.current.invite(tableId, [...chosen]);
      setResults(answer.results);
      setPicked([]);
      if (mine === asked.current) {
        setState({ status: "ok", people: answer.people });
      }
    });
  const first = people.find((one) => one.user.id === chosen[0]);

  return (
    <div className="members">
      {people.length > FIND_FROM && (
        <TextField
          label={t("im_find")}
          type="search"
          name="member"
          autoComplete="off"
          value={find}
          onChange={(event) => setFind(event.target.value)}
        />
      )}
      <div className="members__list" role="group" aria-label={t("im_list")}>
        {shown.map((one) => {
          const on = chosen.includes(one.user.id);
          const can = one.canInvite && (on || !full);
          return (
            <button
              key={one.user.id}
              type="button"
              className="member"
              aria-pressed={on}
              aria-disabled={!can || undefined}
              onClick={() => {
                if (can) toggle(one.user.id);
              }}
            >
              <span className="member__box" aria-hidden="true">
                {on && <Icon name="check" />}
              </span>
              <span className="member__name">{one.user.name}</span>
              <MemberMarks person={one} />
            </button>
          );
        })}
        {shown.length === 0 && (
          <p className="members__nomatch">{t("im_noMatch")}</p>
        )}
      </div>
      <p className="field__hint members__hint">
        {full ? t("im_max", MEMBER_INVITES_PER_CALL) : t("im_hint")}
      </p>
      <Button kind="main" busy={busy || chosen.length === 0} onClick={send}>
        {chosen.length === 0
          ? t("im_pick")
          : chosen.length === 1 && first
            ? t("im_send1", first.user.name)
            : t("im_sendN", chosen.length)}
      </Button>
      {error ? (
        <FormResult bad>{t(error)}</FormResult>
      ) : (
        <ul className="members__results" role="status" ref={answers}>
          {results.map((result) => (
            <li
              key={result.user.id}
              className={cx(result.outcome === "mail_failed" && "is-bad")}
            >
              {t(OUTCOME[result.outcome], result.user.name)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * What a member does now, in a few words after the name: on the site,
 * at this table, at another table, invited to this table already.
 */
function MemberMarks(props: { person: TablePerson }) {
  const { t } = useI18n();
  const { person } = props;
  if (person.seated) {
    return <span className="member__marks">{t("im_here")}</span>;
  }
  const marks = [
    person.online && (
      <span key="on" className="member__on">
        {t("im_online")}
      </span>
    ),
    person.busy && <span key="busy">{t("im_busy")}</span>,
    person.invitedAt !== null && <span key="inv">{t("im_invited")}</span>,
  ].filter(Boolean);
  if (marks.length === 0) return null;
  return <span className="member__marks">{marks}</span>;
}
