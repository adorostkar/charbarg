import type { CSSProperties, ReactNode } from "react";
import { useI18n } from "../../i18n/I18n.tsx";
import { cx } from "../../ui/cx.ts";
import { CardBacks } from "../../ui/PlayingCard.tsx";
import { EmptySeatMark, HakemTag, SeatMark } from "../../ui/SeatMark.tsx";
import type { SeatFace } from "./seats.ts";

/**
 * Another seat at the table. With a person in it: the star with the
 * initial, the name, the speaker mark, and the cards as small card backs.
 * A bot has a turquoise star with a diamond. An empty seat is a dashed
 * star, and a button to invite someone for a person who may invite.
 * The seats do not mirror in Persian. Only the text inside turns.
 */
export function Seat(props: {
  side: "n" | "e" | "w";
  face: SeatFace;
  cards: number;
  turn: boolean;
  /** The gold star and the gold tag: the Hakem, or the like in another game. */
  hakem: boolean;
  /** The words of the gold tag. Without it the tag says "Hakem". */
  tag?: string;
  /** One more small line under the name, such as a bid. */
  note?: string;
  /** My partner sits across from me. */
  partner: boolean;
  /** The speaker mark, when the table has voice. */
  voice?: ReactNode;
  /** Invite someone to this seat, if it is empty and I may invite. */
  onInvite?: () => void;
  /** Sit down here, if the seat is empty and I watch. It comes before `onInvite`. */
  onSit?: () => void;
}) {
  const { t, dir } = useI18n();
  const { face } = props;
  if (face.kind === "empty") {
    return (
      <div className={`seat seat--${props.side} seat--empty`} dir={dir}>
        <EmptySeatMark
          label={`${t("emptySeat")}. ${t(props.onSit ? "wt_sitHere" : "w_invite")}`}
          onInvite={props.onSit ?? props.onInvite}
        />
        <span className="seat__who">
          <span className="seat__name">
            <b>{face.name}</b>
          </span>
          {props.note && (
            <span className="seat__sub">
              <i>{props.note}</i>
            </span>
          )}
        </span>
      </div>
    );
  }
  // One small line under the name: whom a bot plays for, a lost
  // connection, or that this is my partner.
  const sub =
    face.kind === "bot" && face.standsInFor !== null
      ? t("botFor", face.standsInFor)
      : face.left
        ? // The stamp on the star says it. The words do not say it twice.
          false
        : face.away
          ? t("r_tag")
          : props.partner && t("partner");
  return (
    <div
      className={cx(
        "seat",
        `seat--${props.side}`,
        (face.away || face.left) && "is-away",
      )}
      dir={dir}
    >
      <SeatMark
        name={face.name}
        turn={props.turn}
        hakem={props.hakem}
        bot={face.kind === "bot"}
        left={face.left}
      />
      <span className="seat__who">
        <span className="seat__name">
          <b>{face.name}</b>
          {props.voice}
        </span>
        {(sub || props.note || props.hakem) && (
          <span className="seat__sub">
            {sub && <i>{sub}</i>}
            {props.note && <i>{props.note}</i>}
            {props.hakem && <HakemTag text={props.tag} />}
          </span>
        )}
      </span>
      <CardBacks count={props.cards} />
    </div>
  );
}

/**
 * The row of the seat at the bottom of the cloth: my star and name, and
 * on the other side what happens now, in two short lines.
 */
export function MySeat(props: {
  face: SeatFace;
  /** Small words under the name, such as "You" and "Host". */
  tags: readonly string[];
  /** The gold star and the gold tag: the Hakem, or the like in another game. */
  hakem: boolean;
  /** The words of the gold tag. Without it the tag says "Hakem". */
  tag?: string;
  /** It is my turn: the star gets its outline and the line is bold. */
  turn: boolean;
  /** The seconds of the countdown, or `null` when it does not show. */
  countdown: number | null;
  /** What happens now. */
  now: ReactNode;
  /** What I must do, or more about what happens. */
  hint: ReactNode;
  /** Sit down here, if the seat is empty and I watch. */
  onSit?: () => void;
}) {
  const { t, num, dir } = useI18n();
  const { face, countdown } = props;
  return (
    <div
      className={cx(
        "my-seat",
        props.turn && "is-turn",
        countdown !== null && "is-count",
      )}
      dir={dir}
    >
      {face.kind === "empty" ? (
        <EmptySeatMark
          label={`${t("emptySeat")}. ${t("wt_sitHere")}`}
          onInvite={props.onSit}
        />
      ) : (
        <SeatMark
          name={face.name}
          turn={props.turn}
          hakem={props.hakem}
          bot={face.kind === "bot"}
        />
      )}
      <span className="seat__who">
        <span className="seat__name">
          <b>{face.name}</b>
        </span>
        {(props.tags.length > 0 || props.hakem) && (
          <span className="seat__sub">
            {props.tags.length > 0 && <i>{props.tags.join(" · ")}</i>}
            {props.hakem && <HakemTag text={props.tag} />}
          </span>
        )}
      </span>
      <span className="my-seat__now" role="status">
        <b>{props.now}</b>
        <i>{props.hint}</i>
      </span>
      <span className="my-seat__seconds">
        {countdown !== null ? num(countdown) : ""}
      </span>
      <span className="my-seat__timer">
        <i style={{ "--t": countdown ?? 0 } as CSSProperties} />
      </span>
    </div>
  );
}
