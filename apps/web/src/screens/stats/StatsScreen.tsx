import {
  LEADERBOARD_GAMES,
  type HistoryGame,
  type LeaderboardFilter,
  type LeaderboardResponse,
  type LeaderboardRow,
  type Me,
  type SiteInfo,
  type StatsResponse,
  type Totals,
} from "@charbarg/protocol";
import { useState, type ReactNode } from "react";
import { orderGames } from "../../games.ts";
import { percent } from "../../i18n/format.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button, LinkButton } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Emblem } from "../../ui/Icon.tsx";
import { SignedMoney } from "../../ui/Money.tsx";
import { Monogram } from "../../ui/Monogram.tsx";
import { FlatNote, Panel } from "../../ui/Panel.tsx";
import { Chips } from "../../ui/Pickers.tsx";
import {
  agoText,
  hasStake,
  matchPeople,
  scoreMineFirst,
  sumTotals,
} from "./stats.ts";

/** How many recent games show before "See all games". */
export const RECENT_SHOWN = 5;

/**
 * The stats and leaderboard page: my summary, my games, the leaderboard
 * with its game filter, my recent games and my best partner.
 * A panel with nothing to show says so.
 * It goes inside a `SiteShell`.
 */
export function StatsScreen(props: {
  me: Me;
  site: SiteInfo;
  /** My numbers, as `getStats` gives them. */
  stats: StatsResponse;
  /**
   * The leaderboard, as `getLeaderboard` gives it. While the board of a
   * new filter is on its way, this is still the one before. `null` for a
   * guest: the leaderboard is for members.
   */
  board: LeaderboardResponse | null;
  /** The game filter of the leaderboard. */
  filter: LeaderboardFilter;
  onFilter: (filter: LeaderboardFilter) => void;
  /** My games that are over, newest first, as far as they are loaded. */
  history: readonly HistoryGame[];
  /** The server has older games than these. */
  hasOlder: boolean;
  /** Load the next part of the history. */
  onOlder: () => Promise<void>;
  /** "See the tables", when I have not finished a game. */
  onSeeTables: () => void;
  /** The time, for "3 days ago". The default is now. */
  now?: Date;
}) {
  const { t, num, lang, money } = useI18n();
  const { stats, me, board, history } = props;
  const [now] = useState(() => (props.now ?? new Date()).getTime());
  // "See all games" was used: the whole loaded list shows.
  const [all, setAll] = useState(false);
  const [loading, setLoading] = useState(false);

  const games = orderGames(props.site.games);
  const staked = games.filter((game) => LEADERBOARD_GAMES.includes(game));
  const total = sumTotals(stats.games, games);
  const mine = games.filter((game) => stats.games[game]);
  // My own row comes after the first ten when I am not among them.
  const rows: LeaderboardRow[] = board
    ? board.you && !board.rows.some((row) => row.user.id === me.id)
      ? [...board.rows, board.you]
      : board.rows
    : [];
  const shown = all ? history : history.slice(0, RECENT_SHOWN);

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

  const names = (people: readonly string[]) =>
    people.length === 2
      ? t("and", people[0]!, people[1]!)
      : people.join(t("sep"));
  const words = { bot: t("bot"), botN: (n: number) => t("botN", n) };
  /** "Won 7 – 4", or "Lost · Mina left the table". */
  const result = (game: HistoryGame) => {
    const outcome = t(`r_${game.outcome}`);
    if (game.kind === "poker") return outcome;
    const score = scoreMineFirst(game);
    if (score) return `${outcome} ${score.map((n) => num(n)).join(" – ")}`;
    const { leftBy } = matchPeople(game, me.id, words);
    if (leftBy === null) return outcome;
    return `${outcome} · ${leftBy === "me" ? t("recLeftYou") : t("l_botT", leftBy)}`;
  };
  const withWhom = (game: HistoryGame) => {
    if (game.kind === "poker") {
      return t("recPoker", money(game.boughtIn), money(game.leftWith));
    }
    const { partners, opponents } = matchPeople(game, me.id, words);
    return partners.length > 0
      ? t("recWith", names(partners), names(opponents))
      : t("recVs", names(opponents));
  };

  return (
    <main className="stats">
      <div>
        <div className="page-hello">
          <h1>{t("statsH")}</h1>
          <p>{t("statsSub")}</p>
        </div>

        {mine.length > 0 && (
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
        )}

        <Panel title={t("yourGames")}>
          {mine.length === 0 ? (
            <div className="empty-state">
              <b>{t("em_st")}</b>
              <span>{t("em_stText")}</span>
              <Button kind="dark" onClick={props.onSeeTables}>
                {t("em_stGo")}
              </Button>
            </div>
          ) : (
            <table className="stats-table">
              {head(
                <th className="label" scope="col">
                  {t("c_game")}
                </th>,
              )}
              <tbody>
                {mine.map((game) => {
                  const totals = stats.games[game]!;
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
          {stats.games["twenty-one"] && <p className="note">{t("n21")}</p>}
        </Panel>

        {board && (
          <Panel title={t("lbH")}>
            {board.game === "all" && board.players === 0 ? (
              <div className="empty-state">
                <b>{t("em_lb")}</b>
                <span>{t("em_lbText")}</span>
              </div>
            ) : (
              <>
                <p className="panel__text">
                  {t("lbSub", board.rows.length, board.memberCount)}
                </p>
                <Chips
                  label={t("nt_game")}
                  value={props.filter}
                  onChange={props.onFilter}
                  options={[
                    { value: "all" as const, label: t("all") },
                    ...staked.map((game) => ({
                      value: game,
                      label: t(`g_${game}`),
                      emblem: game,
                    })),
                  ]}
                />
                {rows.length === 0 ? (
                  <p className="stats__none">
                    {board.game !== "all" && t("em_lbG", t(`g_${board.game}`))}
                  </p>
                ) : (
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
                      {rows.map((row) => {
                        const self = row.user.id === me.id;
                        return (
                          <tr
                            key={row.user.id}
                            className={cx(self && "is-self")}
                          >
                            <td className="is-rank">{num(row.rank)}</td>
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
                )}
                {rows.length > 0 && board.you === null && (
                  <p className="note">{t("em_lbMe")}</p>
                )}
              </>
            )}
          </Panel>
        )}
      </div>

      <aside>
        <Panel title={t("recH")}>
          {history.length === 0 ? (
            <p className="stats__none">{t("em_rec")}</p>
          ) : (
            <>
              <ul className="recent">
                {shown.map((game) => (
                  <li key={`${game.kind}-${game.id}`}>
                    <Emblem game={game.game} />
                    <div className="recent__text">
                      <b>{game.tableName}</b>
                      <span className="recent__result">
                        {agoText(game.endedAt, now, lang, t)} · {result(game)}
                      </span>
                      <span>{withWhom(game)}</span>
                    </div>
                    <SignedMoney amount={game.net} />
                  </li>
                ))}
              </ul>
              {!all && (history.length > RECENT_SHOWN || props.hasOlder) && (
                <LinkButton onClick={() => setAll(true)}>
                  {t("seeGames")}
                </LinkButton>
              )}
              {all && props.hasOlder && (
                <LinkButton
                  disabled={loading}
                  onClick={async () => {
                    setLoading(true);
                    try {
                      await props.onOlder();
                    } finally {
                      setLoading(false);
                    }
                  }}
                >
                  {t("recOlder")}
                </LinkButton>
              )}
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
