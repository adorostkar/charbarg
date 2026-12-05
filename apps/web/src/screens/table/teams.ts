import { useI18n } from "../../i18n/I18n.tsx";

/**
 * How the two teams of a game are named on this page.
 *
 * A player reads "We" and "They" and "Your team won". A person who
 * watches is on no team: they read "Team 1" and "Team 2", and the names
 * of the players where there is room.
 */
export interface TeamWords {
  /** The page is of a person who is on no team. */
  watching: boolean;
  /**
   * The short names, for a place with little room, such as the head of
   * a column: "We" and "They", or "Team 1" and "Team 2".
   */
  short: readonly [string, string];
  /**
   * The names for a place with room, such as the score line: for a
   * person who watches the players of each team, "Kaveh & Omid", when
   * every seat is taken. Else the short names.
   */
  long: readonly [string, string];
  /**
   * The title of a result: who won the hand or the match. `first` says
   * that the first team won (mine, or "Team 1").
   */
  won: (what: "hand" | "match", first: boolean) => string;
}

/**
 * The words for the two teams. `players` are the names of the players
 * of each team, my own team first (for a person who watches: the team
 * of the seat at the bottom of the cloth). `null` is a seat with nobody.
 */
export function useTeamWords(
  watching: boolean,
  players: readonly [readonly (string | null)[], readonly (string | null)[]],
): TeamWords {
  const { t } = useI18n();
  if (!watching) {
    const short = [t("we"), t("they")] as const;
    return {
      watching,
      short,
      long: short,
      won: (what, first) =>
        what === "hand"
          ? t(first ? "weWin" : "theyWin")
          : t(first ? "e_won" : "e_lost"),
    };
  }
  const short = [t("wt_team", 1), t("wt_team", 2)] as const;
  const names = (team: readonly (string | null)[]) =>
    team.reduce<string>(
      (all, name) => (all === "" ? name! : t("and", all, name!)),
      "",
    );
  const known = players.every(
    (team) => team.length > 0 && team.every((name) => name !== null),
  );
  const long = known
    ? ([names(players[0]), names(players[1])] as const)
    : short;
  return {
    watching,
    short,
    long,
    won: (what, first) =>
      t(what === "hand" ? "wt_handWon" : "wt_matchWon", long[first ? 0 : 1]),
  };
}
