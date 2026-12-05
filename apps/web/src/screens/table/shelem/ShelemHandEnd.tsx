import { teamOf, type ShelemHandSummary } from "@charbarg/engine";
import { useI18n } from "../../../i18n/I18n.tsx";
import { MatchPoints } from "../../../ui/Score.tsx";
import { Gain } from "../bidding/Points.tsx";
import { useCountdown } from "../bidding/useCountdown.ts";
import { ResultLayer } from "../moments/Result.tsx";
import type { TeamWords } from "../teams.ts";
import { useBidText } from "./ShelemBidding.tsx";
import { penaltyTimes } from "./shelemTable.ts";

/**
 * The end of a hand, as a layer over the cloth: if the bid was made, who
 * bid what, the points each team made and what it scored for them, why
 * a failed bid cost double or triple, the score of the match, and the
 * seconds to the next hand.
 */
export function ShelemHandEnd(props: {
  hand: ShelemHandSummary;
  /** "We" is this team. */
  we: 0 | 1;
  /** How the two teams are named on this page. */
  words: TeamWords;
  /** The declarer: the name, and whether it is me. */
  declarer: { name: string; mine: boolean };
  /** How long the layer stays, in seconds. */
  seconds: number;
}) {
  const { t, num } = useI18n();
  const bidText = useBidText();
  const { hand, we, declarer, words } = props;
  const left = useCountdown(props.seconds);
  const ours = teamOf(hand.declarer) === we;
  const they = we === 0 ? 1 : 0;
  const times = penaltyTimes(hand);
  const column = (label: string, team: 0 | 1) => (
    <span>
      <i>{label}</i>
      <b>{num(hand.made[team])}</b>
      <u>
        <Gain value={hand.points[team]} />
      </u>
    </span>
  );
  return (
    <ResultLayer
      label={t("h_lbl", hand.handNumber)}
      title={
        // A person who watches is on no team: the title names the team.
        words.watching
          ? t(
              hand.success ? "sh_madeTeam" : "sh_failTeam",
              words.long[ours ? 0 : 1],
            )
          : t(
              ours
                ? hand.success
                  ? "sh_madeWe"
                  : "sh_failWe"
                : hand.success
                  ? "sh_madeThey"
                  : "sh_failThey",
            )
      }
    >
      <p className="result__by">
        {t(
          declarer.mine ? "sh_byYou" : "sh_by",
          declarer.name,
          bidText(hand.bid),
          t(`s_${hand.trump}`),
        )}
      </p>
      <span className="label">{t("sh_madeL")}</span>
      <div className="result__numbers">
        {column(words.short[0], we)}
        <em>–</em>
        {column(words.short[1], they)}
      </div>
      {times > 1 && (
        <p className="result__small">{t(times === 3 ? "sh_x3" : "sh_x2")}</p>
      )}
      <p className="result__match">
        <span>{t("h_match")}</span>
        <MatchPoints
          points={[hand.score[we], hand.score[they]]}
          labels={words.short}
        />
      </p>
      <p className="result__next">
        {left === 1 ? t("h_next1") : t("h_next", left)}
      </p>
    </ResultLayer>
  );
}
