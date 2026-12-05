import type { GameId } from "@charbarg/protocol";
import type { ReactNode } from "react";
import { Cloth, ClothArt } from "../../ui/Cloth.tsx";

/**
 * The cloth of a table with up to four sides, and where things lie on
 * it: a mark in the corner (the trump of Hokm), the seat at the top, the
 * middle between the two side seats, the row of the seat at the bottom,
 * and under it the hand.
 *
 * Every game and every moment of a table fills these places with its own
 * parts. A side with no seat (`null`) keeps its place, so the middle
 * stays in the middle.
 */
export function TableCloth(props: {
  /** The game, for the line art in the middle of the cloth. */
  game: GameId;
  /** The mark in the top corner, such as the trump of the hand. */
  corner?: ReactNode;
  top: ReactNode;
  west: ReactNode;
  east: ReactNode;
  /** What lies in the middle: the trick, or the words of a moment. */
  middle: ReactNode;
  /** A small ivory note at the lower edge of the middle. */
  slip?: ReactNode;
  /** The row of the seat at the bottom. */
  mine: ReactNode;
  /** My hand, or a message with its buttons when I hold no cards. */
  bottom: ReactNode;
  /** A layer that covers the cloth: the end of a hand or of the match. */
  layer?: ReactNode;
}) {
  return (
    <Cloth className="table-cloth">
      {props.corner}
      <div className="table-cloth__top">{props.top}</div>
      <div className="table-cloth__mid">
        <ClothArt game={props.game} />
        {props.west ?? <span />}
        {props.middle}
        {props.east ?? <span />}
        {props.slip}
      </div>
      {props.mine}
      {props.bottom}
      {props.layer}
    </Cloth>
  );
}
