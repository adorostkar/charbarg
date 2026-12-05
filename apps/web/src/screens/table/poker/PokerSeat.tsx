import type {
  Card,
  PokerHand,
  PokerSeatView,
  PokerVariant,
} from "@charbarg/engine";
import type { ReactNode } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import { LinkButton } from "../../../ui/Button.tsx";
import { cx } from "../../../ui/cx.ts";
import { Icon, STAR_OUTLINE } from "../../../ui/Icon.tsx";
import { CardBacks, PlayingCard } from "../../../ui/PlayingCard.tsx";
import { useLeftStamp } from "../../../ui/LeftStamp.tsx";
import { SeatMark } from "../../../ui/SeatMark.tsx";
import type { SeatFace } from "../seats.ts";
import { holeCards } from "./pokerTable.ts";

/** The marks of a seat in a hand: the dealer button and the two blinds. */
export type SeatTag = "D" | "SB" | "BB";

const TAG_NAMES = { D: "pk_dealer", SB: "pk_sb", BB: "pk_bb" } as const;

/**
 * The small marks beside the chips of a seat. They stay in Latin letters
 * in Persian too, as on a real table.
 */
export function SeatTags(props: { tags: readonly SeatTag[] }) {
  const { t } = useI18n();
  return props.tags.map((tag) => (
    <span
      key={tag}
      className={cx("pk-tag", tag === "D" && "pk-tag--d")}
      role="img"
      aria-label={t(TAG_NAMES[tag])}
    >
      {tag}
    </span>
  ));
}

/** The name of a poker hand, such as "Two pair". */
export function useHandName(): (hand: PokerHand) => string {
  const { t } = useI18n();
  return (hand) => t(`ph_${hand.category}`);
}

/** Cards that lie face up in front of a seat. They never mirror. */
export function ShownCards(props: {
  cards: readonly Card[];
  /** What a screen reader says for the group. */
  label: string;
  className: string;
}) {
  return (
    <span
      className={cx(props.className, props.cards.length > 2 && "is-many")}
      role="group"
      aria-label={props.label}
    >
      {props.cards.map((card) => (
        <PlayingCard key={card} card={card} />
      ))}
    </span>
  );
}

/**
 * What a seat has in front of it: the chips it put in during this round,
 * that it is all-in, or how many cards it changed in the draw.
 */
export function SeatFront(props: { seat: PokerSeatView }) {
  const { t, num, dir } = useI18n();
  const { seat } = props;
  if (seat.folded) return null;
  // The seats do not turn in Persian, but the words of a tag do.
  if (seat.allIn) {
    return (
      <span className="pk-bet pk-bet--all" dir={dir}>
        {seat.bet > 0 ? `${t("pk_allin")} ${num(seat.bet)}` : t("pk_allin")}
      </span>
    );
  }
  if (seat.bet > 0) return <span className="pk-bet">{num(seat.bet)}</span>;
  if (seat.drew !== null) {
    return (
      <span className="pk-bet pk-bet--quiet" dir={dir}>
        {seat.drew === 0 ? t("pk_drew0") : t("pk_drew", seat.drew)}
      </span>
    );
  }
  return null;
}

/**
 * A seat that nobody has. For a person who may act on it, the whole seat
 * is a button with a plus: sit down here, or seat a bot here.
 */
function EmptySeat(props: {
  right: boolean;
  /** What a tap does, with its words. Without it the seat only says "Empty". */
  action?: { label: string; say: string; run: () => void };
}) {
  const { t } = useI18n();
  const { action } = props;
  const inside = (
    <>
      <span className="empty-seat">
        <svg
          className="empty-seat__star"
          viewBox="-13 -13 26 26"
          aria-hidden="true"
        >
          <path d={STAR_OUTLINE} vectorEffect="non-scaling-stroke" />
        </svg>
        {action && <Icon name="plus" />}
      </span>
      <span className="pk-seat__who">
        <span className="pk-seat__name">
          <b>{action ? action.label : t("pk_empty")}</b>
        </span>
      </span>
    </>
  );
  const className = cx(
    "pk-seat pk-seat--empty",
    props.right && "pk-seat--right",
  );
  return action ? (
    <button
      type="button"
      className={className}
      aria-label={action.say}
      onClick={action.run}
    >
      {inside}
    </button>
  ) : (
    <div className={className}>{inside}</div>
  );
}

