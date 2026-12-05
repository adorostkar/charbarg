import type { GameId } from "@charbarg/protocol";
import type { ComponentType } from "react";
import { CharbargTableScreen } from "../screens/table/charbarg/CharbargTableScreen.tsx";
import type { CharbargGameMessage } from "../screens/table/charbarg/charbargTable.ts";
import { HokmTableScreen } from "../screens/table/HokmTableScreen.tsx";
import type { HokmGameMessage } from "../screens/table/hokmTable.ts";
import type { ShelemGameMessage } from "../screens/table/shelem/shelemTable.ts";
import { ShelemTableScreen } from "../screens/table/shelem/ShelemTableScreen.tsx";
import type { SpadesGameMessage } from "../screens/table/spades/spadesTable.ts";
import { SpadesTableScreen } from "../screens/table/spades/SpadesTableScreen.tsx";
import type { TableScreenProps } from "../screens/table/tableScreen.ts";
import { TwentyOneTableScreen } from "../screens/table/twenty-one/TwentyOneTableScreen.tsx";
import type { TwentyOneGameMessage } from "../screens/table/twenty-one/twentyOneTable.ts";
import { PokerTable } from "./pokerTable.tsx";

/*
 * The table screen of each game. The page of a table picks its screen
 * here, by the game of the table. A game with no line here shows the
 * plain page with the people and the terms of the table.
 *
 * To add a game: write its screen on `TableShell`, with the props of
 * `TableScreenProps`, and add one line below.
 */

/** The view of a Hokm table is the Hokm view of the engine. */
function HokmTable(props: TableScreenProps) {
  return (
    <HokmTableScreen {...props} game={props.game as HokmGameMessage | null} />
  );
}

/** The view of a Charbarg table is the Charbarg view of the engine. */
function CharbargTable(props: TableScreenProps) {
  return (
    <CharbargTableScreen
      {...props}
      game={props.game as CharbargGameMessage | null}
    />
  );
}

/** The view of a Shelem table is the Shelem view of the engine. */
function ShelemTable(props: TableScreenProps) {
  return (
    <ShelemTableScreen
      {...props}
      game={props.game as ShelemGameMessage | null}
    />
  );
}

/** The view of a Spades table is the Spades view of the engine. */
function SpadesTable(props: TableScreenProps) {
  return (
    <SpadesTableScreen
      {...props}
      game={props.game as SpadesGameMessage | null}
    />
  );
}

/** The view of a 21 table is the view of 21 of the engine. */
function TwentyOneTable(props: TableScreenProps) {
  return (
    <TwentyOneTableScreen
      {...props}
      game={props.game as TwentyOneGameMessage | null}
    />
  );
}

export const TABLE_SCREENS: Partial<
  Record<GameId, ComponentType<TableScreenProps>>
> = {
  hokm: HokmTable,
  charbarg: CharbargTable,
  shelem: ShelemTable,
  poker: PokerTable,
  "twenty-one": TwentyOneTable,
  spades: SpadesTable,
};
