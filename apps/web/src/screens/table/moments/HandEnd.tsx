import type { HokmHandSummary } from "@charbarg/engine";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import { MatchPoints, type Pair } from "../../../ui/Score.tsx";
import type { TeamWords } from "../teams.ts";
import { ResultLayer, ResultNumbers } from "./Result.tsx";

/** Whole seconds from `seconds` down to 1, one step each second. */
function useCountdown(seconds: number): number {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    if (left <= 1) return;
    const timer = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);
  return left;
}

/**
 * The end of a hand, as a layer over the cloth: who won it, the tricks,
 * what it was worth (with Kot and Hakem Koti named), the match points,
 * where the Hakem goes, and the seconds to the next hand.
 */
export function HandEnd(props: {
  hand: HokmHandSummary;
  /** "We" is this team. */
  we: 0 | 1;
  /** Tricks and match points, "We" first. */
  tricks: Pair;
  points: Pair;
  /** How the two teams are named on this page. */
  words: TeamWords;
  /** The Hakem of the next hand: the name, and whether it is me. */
  nextHakem: { name: string; mine: boolean };
  /** How long the layer stays, in seconds. */
  seconds: number;
}) {
  const { t } = useI18n();
  const { hand, nextHakem, words } = props;
  const left = useCountdown(props.seconds);
  const weWon = hand.winner === props.we;
  // The Hakem stays when the team of the Hakem won the hand.
  const stays = hand.winner === hand.hakem % 2;
  const winner = words.long[weWon ? 0 : 1];
  const worth = words.watching
    ? hand.points === 1
      ? t("wt_pts1", winner)
      : t("wt_pts", hand.points, winner)
    : hand.points === 1
      ? t(weWon ? "h_pts1We" : "h_pts1They")
      : t(weWon ? "h_ptsWe" : "h_ptsThey", hand.points);
  return (
    <ResultLayer
      label={t("h_lbl", hand.handNumber)}
      title={words.won("hand", weWon)}
    >
      <ResultNumbers
        sides={[
          { label: words.short[0], points: props.tricks[0] },
          { label: words.short[1], points: props.tricks[1] },
        ]}
      />
      {hand.kot !== "none" && (
        <>
          <span className="result__worth">
            {t(hand.kot === "kot" ? "kot" : "hkoti")}
          </span>
          <p className="result__small">
            {t(hand.kot === "kot" ? "h_kotText" : "h_hkText")}
          </p>
        </>
      )}
      <p>
        <b>{worth}</b>
      </p>
      <p className="result__match">
        <span>{t("h_match")}</span>
        <MatchPoints points={props.points} labels={words.short} />
      </p>
      <p className="result__small">
        {nextHakem.mine
          ? t(stays ? "h_stayYou" : "h_moveYou")
          : t(stays ? "h_stay" : "h_move", nextHakem.name)}
      </p>
      <p className="result__next">
        {left === 1 ? t("h_next1") : t("h_next", left)}
      </p>
    </ResultLayer>
  );
}