/**
 * Another seat at the poker table: the star, the name, the chips with
 * the dealer and blind marks, and in front of it the bet of this round or
 * the cards that were turned face up.
 *
 * The seats do not mirror in Persian. Only the words turn.
 */
export function PokerSeat(props: {
  face: SeatFace;
  /** The seat is drawn at the right side: star outside, text inside. */
  right: boolean;
  variant: PokerVariant;
  /** The seat in the hand on the cloth, or `null` when it has no cards. */
  seat: PokerSeatView | null;
  /** The chips of the seat now: in the hand, or as the table has them. */
  chips: number | null;
  /** A hand is in play: a player with no cards sits out. */
  inPlay: boolean;
  tags: readonly SeatTag[];
  turn: boolean;
  /** The chips the seat won in the hand that just ended. */
  won: number;
  /** The person of this seat left during the hand. Their cards play on. */
  left: boolean;
  voice?: ReactNode;
  /** Sit down at this seat, if it is empty and I may. */
  onSit?: () => void;
  /** Seat a bot here, if it is empty and I am the host. */
  onSeatBot?: () => void;
  /** Take the bot off this seat, if I am the host. */
  onRemoveBot?: () => void;
}) {
  const { t, num } = useI18n();
  const stamp = useLeftStamp();
  const handName = useHandName();
  const { face, seat } = props;
  if (face.kind === "empty") {
    const action = props.onSit
      ? { label: t("pk_sitHere"), say: t("pk_sitHere"), run: props.onSit }
      : props.onSeatBot
        ? {
            label: t("pk_seatBot"),
            say: t("pk_seatBotA"),
            run: props.onSeatBot,
          }
        : undefined;
    return <EmptySeat right={props.right} action={action} />;
  }
  const folded = seat?.folded ?? false;
  // A player with no chips, or one who sat down during the hand.
  const out = seat === null && (props.inPlay || props.chips === 0);
  const { chips } = props;
  return (
    <div
      className={cx(
        "pk-seat",
        props.right && "pk-seat--right",
        props.turn && "is-turn",
        (folded || out) && "is-dim",
        face.away && "is-away",
      )}
      role="group"
      aria-label={face.name}
    >
      <SeatMark
        name={face.name}
        turn={props.turn}
        bot={face.kind === "bot"}
        left={props.left}
      />
      <span className="pk-seat__who">
        <span className="pk-seat__name">
          <b>{face.name}</b>
          {props.left && !stamp && <small>{`(${t("pk_leftTag")})`}</small>}
          {!folded && !out && props.voice}
        </span>
        <span className="pk-seat__chips">
          {out ? (
            t("pk_out")
          ) : folded ? (
            t("pk_folded")
          ) : (
            <>
              {props.won > 0 && (
                <b className="pk-won">{`+${num(props.won)}`}</b>
              )}
              {chips !== null && <span>{num(chips)}</span>}
            </>
          )}
          <SeatTags tags={props.tags} />
          {seat && !folded && !seat.cards && (
            <CardBacks count={holeCards(props.variant)} />
          )}
        </span>
        {seat?.hand && !folded && (
          <span className="pk-hand-name">{handName(seat.hand)}</span>
        )}
        {face.away && !props.left && (
          <span className="pk-seat__note">{t("r_tag")}</span>
        )}
        {props.onRemoveBot && (
          <LinkButton
            className="pk-seat__remove"
            aria-label={t("pk_removeBotA")}
            onClick={props.onRemoveBot}
          >
            {t("pk_removeBot")}
          </LinkButton>
        )}
      </span>
      {seat?.cards && !folded ? (
        <ShownCards
          cards={seat.cards}
          label={t("pk_cardsOfA", face.name)}
          className="pk-seat__cards"
        />
      ) : (
        seat && <SeatFront seat={seat} />
      )}
    </div>
  );
}
