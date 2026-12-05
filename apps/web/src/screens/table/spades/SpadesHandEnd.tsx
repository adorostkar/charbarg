import type { Seat, SpadesHandSummary, Team } from "@charbarg/engine";
import type { ReactNode } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import { MatchPoints } from "../../../ui/Score.tsx";
import { Gain } from "../bidding/Points.tsx";
import { useCountdown } from "../bidding/useCountdown.ts";
import { ResultLayer } from "../moments/Result.tsx";
import type { TeamWords } from "../teams.ts";
import { useBidText } from "./SpadesBidding.tsx";
import { madeBid, nilResult, teamCount } from "./spadesTable.ts";

/**
 * The end of a hand, as a layer over the cloth: if my team made its bid,
 * and a small table with a column for each team: the bid, the tricks
 * won, a Nil and what it was worth, the bags, the cost of 10 bags, and
 * the points of the hand. Then the score of the match and the seconds to
 * the next hand.
 */
export function SpadesHandEnd(props: {
  hand: SpadesHandSummary;
  /** "We" is this team. */
  we: Team;
  /** How the two teams are named on this page. */
  words: TeamWords;
  /** The name to show for a game seat. My own seat says "You". */
  whoOf: (seat: Seat) => string;
  /** How long the layer stays, in seconds. */
  seconds: number;
}) {
  const { t, num } = useI18n();
  const bidText = useBidText();
  const { hand, we, words } = props;
  const left = useCountdown(props.seconds);
  const they: Team = we === 0 ? 1 : 0;
  const teams = [we, they] as const;
  const counts = teams.map((team) =>
    teamCount(team, hand.bids, hand.tricksWon),
  );
  const anyNil = counts.some((count) => count.nils.length > 0);
  const anyPenalty = hand.bagPenalty.some((points) => points > 0);

  const row = (
    label: string,
    cell: (team: Team, index: number) => ReactNode,
    total = false,
  ) => (
    <tr className={total ? "result-table__total" : undefined}>
      <th scope="row">{label}</th>
      {teams.map((team, index) => (
        <td key={team}>{cell(team, index)}</td>
      ))}
    </tr>
  );

  return (
    <ResultLayer
      label={t("h_lbl", hand.handNumber)}
      title={
        // A person who watches is on no team: the title names the team.
        words.watching
          ? t(madeBid(we, hand) ? "sp_madeTeam" : "sp_failTeam", words.long[0])
          : t(madeBid(we, hand) ? "sp_madeWe" : "sp_failWe")
      }
    >
      <table className="result-table">
        <thead>
          <tr>
            <th />
            <th scope="col">{words.short[0]}</th>
            <th scope="col">{words.short[1]}</th>
          </tr>
        </thead>
        <tbody>
          {row(t("sp_rBid"), (_, index) => {
            const { bid, nils } = counts[index]!;
            return nils.reduce(
              (text, seat) => t("sp_plus", text, bidText(hand.bids[seat]!)),
              num(bid),
            );
          })}
          {row(t("sp_rWon"), (_, index) => num(counts[index]!.won))}
          {anyNil &&
            row(t("nil"), (_, index) => {
              const { nils } = counts[index]!;
              if (nils.length === 0) return "–";
              return nils.map((seat) => {
                const { made, points } = nilResult(seat, hand);
                return (
                  <span key={seat}>
                    {t(made ? "sp_nilOk" : "sp_nilNo", props.whoOf(seat))}
                    <small>
                      <Gain value={points} />
                    </small>
                  </span>
                );
              });
            })}
          {row(t("sp_rBags"), (team) => (
            <>
              {hand.bagsTaken[team] > 0 ? (
                <Gain value={hand.bagsTaken[team]} />
              ) : (
                num(0)
              )}
              <small>{t("sp_now", hand.bags[team])}</small>
            </>
          ))}
          {anyPenalty &&
            row(t("sp_r10"), (team) =>
              hand.bagPenalty[team] > 0 ? (
                <Gain value={-hand.bagPenalty[team]} />
              ) : (
                "–"
              ),
            )}
          {row(
            t("sp_rPts"),
            (team) => (
              <Gain value={hand.points[team]} />
            ),
            true,
          )}
        </tbody>
      </table>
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
