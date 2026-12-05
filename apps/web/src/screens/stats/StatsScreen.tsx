import type { GameId, Me, PublicUser, SiteInfo } from "@charbarg/protocol";
import { useState, type ReactNode } from "react";
import { orderGames } from "../../games.ts";
import { percent } from "../../i18n/format.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { LinkButton } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Emblem } from "../../ui/Icon.tsx";
import { SignedMoney } from "../../ui/Money.tsx";
import { Monogram } from "../../ui/Monogram.tsx";
import { FlatNote, Panel } from "../../ui/Panel.tsx";
import { Chips } from "../../ui/Pickers.tsx";
import {
  agoText,
  hasStake,
  leaderboard,
  sumTotals,
  type RecentGame,
  type StatsData,
  type Totals,
} from "./stats.ts";

/**
 * The stats and leaderboard page: my summary, my games, the leaderboard
 * with its game filter, my recent games and my best partner.
 * A panel with nothing to show says so in one line.
 * It goes inside a `SiteShell`.
 */
export function StatsScreen(props: {
  me: Me;
  site: SiteInfo;
  stats: StatsData;
  /** The time, for "3 days ago". The default is now. */
  now?: Date;
  onSeeAllGames: () => void;
}) {
  const { t, num, lang, money } = useI18n();
  const { stats, me } = props;
  const [filter, setFilter] = useState<"all" | GameId>("all");
  const [now] = useState(() => (props.now ?? new Date()).getTime());

  const games = orderGames(props.site.games);
  const staked = games.filter(hasStake);
  const total = sumTotals(stats.mine, games);
  const board = leaderboard(stats.players, filter, games);
  const mine = games.filter((game) => stats.mine[game]);

  const head = (first: ReactNode) => (
    <thead>
      <tr>
        {first}
        <th className="label is-num" scope="col">
          {t("c_played")}
        </th>
        <th className="label is-num" scope="col">
          {t("c_won")}
        </th>
        <th className="label is-num is-wide" scope="col">
          {t("c_pct")}
        </th>
        <th className="label is-num" scope="col">
          {t("c_net")}
        </th>
      </tr>
    </thead>
  );
  const cells = (totals: Totals, net: ReactNode) => (
    <>
      <td className="is-num">{num(totals.played)}</td>
      <td className="is-num">{num(totals.won)}</td>
      <td className="is-num is-wide">
        {percent(lang, totals.won, totals.played)}
      </td>
      <td className="is-num">{net}</td>
    </>
  );

  const names = (people: readonly PublicUser[]) =>
    people.length === 2
      ? t("and", people[0]!.name, people[1]!.name)
      : people.map((person) => person.name).join(t("sep"));
  const withWhom = (game: RecentGame) =>
    game.chips
      ? t("recPoker", money(game.chips.in), money(game.chips.out))
      : game.partner
        ? t("recWith", game.partner.name, names(game.opponents))
        : t("recVs", names(game.opponents));

  return (
    <main className="stats">
      <div>
        <div className="page-hello">
          <h1>{t("statsH")}</h1>
          <p>{t("statsSub")}</p>
        </div>

        <div className="panel stats-summary">
          <div>
            <b>{num(total.played)}</b>
            <span>{t("st_m")}</span>
          </div>
          <div>
            <b>{num(total.won)}</b>
            <span>
              {t(
                "st_w",
                total.played > 0
                  ? Math.round((100 * total.won) / total.played)
                  : 0,
              )}
            </span>
          </div>
          <div>
            <SignedMoney amount={total.net} />
            <span>{t("st_n")}</span>
          </div>
        </div>

        <Panel title={t("yourGames")}>
          {mine.length === 0 ? (
            <p className="panel__text">{t("st_none")}</p>
          ) : (
            <table className="stats-table">
              {head(
                <th className="label" scope="col">
                  {t("c_game")}
                </th>,
              )}
              <tbody>
                {mine.map((game) => {
                  const totals = stats.mine[game]!;
                  return (
                    <tr key={game}>
                      <td>
                        <span className="stats-name">
                          <Emblem game={game} />
                          {t(`g_${game}`)}
                        </span>
                      </td>
                      {cells(
                        totals,
                        hasStake(game) ? (
                          <SignedMoney amount={totals.net} />
                        ) : (
                          "–"
                        ),
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {stats.mine["twenty-one"] && <p className="note">{t("n21")}</p>}
        </Panel>

        <Panel title={t("lbH")}>
          {board.length === 0 ? (
            <p className="panel__text">{t("lbNone")}</p>
          ) : (
            <>
              <p className="panel__text">
                {t("lbSub", stats.players.length, stats.memberCount)}
              </p>
              <Chips
                label={t("nt_game")}
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "all" as const, label: t("all") },
                  ...staked.map((game) => ({
                    value: game,
                    label: t(`g_${game}`),
                    emblem: game,
                  })),
                ]}
              />
              <table className="stats-table">
                {head(
                  <>
                    <th className="label is-rank" scope="col">
                      #
                    </th>
                    <th className="label" scope="col">
                      {t("c_player")}
                    </th>
                  </>,
                )}
                <tbody>
                  {board.map((row, index) => {
                    const self = row.user.id === me.id;
                    return (
                      <tr key={row.user.id} className={cx(self && "is-self")}>
                        <td className="is-rank">{num(index + 1)}</td>
                        <td>
                          <span className="stats-name">
                            <Monogram name={row.user.name} />
                            {row.user.name}
                            {self && (
                              <>
                                {" "}
                                <i>{t("youTag")}</i>
                              </>
                            )}
                          </span>
                        </td>
                        {cells(
                          row.totals,
                          <SignedMoney amount={row.totals.net} />,
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          )}
        </Panel>
      </div>

      <aside>
        <Panel title={t("recH")}>
          {stats.recent.length === 0 ? (
            <p className="panel__text">{t("recNone")}</p>
          ) : (
            <>
              <ul className="recent">
                {stats.recent.map((game) => (
                  <li key={game.id}>
                    <Emblem game={game.game} />
                    <div className="recent__text">
                      <b>{game.tableName}</b>
                      <span className="recent__result">
                        {agoText(game.endedAt, now, lang, t)} ·{" "}
                        {t(game.won ? "r_won" : "r_lost")}
                        {game.score &&
                          ` ${num(game.score[0])} – ${num(game.score[1])}`}
                      </span>
                      <span>{withWhom(game)}</span>
                    </div>
                    <SignedMoney amount={game.net} />
                  </li>
                ))}
              </ul>
              <LinkButton onClick={props.onSeeAllGames}>
                {t("seeGames")}
              </LinkButton>
            </>
          )}
          {stats.bestPartner && (
            <FlatNote label={t("palL")}>
              {t(
                "pal",
                stats.bestPartner.user.name,
                stats.bestPartner.won,
                stats.bestPartner.played,
              )}
            </FlatNote>
          )}
        </Panel>
      </aside>
    </main>
  );
}
