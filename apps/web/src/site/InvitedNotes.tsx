import { API, WEB_PATHS } from "@charbarg/protocol";
import { useEffect } from "react";
import { useMatch, useNavigate } from "react-router";
import { call } from "../api/client.ts";
import { errorKeyOf } from "../api/errorText.ts";
import { useI18n } from "../i18n/I18n.tsx";
import { tablePath } from "../screens/lobby/LobbyScreen.tsx";
import { InviteNotes } from "../screens/shell/InviteNotes.tsx";
import { useToast } from "../ui/Toast.tsx";
import { clearInvited, dropInvited, useInvited } from "../api/invited.ts";

/**
 * The notes of the invites that came in for me, over whatever page is
 * open behind the sign-in. "Sit down" takes the seat and goes to the
 * table. The notes are forgotten when the person signs out.
 */
export function InvitedNotes() {
  const { notes, seatedAt } = useInvited();
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const here = useMatch(WEB_PATHS.table)?.params.tableId ?? null;
  useEffect(() => clearInvited, []);
  return (
    <InviteNotes
      notes={notes}
      seatedAt={seatedAt}
      hereId={here}
      onSit={(note) => {
        const { table } = note;
        call(API.sitDown, {}, { tableId: table.id }).then(
          () => {
            dropInvited(table.id);
            void navigate(tablePath(table));
          },
          // The seat is gone, or the table is: the note says why once.
          (error: unknown) => toast(t(errorKeyOf(error))),
        );
      }}
      onSee={(note) => {
        dropInvited(note.table.id);
        void navigate(tablePath(note.table));
      }}
      onClose={(note) => dropInvited(note.table.id)}
    />
  );
}
