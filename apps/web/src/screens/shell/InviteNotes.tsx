import type { TableInfo } from "@charbarg/protocol";
import type { InviteNote as InviteNoteInfo } from "../../api/invited.ts";
import { useEffect, useRef } from "react";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button } from "../../ui/Button.tsx";
import { Emblem } from "../../ui/Icon.tsx";
import { freeSeats } from "../lobby/lobby.ts";

/** How long a note stays when nobody touches it, in milliseconds. */
export const INVITE_NOTE_MS = 30_000;
/**
 * A note with nothing to do but to read it goes sooner: it lies over
 * the table where I play.
 */
export const INVITE_NOTE_READ_MS = 12_000;

/**
 * What a note offers, from what the server says and where I am:
 * - `sit`: I can sit down at the table now.
 * - `see`: I cannot sit down now. I can look at the table.
 * - `stay`: I sit at the table on this page. Going to another table
 *   would leave my game alone, so the note has no way there. The invite
 *   waits in the lobby.
 * - `here`: the invite is for the table on this page, and I cannot sit
 *   down: there is nothing to do.
 */
export function inviteNoteKind(
  table: TableInfo,
  seatedAt: string | null,
  hereId: string | null,
): "sit" | "see" | "stay" | "here" {
  if (table.you.canSit) return "sit";
  if (table.id === hereId) return "here";
  if (seatedAt !== null && seatedAt === hereId) return "stay";
  return "see";
}

/**
 * The notes of the invites that came in while the site is open: who
 * invites me to which table, and what I can do about it. They lie at
 * the top of whatever page is open, the newest first. At a table they
 * stay off the cards.
 *
 * A note goes away by itself after `INVITE_NOTE_MS`, and sooner when
 * there is nothing to do but to read it. The time does not run while a
 * sheet is open over the page: the note waits behind it.
 * The table keeps its mark in the lobby, so nothing is lost.
 */
export function InviteNotes(props: {
  notes: readonly InviteNoteInfo[];
  /** The table where I sit now, if I sit at one. */
  seatedAt: string | null;
  /** The table of the page that is open, if it is the page of a table. */
  hereId: string | null;
  onSit: (note: InviteNoteInfo) => void;
  onSee: (note: InviteNoteInfo) => void;
  onClose: (note: InviteNoteInfo) => void;
}) {
  const { t, dir } = useI18n();
  if (props.notes.length === 0) return null;
  return (
    <div
      className="invite-notes"
      dir={dir}
      role="region"
      aria-label={t("li_mark")}
      aria-live="polite"
    >
      {props.notes.map((note) => (
        <InviteNote
          // A new invite to the same table is a new note, with new time.
          key={`${note.table.id}:${note.at}`}
          {...props}
          note={note}
        />
      ))}
    </div>
  );
}

function InviteNote(props: {
  note: InviteNoteInfo;
  seatedAt: string | null;
  hereId: string | null;
  onSit: (note: InviteNoteInfo) => void;
  onSee: (note: InviteNoteInfo) => void;
  onClose: (note: InviteNoteInfo) => void;
}) {
  const { t } = useI18n();
  const { note, seatedAt } = props;
  const { table } = note;
  const kind = inviteNoteKind(table, seatedAt, props.hereId);
  const stays =
    kind === "sit" || kind === "see" ? INVITE_NOTE_MS : INVITE_NOTE_READ_MS;

  // The newest way to close, without starting the time again.
  const close = useRef(() => {});
  useEffect(() => {
    close.current = () => props.onClose(note);
  });
  useEffect(() => {
    let shown = 0;
    const timer = setInterval(() => {
      // A sheet lies over the page: the note cannot be read or used.
      if (document.querySelector("dialog[open]")) return;
      shown += 1000;
      if (shown >= stays) close.current();
    }, 1000);
    return () => clearInterval(timer);
  }, [stays]);

  // Why I cannot sit down, when the note knows it.
  const elsewhere = seatedAt !== null && seatedAt !== table.id;
  const why =
    kind === "sit"
      ? null
      : kind === "stay"
        ? `${t("in_leave")} ${t("in_lobby")}`
        : elsewhere
          ? t("in_leave")
          : freeSeats(table) === 0
            ? t("wt_full")
            : null;
  return (
    <section className="invite-note">
      <Emblem game={table.game} />
      <div className="invite-note__text">
        <p>{t("in_text", note.by.name, t(`g_${table.game}`), table.name)}</p>
        {why && <small>{why}</small>}
      </div>
      <div className="invite-note__acts">
        {kind === "sit" && (
          <Button kind="main" onClick={() => props.onSit(note)}>
            {t("sit")}
          </Button>
        )}
        {kind === "see" && (
          <Button onClick={() => props.onSee(note)}>{t("in_see")}</Button>
        )}
        <button
          type="button"
          className="cut barbtn invite-note__later"
          onClick={() => props.onClose(note)}
        >
          {kind === "sit" || kind === "see" ? t("in_later") : t("close")}
        </button>
      </div>
    </section>
  );
}
