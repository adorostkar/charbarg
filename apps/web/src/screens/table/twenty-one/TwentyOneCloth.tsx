import {
  TWENTY_ONE_STARTING_CHIPS,
  type Card,
  type TwentyOneAction,
  type TwentyOneHandView,
} from "@charbarg/engine";
import { useCountdownFrom } from "../tableTimes.tsx";
import type { TableInfo } from "@charbarg/protocol";
import { useCallback, useLayoutEffect, useRef, type ReactNode } from "react";
import { Filled } from "../../../i18n/Filled.tsx";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Button } from "../../../ui/Button.tsx";
import { Cloth, ClothArt } from "../../../ui/Cloth.tsx";
import { cx } from "../../../ui/cx.ts";
import { CardBack, PlayingCard } from "../../../ui/PlayingCard.tsx";
import { useLeftStamp } from "../../../ui/LeftStamp.tsx";
import { EmptySeatMark, SeatMark } from "../../../ui/SeatMark.tsx";
import { freeSeats } from "../../lobby/lobby.ts";
import { personFace, type SeatFace } from "../seats.ts";
import {
  BetControls,
  InsuranceControls,
  PlayControls,
} from "./TwentyOneControls.tsx";
import { Net } from "./TwentyOneScore.tsx";
import {
  handEnd,
  myMove,
  nowLine,
  otherSeats,
  ownRow,
  seatRow,
  shownTotal,
  type NewCards,
  type RoundStep,
  type SeatRow,
} from "./twentyOneTable.ts";

/**
 * A fan of cards: each card covers most of the one before it. The last
 * `fresh` cards just came and slide in. `hidden` adds one card that lies
 * face down: the hole card of the dealer.
 */
function Fan(props: {
  cards: readonly Card[];
  hidden?: boolean;
  mini?: boolean;
  fresh?: number;
}) {
  const { t } = useI18n();
  const { cards } = props;
  const from = cards.length - (props.fresh ?? 0);
  return (
    <span className={cx("t21-fan", props.mini && "t21-fan--mini")}>
      {cards.map((card, index) => (
        <PlayingCard
          // The same card can be in a shoe of six decks more than once.
          key={index}
          card={card}
          className={cx(index >= from && "is-new")}
        />
      ))}
      {props.hidden && (
        <span role="img" aria-label={t("t21_hidden")}>
          <CardBack />
        </span>
      )}
    </span>
  );
}

/** The total of a hand: "17", or "7 or 17" while an ace can be 1 or 11. */
function Total(props: { hand: { total: number; soft: boolean } }) {
  const { t, num } = useI18n();
  const [low, high] = shownTotal(props.hand);
  return (
    <span className="t21-total">
      {high === undefined ? num(low) : t("t21_soft", low, high)}
    </span>
  );
}

/** How a hand ended, with what it won or lost: "Win +100", "Bust −40". */
function Outcome(props: { hand: TwentyOneHandView }) {
  const { t } = useI18n();
  const end = handEnd(props.hand);
  if (!end) return null;
  return (
    <span
      className={cx(
        "t21-out",
        end.good && "t21-out--good",
        !end.good && end.outcome !== "push" && "t21-out--bad",
      )}
    >
      {t(`t21_${end.outcome}`)} <Net chips={end.net} />
    </span>
  );
}

/**
 * Keeps the seats of the other players inside their place, so they
 * never lie over the dealer or over my row. They can be too tall in a
 * short window: a phone browser with its bars showing, a full table,
 * and a question with a long text.
 *
 * It gives the two elements to watch: the place (a child of the cloth)
 * and the seats in it. When the seats do not fit at the sizes of the
 * design, the cloth gets `--tight: 1`: smaller cards and gaps for the
 * dealer and for me. When they still do not fit, the seats get `--fit`,
 * a number from 0.5 to 1 to scale them by.
 */
