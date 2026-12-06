import type { SeatInfo, TableInfo } from "@charbarg/protocol";
import type { ReactNode } from "react";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Emblem, Icon } from "../../ui/Icon.tsx";
import { freeSeats, rowAction, shuffleOf, stakeKind } from "./lobby.ts";

/** Seat pips: filled lapis is a person, turquoise is a bot, empty is free. */
export function SeatPips(props: { seats: readonly SeatInfo[] }) {
  // People first, then bots, then the free seats.
  const order = { person: 0, bot: 1, empty: 2 };
  const seats = [...props.seats].sort((a, b) => order[a.kind] - order[b.kind]);
  return (
    <span className="pips" aria-hidden="true">
      {seats.map((seat, i) => (
        <i
          key={i}
          className={cx(
            "pip",
            seat.kind !== "empty" && "is-on",
            seat.kind === "bot" && "is-bot",
          )}
        />
      ))}
    </span>
  );
}

/**
 * How much the cards are shuffled at a table, as one term of the table:
 * "Light shuffle". `null` for the full shuffle, which is what a person
 * expects: nothing is said about it.
 */
export function useShuffleTerm(): (
  table: Pick<TableInfo, "game" | "options">,
) => string | null {
  const { t } = useI18n();
  return (table) => {
    const level = shuffleOf(table);
    return level === "full" ? null : t(`shuffle_${level}`);
  };
}

/**
 * The facts of a table: who sits at it, and its terms divided by thin
 * lines (the state, open or private, bots, the stake, a shuffle that is
 * not full, voice, watchers).
 */
export function TableFacts(props: { table: TableInfo }) {
  const { t, money } = useI18n();
  const shuffle = useShuffleTerm()(props.table);
  const { table } = props;
  const seated = table.seats.filter((seat) => seat.kind !== "empty");
  const names = seated
    .map((seat) => (seat.kind === "person" ? seat.user.name : t("bot")))
    .join(t("sep"));

  const terms: ReactNode[] = [
    table.status === "playing" ? (
      <span className="terms__state terms__state--play">{t("inPlay")}</span>
    ) : (
      <span className="terms__state terms__state--wait">
        {t("waitN", freeSeats(table))}
      </span>
    ),
    table.visibility === "private" ? (
      <>
        <Icon name="lock" />
        {t("priv")}
      </>
    ) : (
      t("open")
    ),
  ];
  const stake = stakeKind(table.game);
  // A 21 table has the computer as dealer: nothing to say about bots.
  if (table.game !== "twenty-one") {
    terms.push(t(table.botsAllowed ? "botsOk" : "botsNo"));
  }
  terms.push(
    stake === "none"
      ? t("noStake")
      : t(stake === "buy-in" ? "buyin" : "stake", money(table.stake)),
  );
  if (shuffle !== null) terms.push(shuffle);
  if (table.voice) {
    terms.push(
      <>
        <Icon name="mic" />
        {t("voiceTerm")}
      </>,
    );
  }
  if (table.watchers.length > 0) {
    terms.push(t("watching", table.watchers.length));
  }

  return (
    <>
      <div className="table-row__seats">
        <SeatPips seats={table.seats} />
        <span>{t("seatsOf", seated.length, table.seats.length)}</span>
        <span>{names}</span>
      </div>
      <div className="terms">
        <div className="terms__in">
          {terms.map((term, i) => (
            <span key={i}>{term}</span>
          ))}
        </div>
      </div>
    </>
  );
}

/** The name of the game of a table, with its variant if it has one. */
export function useGameName(): (table: TableInfo) => string {
  const { t } = useI18n();
  return (table) =>
    t(`g_${table.game}`) +
    (table.variant ? ` · ${t(`v_${table.variant}` as "v_holdem")}` : "");
}

/** One table in the lobby list. */
export function TableRow(props: {
  table: TableInfo;
  onSit: (table: TableInfo) => void;
  onWatch: (table: TableInfo) => void;
  onInvite: (table: TableInfo) => void;
}) {
  const { t } = useI18n();
  const gameName = useGameName();
  const { table } = props;
  const action = rowAction(table);
  return (
    <article className="table-row">
      <div className="table-row__id">
        <Emblem game={table.game} />
        <div>
          <div className="table-row__game">{gameName(table)}</div>
          <h3>{table.name}</h3>
          <div className="table-row__host">
            {table.you.isHost ? t("hostYou") : t("host", table.host.name)}
          </div>
        </div>
      </div>
      <div className="table-row__meta">
        <TableFacts table={table} />
      </div>
      <div className="table-row__action">
        {action === "invite" && (
          <Button onClick={() => props.onInvite(table)}>
            {t("inviteBtn")}
          </Button>
        )}
        {action === "sit" && (
          <Button kind="dark" onClick={() => props.onSit(table)}>
            {t("sit")}
          </Button>
        )}
        {action === "watch" && (
          <Button onClick={() => props.onWatch(table)}>{t("watch")}</Button>
        )}
      </div>
    </article>
  );
}
