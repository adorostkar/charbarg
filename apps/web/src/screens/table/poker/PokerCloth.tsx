import type { Card, PokerAction, PokerSeatView } from "@charbarg/engine";
import type { Me, TableInfo } from "@charbarg/protocol";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Button, buttonClass } from "../../../ui/Button.tsx";
import { Cloth, ClothArt } from "../../../ui/Cloth.tsx";
import { cx } from "../../../ui/cx.ts";
import { PlayingCard } from "../../../ui/PlayingCard.tsx";
import { SeatMark } from "../../../ui/SeatMark.tsx";
import { freeSeats } from "../../lobby/lobby.ts";
import { COUNTDOWN_SECONDS } from "../common.ts";
import { personFace, type SeatFace } from "../seats.ts";
import {
  BetControls,
  Controls,
  DrawControls,
  NowLine,
} from "./PokerControls.tsx";
import {
  PokerSeat,
  SeatFront,
  SeatTags,
  ShownCards,
  useHandName,
  type SeatTag,
} from "./PokerSeat.tsx";
import {
  betChoice,
  boardSize,
  drawChoice,
  gameSeatOf,
  isRightPlace,
  myLine,
  potLines,
  seatsAround,
  termsOf,
  viewerSeat,
  wasShowdown,
  wonBy,
  type Place,
  type PokerFrame,
  type HandPlayers,
} from "./pokerTable.ts";

/**
 * My five cards in Five-Card Draw, as a row at the bottom of the cloth.
 * In the draw each card is a button: a tap marks it to be changed.
 */
function DrawHand(props: {
  cards: readonly Card[];
  /** The cards marked to change. `null`: the cards cannot be tapped. */
  marked: readonly Card[] | null;
  onToggle: (card: Card) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="hand" role="group" aria-label={t("pk_myCardsA")}>
      {props.cards.map((card) => {
        const marked = props.marked?.includes(card) ?? false;
        return (
          <span className="hand__slot" key={card}>
            {props.marked ? (
              <button
                type="button"
                className="pk-pick"
                aria-pressed={marked}
                onClick={() => props.onToggle(card)}
              >
                <PlayingCard
                  card={card}
                  className={cx(marked && "is-picked")}
                />
              </button>
            ) : (
              <PlayingCard card={card} />
            )}
          </span>
        );
      })}
    </div>
  );
}

/**
 * The cloth of the poker table: the other seats in rows around the
 * board, the board with the pot, my own row with my cards, and under it
 * what I must decide. It draws one picture of a hand (`frame`), or the
 * table between two hands when there is none.
 *
 * It knows nothing about the server. All that I do goes out through the
 * callbacks.
 */
