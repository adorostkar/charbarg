import { API } from "@charbarg/protocol";
import { call } from "../api/client.ts";
import { errorKeyOf } from "../api/errorText.ts";
import { useI18n } from "../i18n/I18n.tsx";
import { PokerTableScreen } from "../screens/table/poker/PokerTableScreen.tsx";
import type { PokerGameMessage } from "../screens/table/poker/pokerTable.ts";
import type { TableScreenProps } from "../screens/table/tableScreen.ts";
import { useToast } from "../ui/Toast.tsx";

/**
 * The poker table, wired to the server. The view of a poker table is the
 * poker view of the engine.
 *
 * A table of hands has calls that a match does not have: sit down at a
 * chosen seat, buy in again, put a bot on a seat and take it off. The
 * page of a table does not make them yet, so they are made here. The
 * table socket then sends the table as it is after the call.
 */
export function PokerTable(props: TableScreenProps) {
  const { t } = useI18n();
  const toast = useToast();
  const tableId = props.table.id;
  /** Make a call. A refusal shows as a short note. */
  const run = (work: () => Promise<unknown>) => {
    work().catch((error: unknown) => toast(t(errorKeyOf(error))));
  };
  return (
    <PokerTableScreen
      {...props}
      game={props.game as PokerGameMessage | null}
      onSitAt={(seat) =>
        run(() =>
          call(API.sitDown, seat === undefined ? {} : { seat }, { tableId }),
        )
      }
      onBuyIn={() => run(() => call(API.buyIn, null, { tableId }))}
      onSeatBot={(seat) => run(() => call(API.addBot, { seat }, { tableId }))}
      onRemoveBot={(seat) =>
        run(() => call(API.removeBot, null, { tableId, seat: String(seat) }))
      }
    />
  );
}