function useFitInside() {
  const place = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const fit = useCallback(() => {
    const outer = place.current;
    const inner = content.current;
    const cloth = outer?.parentElement;
    if (!outer || !inner || !cloth) return;
    // Measure with the sizes of the design first. The heights are
    // those of the layout: scaling the seats does not change them.
    cloth.style.setProperty("--tight", "0");
    if (inner.offsetHeight > outer.clientHeight) {
      cloth.style.setProperty("--tight", "1");
    }
    const asked = inner.offsetHeight;
    const scale = asked > 0 ? outer.clientHeight / asked : 1;
    inner.style.setProperty("--fit", String(Math.min(1, Math.max(0.5, scale))));
  }, []);
  // A new picture of the round (a card, a hand, a question) is fitted
  // before it is painted.
  useLayoutEffect(fit);
  // The window changes its size: fit again, in the next frame. Not
  // inside the callback: `fit` changes the sizes that are watched, and a
  // browser reports that as a loop ("ResizeObserver loop completed with
  // undelivered notifications").
  useLayoutEffect(() => {
    const outer = place.current;
    const inner = content.current;
    if (!outer || !inner || typeof ResizeObserver === "undefined") return;
    let frame = 0;
    const watch = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    });
    watch.observe(outer);
    watch.observe(inner);
    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
    };
  }, [fit]);
  return [place, content] as const;
}

/**
 * The cloth of the 21 table: the dealer on top, the other seats in a
 * grid, my own row with my hands large at the bottom, the line that says
 * what happens now, and my buttons.
 *
 * It draws one step of a round (`view`), or the table before the first
 * round (`null`). It knows nothing about the server.
 */