export function PokerCloth(props: {
  me: Me;
  table: TableInfo;
  /** The picture of the hand, or `null` when no hand is known. */
  frame: PokerFrame | null;
  /** A name for the hand of `frame`. A new hand starts with no card marked. */
  handKey: string | null;
  /** `seatMap[gameSeat]` is the table seat. `null`: they are the same. */
  seatMap: readonly number[] | null;
  /**
   * Who plays the hand of `frame`, by game seat. The cards of a seat
   * belong to this player, also after they left the table. `null`: not
   * known, the people at the table play.
   */
  players: HandPlayers | null;
  /** Who is in a table seat. */
  faceOf: (tableSeat: number) => SeatFace;
  /** The speaker mark of the player at a table seat, if the table has voice. */
  voiceOf?: (tableSeat: number) => ReactNode;
  /** Seconds left of my turn, or `null` when the table has no timer. */
  secondsLeft: number | null;
  /** Seconds until the next hand, or `null` when that is not known. */
  nextHandIn: number | null;
  onAction: (action: PokerAction) => void;
  /** Sit down, at a seat or at the first free one. */
  onSit: (tableSeat?: number) => void;
  onBuyIn: () => void;
  /** Seat a bot. `null`: I am not the host, or the table has no bots. */
  onSeatBot: ((tableSeat: number) => void) | null;
  onRemoveBot: ((tableSeat: number) => void) | null;
  onStart: () => void;
  onInvite: () => void;
  /** Ask "Leave the table?". */
  onLeave: () => void;
  /** News about the people at the table: a slip on the cloth. */
  slip?: ReactNode;
  /** A layer over the cloth. */
  layer?: ReactNode;
}) {
  const { t, num, money, dir } = useI18n();
  const handName = useHandName();
  const { table, frame } = props;
  const view = frame?.view ?? null;
  const terms = termsOf(table);
  const variant = view?.variant ?? terms.variant;
  const draw = variant === "five-card-draw";
  const mySeat = table.you.seat;
  const watching = mySeat === null;
  const around = seatsAround(mySeat ?? 0, table.seats.length);

  // The hand on the cloth is in play, or it is over and its end shows.
  const inPlay = view !== null && view.result === null;
  const over = view !== null && view.result !== null;
  // The table has the new chips of the hand that is over.
  const settled =
    over &&
    (table.sheet?.hands.some((hand) => hand.gameId === props.handKey) ?? false);

  /** What the cloth knows about one table seat. */
  const seatNow = (tableSeat: number) => {
    const gameSeat = view ? gameSeatOf(props.seatMap, tableSeat) : null;
    const seat: PokerSeatView | null =
      gameSeat === null ? null : (view?.seats[gameSeat] ?? null);
    const there = table.seats[tableSeat];
    // The cards at this seat belong to the player who started the hand
    // there. That player may have left, and another may sit there now.
    const player = gameSeat === null ? null : props.players?.[gameSeat];
    const left =
      seat !== null &&
      player !== null &&
      player !== undefined &&
      (player.left ||
        (player.user === null
          ? there?.kind !== "bot"
          : there?.kind !== "person" || there.user.id !== player.user.id));
    const face =
      left && player
        ? player.user === null
          ? { ...personFace(t("bot")), kind: "bot" as const }
          : personFace(player.user.name)
        : props.faceOf(tableSeat);
    const tableChips = there && there.kind !== "empty" ? there.chips : null;
    const tags: SeatTag[] = [];
    if (view && seat && gameSeat !== null) {
      if (gameSeat === view.button) tags.push("D");
      if (gameSeat === view.smallBlindSeat) tags.push("SB");
      if (gameSeat === view.bigBlindSeat) tags.push("BB");
    }
    return {
      gameSeat,
      seat,
      left,
      face,
      tags,
      // After the hand the table says the chips: a player may have
      // bought in again.
      chips: seat && (left || !settled) ? seat.stack : tableChips,
      turn: view !== null && gameSeat !== null && view.turn === gameSeat,
      won: over && gameSeat !== null ? wonBy(view, gameSeat) : 0,
    };
  };

  const otherSeat = (tableSeat: number, right: boolean) => {
    const now = seatNow(tableSeat);
    const empty = now.face.kind === "empty";
    return (
      <PokerSeat
        face={now.face}
        right={right}
        variant={variant}
        seat={now.seat}
        chips={now.chips}
        inPlay={inPlay}
        tags={now.tags}
        turn={now.turn}
        won={now.won}
        left={now.left}
        voice={now.left ? undefined : props.voiceOf?.(tableSeat)}
        onSit={
          empty && watching && table.you.canSit
            ? () => props.onSit(tableSeat)
            : undefined
        }
        onSeatBot={
          empty && props.onSeatBot
            ? () => props.onSeatBot?.(tableSeat)
            : undefined
        }
        onRemoveBot={
          now.face.kind === "bot" && !now.left && props.onRemoveBot
            ? () => props.onRemoveBot?.(tableSeat)
            : undefined
        }
      />
    );
  };
  const at = (place: Place) => {
    const tableSeat = around[place];
    return tableSeat === undefined
      ? null
      : otherSeat(tableSeat, isRightPlace(place));
  };
  const row = (left: Place, right: Place, top = false) => {
    if (around[left] === undefined && around[right] === undefined) return null;
    return (
      <div className={cx("pk-row", top && "pk-row--top")}>
        {at(left)}
        {!top && <span />}
        {at(right)}
      </div>
    );
  };

  // ---- the middle: the board, and the pot or how the hand ended
  const lines = over ? potLines(view) : [];
  const nameOfGameSeat = (gameSeat: number) => {
    const tableSeat = props.seatMap?.[gameSeat] ?? gameSeat;
    return seatNow(tableSeat).face.name;
  };
  const board = view ? view.board : [];
  const gaps = Math.max(0, boardSize(variant) - board.length);
  const middle = (
    <div className="pk-mid">
      {view && boardSize(variant) > 0 && (
        <div className="pk-board" role="group" aria-label={t("pk_boardA")}>
          {board.map((card) => (
            <PlayingCard key={card} card={card} />
          ))}
          {Array.from({ length: gaps }, (_, index) => (
            <span
              key={index}
              className="playing-card pk-board__gap"
              aria-hidden="true"
            />
          ))}
        </div>
      )}
      {view && over && wasShowdown(view) ? (
        <div className="pk-showdown" dir={dir} role="status">
          <span className="label">{t("pk_show")}</span>
          <ul>
            {lines.map((line) => (
              <li key={line.pot}>
                <span>
                  {`${t(
                    lines.length === 1
                      ? "pk_pot"
                      : line.pot === 0
                        ? "pk_main"
                        : "pk_side",
                  )} ${num(line.amount)}`}
                </span>
                <b>
                  {line.winners.map(nameOfGameSeat).join(t("sep"))}
                  {line.hand && ` · ${handName(line.hand)}`}
                </b>
              </li>
            ))}
          </ul>
        </div>
      ) : view && over ? (
        <div className="pk-pot" dir={dir} role="status">
          {lines.map((line) => (
            <span key={line.pot}>
              <b>
                {t(
                  "pk_wins",
                  line.winners.map(nameOfGameSeat).join(t("sep")),
                  line.amount,
                )}
              </b>
            </span>
          ))}
        </div>
      ) : view ? (
        <div className="pk-pot" dir={dir}>
          <span>
            {t("pk_pot")} <b>{num(view.totalPot)}</b>
          </span>
          {view.pots.length > 1 &&
            view.pots.map((pot, index) => (
              <span key={index}>
                {t(index === 0 ? "pk_main" : "pk_side")} {num(pot.amount)}
              </span>
            ))}
        </div>
      ) : (
        <div className="table-stage pk-stage" dir={dir}>
          <b>{t(table.status === "waiting" ? "w_now" : "pk_soon")}</b>
          <span>
            {table.stake > 0
              ? t(
                  "pk_sheetSub",
                  t(`v_${terms.variant}`),
                  terms.smallBlind,
                  terms.bigBlind,
                  money(table.stake),
                )
              : t(
                  "pk_sheetSub0",
                  t(`v_${terms.variant}`),
                  terms.smallBlind,
                  terms.bigBlind,
                )}
          </span>
          <span>{`${t(table.botsAllowed ? "botsOk" : "botsNo")} · ${
            table.turnSeconds === null
              ? t("nt_timerOff")
              : t("nt_timerOn", table.turnSeconds)
          }`}</span>
        </div>
      )}
      {props.slip}
    </div>
  );

  // ---- my own part: my row, what happens now, my buttons
  const sitLabel = table.stake > 0 ? t("pk_sit", money(table.stake)) : t("sit");
  const leave = <Button onClick={props.onLeave}>{t("pk_leave")}</Button>;
  const players = table.seats.filter(
    (seat) => seat.kind !== "empty" && (seat.chips ?? 0) > 0,
  ).length;
  const free = freeSeats(table);

  // The cards I marked to change, kept for the draw of one hand.
  const [marks, setMarks] = useState<{ hand: string | null; cards: Card[] }>({
    hand: null,
    cards: [],
  });
  const marked = marks.hand === props.handKey ? marks.cards : [];

  let mine: ReactNode;
  if (watching) {
    const text =
      table.stake > 0
        ? t("pk_watchText", money(table.stake))
        : t("pk_watchText0");
    mine = (
      <>
        <div className="pk-row pk-row--top">{otherSeat(0, false)}</div>
        <NowLine main={t("pk_watch")} />
        <Controls>
          <p>{free > 0 ? text : t("pk_noSeat")}</p>
          <div className="pk-ctl__row">
            {/* A guest has only this table, so there is no way to the lobby. */}
            {props.me.role !== "guest" && (
              <Link className={buttonClass("light")} to="/">
                {t("lobby")}
              </Link>
            )}
            {table.you.canSit && (
              <Button kind="main" onClick={() => props.onSit()}>
                {sitLabel}
              </Button>
            )}
          </div>
        </Controls>
      </>
    );
  } else {
    const now = seatNow(mySeat);
    // My own cards are in the view only when the hand dealt me in.
    const dealtIn =
      view !== null &&
      now.gameSeat !== null &&
      viewerSeat(view) === now.gameSeat;
    const seat = dealtIn ? now.seat : null;
    const cards = dealtIn && view ? view.cards : [];
    const chips = seat && !settled ? seat.stack : now.chips;
    const choice = frame?.live && view && dealtIn ? betChoice(view) : null;
    const drawMax = frame?.live && view && dealtIn ? drawChoice(view) : null;
    const counting =
      (choice !== null || drawMax !== null) &&
      props.secondsLeft !== null &&
      props.secondsLeft <= COUNTDOWN_SECONDS;
    const seconds = counting ? props.secondsLeft : null;
    const shown = seat?.cards ?? null;
    const myHand =
      seat && !seat.folded ? (seat.hand ?? view?.hand ?? null) : null;

    let controls: ReactNode;
    if (choice && view) {
      const call = choice.call ?? 0;
      const info = [
        call > 0 ? t("pk_toCall", call) : t("pk_noBet"),
        choice.raise?.potLimit && t("pk_potLimit", choice.raise.max),
      ]
        .filter(Boolean)
        .join(" · ");
      controls = (
        <>
          <NowLine main={t("yourTurn")} hint={info} seconds={seconds} />
          <BetControls
            // A new turn starts at the least amount.
            key={`${props.handKey} ${view.phase} ${view.currentBet} ${call}`}
            view={view}
            choice={choice}
            onAction={props.onAction}
          />
        </>
      );
    } else if (drawMax !== null) {
      controls = (
        <>
          <NowLine
            main={t("pk_drawNow")}
            hint={t("pk_drawText")}
            seconds={seconds}
          />
          <DrawControls
            count={marked.length}
            onKeep={() => props.onAction({ type: "draw", discard: [] })}
            onChange={() => props.onAction({ type: "draw", discard: marked })}
          />
        </>
      );
    } else if (chips === 0 && !(inPlay && seat)) {
      // Out of chips: I keep the seat and may buy in again.
      const line = myLine(table, props.me.id);
      const times = line?.buyIns ?? 1;
      controls = (
        <>
          <NowLine
            main={t("pk_broke")}
            hint={
              table.stake > 0
                ? t("pk_brokeText", money(times * table.stake))
                : times === 1
                  ? t("pk_brokeText01")
                  : t("pk_brokeText0", times)
            }
          />
          <Controls>
            <div className="pk-ctl__row">
              {leave}
              <Button kind="main" onClick={props.onBuyIn}>
                {table.stake > 0
                  ? t("pk_rebuy", money(table.stake))
                  : t("pk_rebuy0")}
              </Button>
            </div>
          </Controls>
        </>
      );
    } else if (inPlay && seat) {
      // The hand goes on and it is not my turn.
      const { said } = frame ?? { said: null };
      const did =
        said?.type === "drew"
          ? said.count === 0
            ? t("pk_youKept")
            : said.count === 1
              ? t("pk_youDrew1")
              : t("pk_youDrew", said.count)
          : said?.action === "fold"
            ? t("pk_youFold")
            : said?.action === "check"
              ? t("pk_youCheck")
              : said?.action === "call"
                ? t("pk_youCall", said.added)
                : said?.action === "bet"
                  ? t("pk_youBet", said.bet)
                  : said?.action === "raise"
                    ? t("pk_youRaise", said.bet)
                    : seat.folded
                      ? t("pk_youFold")
                      : seat.allIn
                        ? t("pk_youAllIn")
                        : "";
      const turnSeat = view.turn;
      controls = (
        <NowLine
          main={did}
          hint={turnSeat === null ? "" : t("turnOf", nameOfGameSeat(turnSeat))}
        />
      );
    } else if (inPlay) {
      // I sat down during this hand.
      controls = <NowLine main={t("pk_nextHand")} hint={t("pk_postBlind")} />;
    } else if (table.status === "waiting") {
      const starts = table.you.isHost || table.you.canStart;
      const played = (table.sheet?.hands.length ?? 0) > 0;
      controls = (
        <>
          <NowLine
            main={
              players < 2
                ? t("pk_few")
                : table.you.canStart
                  ? t("w_ready")
                  : t("w_waitHost")
            }
            hint={players < 2 ? t("pk_fewText") : ""}
          />
          <Controls>
            <div className="pk-ctl__row">
              {leave}
              {free > 0 && table.you.canInvite && (
                <Button onClick={props.onInvite}>{t("w_invite")}</Button>
              )}
              {starts && (
                <Button
                  kind="main"
                  busy={!table.you.canStart}
                  onClick={props.onStart}
                >
                  {t(played ? "pk_nextStart" : "pk_firstHand")}
                </Button>
              )}
            </div>
          </Controls>
        </>
      );
    } else {
      const left = props.nextHandIn;
      controls = (
        <>
          <NowLine
            main={
              left === null || left <= 0
                ? t("pk_soon")
                : left === 1
                  ? t("pk_next1")
                  : t("pk_next", left)
            }
          />
          <Controls>
            <div className="pk-ctl__row">{leave}</div>
          </Controls>
        </>
      );
    }

    mine = (
      <>
        <div className={cx("pk-me", now.turn && "is-turn")} dir={dir}>
          <SeatMark name={now.face.name} turn={now.turn} />
          <span className="pk-seat__who">
            <span className="pk-seat__name">
              <b>{now.face.name}</b>
              <SeatTags tags={dealtIn ? now.tags : []} />
            </span>
            <span className="pk-seat__chips">
              {now.won > 0 && dealtIn && (
                <b className="pk-won">{`+${num(now.won)}`}</b>
              )}
              {chips !== null && <span>{num(chips)}</span>}
              {seat && inPlay && <SeatFront seat={seat} />}
            </span>
            {myHand && (
              <span className="pk-hand-name">
                {handName(myHand)}
                {over && !shown && ` · ${t("pk_muck")}`}
              </span>
            )}
          </span>
          {!draw && cards.length > 0 && (
            <ShownCards
              cards={cards}
              label={t("pk_myCardsA")}
              className="pk-my-cards"
            />
          )}
        </div>
        {controls}
        {variant === "omaha" && inPlay && cards.length > 0 && (
          <p className="pk-note" dir={dir}>
            {t("pk_two")}
          </p>
        )}
        {draw && cards.length > 0 && (
          <DrawHand
            cards={cards}
            marked={drawMax === null ? null : marked}
            onToggle={(card) =>
              setMarks({
                hand: props.handKey,
                cards: marked.includes(card)
                  ? marked.filter((one) => one !== card)
                  : marked.length < (drawMax ?? 0)
                    ? [...marked, card]
                    : marked,
              })
            }
          />
        )}
      </>
    );
  }

  return (
    <Cloth className="poker-cloth">
      <ClothArt game="poker" />
      {row("t1", "t2", true)}
      {row("l1", "r1")}
      {middle}
      {row("l2", "r2")}
      {row("bl", "br")}
      {mine}
      {props.layer}
    </Cloth>
  );
}
