import type { TableInfo } from "@charbarg/protocol";
import { useI18n } from "../../../i18n/I18n.tsx";
import { cx } from "../../../ui/cx.ts";
import { SignedMoney } from "../../../ui/Money.tsx";
import { lastHands, sheetRows, termsOf } from "./pokerTable.ts";

/**
 * The slim line above the cloth: the variant, the blinds and the number
 * of the hand.
 */
export function PokerScoreLine(props: { table: TableInfo; hand: number }) {
  const { t } = useI18n();
  const terms = termsOf(props.table);
  return (
    <div className="panel score-line pk-line">
      <b className="score-line__name">{t(`pv_${terms.variant}`)}</b>
      <b className="score-line__name">
        {t("pk_blinds", terms.smallBlind, terms.bigBlind)}
      </b>
      <b className="score-line__name">{t("pk_handNo", props.hand)}</b>
    </div>
  );
}

/** A number of chips won or lost, with its sign in front in both languages. */
function SignedChips(props: { chips: number }) {
  const { num } = useI18n();
  const { chips } = props;
  const sign = chips > 0 ? "+" : chips < 0 ? "−" : "";
  return (
    <b
      className={cx(
        "money",
        chips > 0 && "money--plus",
        chips < 0 && "money--minus",
      )}
    >
      <bdi dir="ltr">{sign + num(Math.abs(chips))}</bdi>
    </b>
  );
}

/**
 * The score sheet of a poker table: for each person who played, also the
 * ones who left, what they bought in for, their chips, and if they are
 * up or down. Under it are the last hands, newest first.
 *
 * All of it comes from the table. The page adds nothing up itself: it
 * only turns chips into money with the chip value of the table.
 */
export function PokerScoreSheet(props: {
  table: TableInfo;
  meId: string;
  /** A hand is in play: the chips are those of its start. */
  inPlay: boolean;
}) {
  const { t, num, money } = useI18n();
  const { table } = props;
  const terms = termsOf(table);
  const rows = sheetRows(table, props.meId);
  const hands = lastHands(table);
  // At a table with a buy-in, chips are money: the table says what one
  // chip is worth. With play chips the sheet counts chips.
  const perChip = table.chipValue || null;
  const sub =
    table.stake > 0
      ? t(
          "pk_sheetSub",
          t(`v_${terms.variant}`),
          terms.smallBlind,
          terms.bigBlind,
          money(table.stake),
        )
      : t(
          "pk_sheetSub0",
          t(`v_${terms.variant}`),
          terms.smallBlind,
          terms.bigBlind,
        );
  return (
    <div className="score-sheet pk-sheet">
      <h2 className="heading score-sheet__title">{t("scoreTitle")}</h2>
      <p className="score-sheet__sub">{sub}</p>
      {rows.length > 0 && (
        <>
          <table className="score-sheet__hands">
            <thead>
              <tr>
                <th className="label" scope="col">
                  {t("pk_cPlayer")}
                </th>
                <th className="label is-num" scope="col">
                  {t("pk_cIn")}
                </th>
                <th className="label is-num" scope="col">
                  {t("pk_cChips")}
                </th>
                <th className="label is-num" scope="col">
                  {t("pk_cNet")}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key} className={cx(row.mine && "is-current")}>
                  <td>
                    {row.name ?? t("pk_bots")}
                    {row.left && (
                      <small className="score-sheet__left">{` (${t("pk_leftTag")})`}</small>
                    )}
                  </td>
                  <td className="is-num">
                    {perChip === null
                      ? num(row.boughtIn)
                      : money(row.boughtIn * perChip)}
                  </td>
                  <td className="is-num">{num(row.chips)}</td>
                  <td className="is-num">
                    {perChip === null ? (
                      <SignedChips chips={row.net} />
                    ) : (
                      <SignedMoney amount={row.net * perChip} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note pk-sheet__note">
            {t(props.inPlay ? "pk_startNote" : "pk_nowNote")}
          </p>
        </>
      )}
      {hands.length === 0 ? (
        <p className="note">{t("ss_none")}</p>
      ) : (
        <>
          <p className="label pk-sheet__last">{t("pk_last")}</p>
          <table className="score-sheet__hands">
            <thead>
              <tr>
                <th className="label" scope="col">
                  {t("pk_cHand")}
                </th>
                <th className="label" scope="col">
                  {t("pk_cWon")}
                </th>
                <th className="label is-num" scope="col">
                  {t("pk_cPot")}
                </th>
                <th className="label" scope="col">
                  {t("pk_cWith")}
                </th>
              </tr>
            </thead>
            <tbody>
              {hands.map((hand) => (
                <tr key={hand.number}>
                  <td>{num(hand.number)}</td>
                  <td>
                    {hand.winners
                      .map((winner) => winner.name ?? t("bot"))
                      .join(t("sep"))}
                  </td>
                  <td className="is-num">{num(hand.pot)}</td>
                  <td>{hand.hand ? t(`ph_${hand.hand}`) : t("pk_noShow")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