export function TwentyOneCloth(props: {
  table: TableInfo;
  /** The round in play, or `null` before the first round. */
  step: RoundStep | null;
  /** The cards that came with this step: they slide in. */
  fresh: NewCards | null;
  /** I can act: the connection is open. */
  live: boolean;
  /** Who is in a table seat. */
  faceOf: (tableSeat: number) => SeatFace;
  /** The speaker mark of the player at a table seat. */
  voiceOf: (tableSeat: number) => ReactNode;
  /** News about the people at the table: a slip on the cloth. */
  slip?: ReactNode;
  /** Seconds left for what I must do now, or `null` with no clock. */
  secondsLeft: number | null;
  /** Seconds to the next round, or `null` when that is not known. */
  nextIn: number | null;
  onAction: (action: TwentyOneAction) => void;
  /** Take a seat. `null`: I sit already, or I may not. */
  onSit: (() => void) | null;
  onStart: () => void;
  onInvite: () => void;
  onLeave: () => void;
  /** What a person who watches reads at the bottom of the cloth. */
  watchBrief?: ReactNode;
  /** A layer over the cloth: my seat was lost. */
  layer?: ReactNode;
}) {
  const { t, num, dir } = useI18n();
  const stamp = useLeftStamp();
  // With no turn timer the countdown starts later: see `tableTimes.tsx`.
  const countFrom = useCountdownFrom();
  const { table, step, fresh } = props;
  const view = step?.view ?? null;
  const { you } = table;
  // A player who left the round keeps their name on their cards.
  const faceOf = (row: SeatRow) =>
    row.playedBy === null
      ? props.faceOf(row.tableSeat)
      : personFace(row.playedBy);
  const freshOf = (row: SeatRow, hand: number) =>
    row.gameSeat === null ? 0 : (fresh?.hands[row.gameSeat]?.[hand] ?? 0);
  const over = view?.phase === "finished";
  const free = freeSeats(table);

  const status = (row: SeatRow): string => {
    const { state } = row;
    if (!state) return "";
    if (state.kind === "choosing") return t("t21_sChoosing");
    if (state.kind === "bet") return t("t21_bet", state.amount);
    if (state.kind === "out") return t("t21_sOut");
    if (state.kind === "deciding") return t("t21_sThinking");
    if (state.kind === "insured") return t("t21_sIns");
    if (state.kind === "noInsurance") return t("t21_sNoIns");
    return state.kind === "next" ? t("t21_sNext") : "";
  };

  // A person who watches takes a free seat with a tap on it.
  const sitHere = you.seat === null ? (props.onSit ?? undefined) : undefined;
  const others = otherSeats(table).map((tableSeat) =>
    seatRow(table, step, tableSeat),
  );
  const seat = (row: SeatRow) => {
    const face = faceOf(row);
    const hands = row.round?.hands ?? [];
    // A player with no connection says so, with or without cards.
    // So does a player who left: the game plays their hands to the end.
    const left = row.playedBy !== null;
    // With the stamp on the star, the line says how the hands stand.
    const said =
      left && !stamp ? t("leftTag") : face.away ? t("r_tag") : status(row);
    const idle =
      face.kind === "empty" ||
      row.state?.kind === "out" ||
      row.state?.kind === "next";
    return (
      <div
        className={cx(
          "t21-seat",
          idle && !left && "is-idle",
          (face.away || left) && "is-away",
        )}
        key={row.tableSeat}
        dir={dir}
      >
        <span className="t21-who">
          {face.kind === "empty" ? (
            <EmptySeatMark
              label={`${t("emptySeat")}. ${t(sitHere ? "wt_sitHere" : "w_invite")}`}
              onInvite={sitHere ?? (you.canInvite ? props.onInvite : undefined)}
            />
          ) : (
            <SeatMark name={face.name} turn={row.thinking} left={left} />
          )}
          <span className="t21-name">
            <b>
              {face.kind === "empty" ? t("t21_empty") : face.name}
              {row.playedBy === null && props.voiceOf(row.tableSeat)}
            </b>
            {row.chips !== null && <span>{num(row.chips)}</span>}
          </span>
        </span>
        <span className="t21-hands">
          {hands.length > 0 ? (
            hands.map((hand, index) => (
              <span className="t21-hand" key={index}>
                <Fan cards={hand.cards} mini fresh={freshOf(row, index)} />
                {hand.outcome ? <Outcome hand={hand} /> : <Total hand={hand} />}
              </span>
            ))
          ) : (
            <span className="t21-status">{said}</span>
          )}
        </span>
        {hands.length > 0 && said && <span className="t21-status">{said}</span>}
      </div>
    );
  };

  // My own seat. I play the round only when its view is that of my seat.
  const mine = you.seat === null ? null : ownRow(table, step, you.seat);
  const inRound =
    mine !== null &&
    mine.round !== null &&
    view !== null &&
    view.viewer === mine.gameSeat;
  const myRound = inRound ? mine.round : null;
  const move = view && inRound && props.live ? myMove(view) : null;
  const turn = view?.phase === "play" ? view.turn : null;
  const act = props.onAction;

  // The line above my buttons: what happens now, in two parts.
  const nextText =
    props.nextIn === null || props.nextIn < 1
      ? t("t21_nextSoon")
      : props.nextIn === 1
        ? t("t21_next1")
        : t("t21_next", props.nextIn);
  let now = "";
  let more = "";
  if (!view && table.status === "playing") {
    // The page came between two rounds: the next one starts by itself.
    now = nextText;
  } else if (!view) {
    now = t("w_now");
    more =
      free === 1
        ? t("w_free1")
        : free > 1
          ? t("w_free", free)
          : you.canStart
            ? t("w_ready")
            : t("w_waitHost");
  } else if (over) {
    const refill = myRound?.refill ?? 0;
    now = refill > 0 ? t("t21_refill") : nextText;
    more = refill > 0 ? t("t21_refillText", refill) : "";
  } else if (mine && !myRound) {
    now = t("t21_youNext");
    more = t("t21_youNextText");
  } else if (move?.kind === "bet") {
    now = t("t21_betNow");
    more = t("t21_betText");
  } else if (move?.kind === "insurance") {
    now = t("t21_insNow");
  } else if (move?.kind === "play") {
    now = t("yourTurn");
    more = move.hands > 1 ? t("t21_handN", move.hand + 1, move.hands) : "";
  } else {
    // What I did, and what the table waits for. A person who watches
    // reads only whose turn it is.
    const line = nowLine(view);
    if (line.kind === "betPlaced") {
      now = t("t21_youBet", line.amount);
      more = t("t21_waitBets");
    } else if (line.kind === "satOut") {
      now = t("t21_youOut");
      more = t(line.waiting ? "t21_waitBets" : "t21_waitOthers");
    } else if (line.kind === "insuranceChosen") {
      now = t(line.taken ? "t21_sIns" : "t21_sNoIns");
      more = t("t21_waitOthers");
    } else if (line.kind === "turnOf") {
      const hands = inRound ? line.mine : null;
      const row = others.find((other) => other.gameSeat === line.seat);
      const turnOf = row ? t("turnOf", faceOf(row).name) : "";
      now =
        hands === null
          ? turnOf
          : hands.kind === "out"
            ? t("t21_youOut")
            : hands.kind === "many"
              ? t("t21_done")
              : hands.kind === "bust"
                ? t("t21_bust")
                : hands.kind === "blackjack"
                  ? t("t21_blackjack")
                  : `${t("t21_stand")} · ${num(hands.total)}`;
      more = hands === null ? "" : turnOf;
    }
  }
  const counting =
    move !== null &&
    props.secondsLeft !== null &&
    props.secondsLeft <= countFrom;

  const starts = you.isHost || you.canStart;
  const myFace = mine ? faceOf(mine) : null;
  const [mid, seats] = useFitInside();

  return (
    <Cloth
      className={cx("t21-cloth", you.seat === null && "t21-cloth--watching")}
    >
      <ClothArt game="twenty-one" />
      <div className="t21-dealer" dir={dir}>
        <span className="t21-who">
          <SeatMark name="" bot />
          <b>{t("t21_dealer")}</b>
          {view && view.dealer.cards.length > 0 && (
            <Total
              hand={{
                total: view.dealer.total,
                // With a card face down the total is that of one card.
                soft: view.dealer.soft && !view.dealer.holeHidden,
              }}
            />
          )}
        </span>
        {view && view.dealer.cards.length > 0 && (
          <Fan
            cards={view.dealer.cards}
            hidden={view.dealer.holeHidden}
            fresh={fresh?.dealer}
          />
        )}
      </div>

      <div className="t21-mid" ref={mid}>
        <div className="t21-seats" ref={seats}>
          {others.map(seat)}
        </div>
        {props.slip}
      </div>

      {mine && myFace && (
        <div className={cx("t21-me", move !== null && "is-turn")} dir={dir}>
          <SeatMark name={myFace.name} turn={move !== null} />
          <span className="t21-name">
            <b>{myFace.name}</b>
            {mine.chips !== null && <span>{t("t21_chips", mine.chips)}</span>}
          </span>
          {over && myRound && myRound.hands.length > 0 && (
            <span className={cx("t21-out", myRound.net > 0 && "t21-out--good")}>
              <Filled
                text="t21_roundYou"
                parts={[<Net key="net" chips={myRound.net} />]}
              />
            </span>
          )}
        </div>
      )}
      {mine && myRound && myRound.hands.length > 0 && (
        <div
          className={`t21-cols t21-cols--${Math.min(myRound.hands.length, 4)}`}
          dir={dir}
        >
          {myRound.hands.map((hand, index) => {
            const active =
              turn !== null &&
              turn.seat === mine.gameSeat &&
              turn.hand === index;
            return (
              <div
                className={cx(
                  "t21-col",
                  active && "is-act",
                  view?.phase === "play" && !active && !hand.done && "is-wait",
                )}
                key={index}
                role="group"
                aria-label={t(
                  "t21_handA",
                  num(index + 1),
                  shownTotal(hand).map(num).join(" / "),
                )}
              >
                <Fan cards={hand.cards} fresh={freshOf(mine, index)} />
                <span className="t21-col__foot">
                  {hand.outcome ? (
                    <Outcome hand={hand} />
                  ) : (
                    <Total hand={hand} />
                  )}
                  <span>
                    {t("t21_bet", hand.bet)}
                    {hand.doubled && ` · ${t("t21_x2")}`}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
      )}

      {(now || more) && (
        <div className="t21-now" dir={dir} role="status">
          <b>{now}</b>
          <i>{more}</i>
          {counting && (
            <span className="t21-now__sec">{num(props.secondsLeft ?? 0)}</span>
          )}
        </div>
      )}

      {move?.kind === "bet" && (
        <BetControls
          range={move}
          onBet={(amount) => act({ type: "bet", amount })}
          onSitOut={() => act({ type: "sitOut" })}
        />
      )}
      {move?.kind === "insurance" && (
        <InsuranceControls
          cost={move.cost}
          onAnswer={(take) => act({ type: "insurance", take })}
        />
      )}
      {move?.kind === "play" && (
        <PlayControls actions={move.actions} onPlay={(type) => act({ type })} />
      )}
      {mine && over && (
        <div className="t21-ctl" dir={dir}>
          <div className="t21-ctl__row">
            <Button onClick={props.onLeave}>{t("tb_leave")}</Button>
          </div>
        </div>
      )}

      {/* Before the first round: what the game is, and the way to start. */}
      {!view && mine && table.status !== "playing" && (
        <div className="table-brief t21-brief" dir={dir}>
          <b>{t("t21_waitT")}</b>
          <p>
            {t("t21_waitText", TWENTY_ONE_STARTING_CHIPS)} {t("t21_need")}
          </p>
          <div className="table-brief__acts">
            {free > 0 && you.canInvite && (
              <Button onClick={props.onInvite}>{t("w_invite")}</Button>
            )}
            {starts && (
              <Button kind="main" busy={!you.canStart} onClick={props.onStart}>
                {t("w_start")}
              </Button>
            )}
          </div>
        </div>
      )}
      {props.watchBrief}
      {props.layer}
    </Cloth>
  );
}
