import type { Suit } from "@charbarg/engine";
import type { ReactNode } from "react";
import { Cloth, ClothArt } from "../../ui/Cloth.tsx";
import { TrumpMark } from "../../ui/SeatMark.tsx";

/**
 * The cloth of the Hokm table and where things lie on it: the trump mark
 * in the corner, the seat at the top, the middle between the two side
 * seats, the row of the seat at the bottom, and under it the hand.
 *
 * Every moment of the table fills these places with its own parts.
 */
export function TableCloth(props: {
  /** The trump of the hand, or `null` before it is chosen. */
  trump: Suit | null;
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
    <Cloth className="hokm-cloth">
      {props.trump && <TrumpMark suit={props.trump} />}
      <div className="hokm-cloth__top">{props.top}</div>
      <div className="hokm-cloth__mid">
        <ClothArt game="hokm" />
        {props.west}
        {props.middle}
        {props.east}
        {props.slip}
      </div>
      {props.mine}
      {props.bottom}
      {props.layer}
    </Cloth>
  );
}
