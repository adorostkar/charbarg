import type { SeatInfo, TableInfo } from "@charbarg/protocol";
import type { ReactNode } from "react";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Emblem, Icon } from "../../ui/Icon.tsx";
import {
  freeSeats,
  rowAction,
  shelemRulesOf,
  shuffleOf,
  stakeKind,
} from "./lobby.ts";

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
 * The terms of a table that come from the settings of its game, each
 * in a few words: the rules of a Shelem table ("Made bid: only the
 * bid", "Failed bid: double at most"), and how much the cards are
 * shuffled ("Light shuffle").
 *
 * Only what differs from the game as it is when nothing is chosen. A
 * person expects that game, so nothing is said about it: most tables
 * have no such term.
 */
export function useGameTerms(): (
  table: Pick<TableInfo, "game" | "options">,
) => string[] {
  const { t } = useI18n();
  return (table) => {
    const terms = shelemRulesOf(table).map((rule) =>
      t(rule === "strict" ? "term_shStrict" : "term_shDouble"),
    );
    const level = shuffleOf(table);
    if (level !== "full") terms.push(t(`shuffle_${level}`));
    return terms;
  };
}

/**
 * Terms in one line of text, with a dot between them. A line that is
 * too long breaks at a dot, never inside a term.
 */
export function termsLine(terms: readonly string[]): string {
  return terms.map((term) => term.replaceAll(" ", "\u00a0")).join(" · ");
}

/**
 * The facts of a table: who sits at it, and its terms divided by thin
 * lines (the state, open or private, bots, the stake, the settings of
 * the game that are not the usual ones, voice, watchers).
 */
export function TableFacts(props: { table: TableInfo }) {
  const { t, money } = useI18n();
  const gameTerms = useGameTerms()(props.table);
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
  terms.push(...gameTerms);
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
  const { invited } = table.you;
  return (
    <article className={cx("table-row", invited && "is-invited")}>
      {invited && (
        <div className="table-row__invited">{t("li_by", invited.by.name)}</div>
      )}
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
