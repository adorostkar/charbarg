import type { InvitesResponse, Me, TableInfo } from "@charbarg/protocol";
import { useState } from "react";
import { Link } from "react-router";
import { useSubmit } from "../../api/useSubmit.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button, LangButton } from "../../ui/Button.tsx";
import { Emblem, Icon } from "../../ui/Icon.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import { InviteForm, type InviteDraft } from "../lobby/InviteForm.tsx";
import type { TableMembers } from "../lobby/MemberPicker.tsx";
import { freeSeats } from "../lobby/lobby.ts";
import { TableFacts, useGameName } from "../lobby/TableRow.tsx";

/**
 * A table before live play: who sits at it, its terms, and the buttons to
 * sit down, to invite someone and to leave.
 *
 * This page is a stand-in. It is not in the design. The designed screens
 * of the table (before the game, the game itself) take its place when
 * live play is wired.
 */
export function TableRoomScreen(props: {
  me: Me;
  table: TableInfo;
  onSit: () => Promise<void>;
  onLeave: () => Promise<void>;
  onSendInvite: (invite: InviteDraft) => Promise<void>;
  /** My invites to the site: see `TableScreenProps.invites`. */
  invites?: InvitesResponse | null;
  /** The members to choose from: see `TableShellProps.members`. */
  members?: TableMembers | null;
  /** The invite sheet is open at the start: see `TableShellProps`. */
  inviteAtStart?: boolean;
}) {
  const { t } = useI18n();
  const gameName = useGameName();
  const { me, table } = props;
  const [inviteOpen, setInviteOpen] = useState(
    props.inviteAtStart === true && props.table.you.canInvite,
  );
  const { busy, error, run } = useSubmit();

  const free = freeSeats(table);
  const state =
    table.status === "playing"
      ? t("inPlay")
      : free === 0
        ? t("w_full")
        : free === 1
          ? t("w_title1")
          : t("w_title", free);
  const info = [
    gameName(table),
    t(table.visibility === "private" ? "priv" : "open"),
    table.watchers.length > 0 && t("watching", table.watchers.length),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="table-room">
      <header className="table-bar">
        {/* A guest has only this table, so there is no way to the lobby. */}
        {me.role !== "guest" && (
          <Link className="cut barbtn barbtn--back" to="/">
            <Icon name="back" />
            <span>{t("lobby")}</span>
          </Link>
        )}
        <div className="table-bar__title">
          <h1>{table.name}</h1>
          <p>{info}</p>
        </div>
        <LangButton />
      </header>
      <main className="table-room__main">
        <section className="panel panel--pad">
          <div className="table-room__head">
            <Emblem game={table.game} />
            <div>
              <h2>{state}</h2>
              <p>
                {table.you.isHost ? t("hostYou") : t("host", table.host.name)}
              </p>
            </div>
          </div>
          <TableFacts table={table} />
          <div className="table-room__actions">
            {table.you.canSit && (
              <Button
                kind="main"
                busy={busy}
                onClick={() => void run(props.onSit)}
              >
                {t("sit")}
              </Button>
            )}
            {table.you.canInvite && (
              <Button onClick={() => setInviteOpen(true)}>
                {t("w_invite")}
              </Button>
            )}
            {table.you.seat !== null && (
              <Button busy={busy} onClick={() => void run(props.onLeave)}>
                {t("tb_leave")}
              </Button>
            )}
          </div>
          {error && (
            <p className="form-result is-bad" role="alert">
              {t(error)}
            </p>
          )}
        </section>
      </main>
      <Sheet
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title={t("invite")}
      >
        <InviteForm
          table={table}
          startTo="table"
          onSend={props.onSendInvite}
          invites={props.invites}
          members={props.members}
        />
      </Sheet>
    </div>
  );
}
