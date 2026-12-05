import { TWENTY_ONE_MAX_BET, TWENTY_ONE_MIN_BET } from "@charbarg/engine";
import { useI18n } from "../../../i18n/I18n.tsx";
import { cx } from "../../../ui/cx.ts";
import type { MyRound, SheetLine } from "./twentyOneTable.ts";

/**
 * Chips won or lost, with the sign in front in both languages: "+75",
 * "−40", "0". A loss is red where `tone` is set.
 */
export function Net(props: { chips: number; tone?: boolean }) {
  const { num } = useI18n();
  const { chips } = props;
  const sign = chips > 0 ? "+" : chips < 0 ? "−" : "";
  return (
    <bdi dir="ltr" className={cx(props.tone && chips < 0 && "t21-net--minus")}>
      {sign + num(Math.abs(chips))}
    </bdi>
  );
}

/**
 * The slim score line above the cloth. 21 has no match points: the line
 * names the game, the limits of a bet, and the round.
 */
export function TwentyOneScoreLine(props: { round: number }) {
  const { t } = useI18n();
  return (
    <div className="panel score-line t21-line">
      <div className="score-line__team score-line__team--we">
        <b className="score-line__name">{t("g_twenty-one")}</b>
      </div>
      <div className="score-line__points">
        <b className="score-line__name">
          {t("t21_limits", TWENTY_ONE_MIN_BET, TWENTY_ONE_MAX_BET)}
        </b>
      </div>
      <div className="score-line__team score-line__team--they">
        <b className="score-line__name">{t("t21_round", props.round)}</b>
      </div>
    </div>
  );
}

/**
 * The score sheet of a 21 table: every player with their chips and what
 * the round that just ended gave them, and under it my own last rounds.
 * My own line is the marked row.
 */
export function TwentyOneScoreSheet(props: {
  lines: readonly SheetLine[];
  rounds: readonly MyRound[];
  /** I sit at the table, or I sat at it before: my rounds show. */
  mine: boolean;
}) {
  const { t, num } = useI18n();
  const { lines, rounds } = props;
  return (
    <div className="score-sheet t21-sheet">
      <h2 className="heading score-sheet__title">{t("scoreTitle")}</h2>
      <p className="score-sheet__sub">{t("t21_sheetSub")}</p>
      {lines.length > 0 && (
        <table className="score-sheet__hands">
          <thead>
            <tr>
              <th className="label" scope="col">
                {t("c_player")}
              </th>
              <th className="label is-num" scope="col">
                {t("t21_cChips")}
              </th>
              <th className="label is-num" scope="col">
                {t("t21_cRound")}
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr
                key={line.id}
                className={cx(line.me && !line.left && "is-current")}
              >
                <td>
                  {line.name}
                  {line.left && (
                    <>
                      {/* Read out between the name and the mark, not shown:
                          the mark stands on a line of its own. */}
                      <span className="sr-only"> · </span>
                      <small className="score-sheet__left">
                        {t("t21_left")}
                      </small>
                    </>
                  )}
                </td>
                <td className="is-num">{num(line.chips)}</td>
                <td className="is-num">
                  {line.round !== null && <Net chips={line.round} tone />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {props.mine && (
        <>
          <p className="label t21-sheet__mine">{t("t21_mine")}</p>
          {rounds.length === 0 ? (
            <p className="note">{t("t21_mineNone")}</p>
          ) : (
            <table className="score-sheet__hands">
              <thead>
                <tr>
                  <th className="label" scope="col">
                    {t("t21_cNo")}
                  </th>
                  <th className="label is-num" scope="col">
                    {t("t21_cHands")}
                  </th>
                  <th className="label is-num" scope="col">
                    {t("t21_cBet")}
                  </th>
                  <th className="label is-num" scope="col">
                    {t("t21_cRes")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rounds.map((round) => (
                  <tr key={round.number}>
                    <td>{num(round.number)}</td>
                    <td className="is-num">{num(round.hands)}</td>
                    <td className="is-num">{num(round.bet)}</td>
                    <td className="is-num">
                      <Net chips={round.net} tone />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}
