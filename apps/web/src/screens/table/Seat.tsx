import type { ReactNode } from "react";
import { useI18n } from "../../i18n/I18n.tsx";
import { CardBacks } from "../../ui/PlayingCard.tsx";
import { HakemTag, SeatMark } from "../../ui/SeatMark.tsx";

/**
 * Another player at the table: the star with the initial, the name, the
 * speaker mark, and the cards as small card backs.
 * The seats do not mirror in Persian. Only the text inside turns.
 */
export function Seat(props: {
  side: "n" | "e" | "w";
  name: string;
  cards: number;
  turn: boolean;
  hakem: boolean;
  /** My partner sits across from me. */
  partner: boolean;
  /** The speaker mark, when the table has voice. */
  voice?: ReactNode;
}) {
  const { t, dir } = useI18n();
  return (
    <div className={`seat seat--${props.side}`} dir={dir}>
      <SeatMark name={props.name} turn={props.turn} hakem={props.hakem} />
      <span className="seat__who">
        <span className="seat__name">
          <b>{props.name}</b>
          {props.voice}
        </span>
        {(props.partner || props.hakem) && (
          <span className="seat__sub">
            {props.partner && <i>{t("partner")}</i>}
            {props.hakem && <HakemTag />}
          </span>
        )}
      </span>
      <CardBacks count={props.cards} />
    </div>
  );
}
