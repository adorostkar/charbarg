import {
  HOKM_POINTS_TO_WIN,
  type HokmAction,
  type Seat as GameSeat,
} from "@charbarg/engine";
import type {
  Me,
  Reaction,
  ReactionServerMessage,
  TableInfo,
} from "@charbarg/protocol";
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router";
import { useI18n } from "../../i18n/I18n.tsx";
import { useLayoutMode } from "../../layout/LayoutMode.tsx";
import { BarButton, Button, LangButton } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Icon } from "../../ui/Icon.tsx";
import {
  ReactionButtons,
  ReactionTray,
  Stamp,
  STAMP_MS,
} from "../../ui/Reactions.tsx";
import { ScoreLine, ScoreSheet } from "../../ui/Score.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import { useToast } from "../../ui/Toast.tsx";
import { MicButton, VoiceButton } from "../../ui/Voice.tsx";
import { InviteForm, type InviteDraft } from "../lobby/InviteForm.tsx";
import { Chat, type ChatLine } from "./Chat.tsx";
import { useSecondsLeft, useTableFrame } from "./FramePlayer.ts";
import { HokmCloth } from "./HokmCloth.tsx";
import { weFirst, type Side } from "./common.ts";
import {
  framesFor,
  hokmSeat,
  ourTeam,
  sheetHands,
  viewerSeat,
  type HokmGameMessage,
  type TableFrame,
} from "./hokmTable.ts";
import { BeforeGameCloth, viewerTableSeat } from "./moments/BeforeGame.tsx";
import { leaveKind, LeaveQuestion } from "./moments/Leave.tsx";
import { LeftEnd } from "./moments/LeftEnd.tsx";
import { MatchEnd, type GameEnd } from "./moments/MatchEnd.tsx";
import {
  NOTICE_MS,
  NoticeSlip,
  tableNews,
  type TableNotice,
} from "./moments/Notice.tsx";
import { seatFace } from "./seats.ts";

/**
 * Voice at the table, as the voice layer reports it. Seats are table seats.
 * `null` in place of this means the table has no voice.
 */
export interface TableVoice {
  micOn: boolean;
  /** The seats that talk right now. */
  talking: readonly number[];
  /** The seats I muted. This is for me only. */
  muted: readonly number[];
}

/** `true` for `ms` after `key` changed to a new value that is not `null`. */
function useFresh(key: string | null, ms: number): boolean {
  const [stale, setStale] = useState<string | null>(null);
  useEffect(() => {
    if (key === null) return;
    const timer = setTimeout(() => setStale(key), ms);
    return () => clearTimeout(timer);
  }, [key, ms]);
  return key !== null && key !== stale;
}

/** A reaction is shown for a short time after it was sent. */
function useFor<T extends { at: number }>(
  item: T | null,
  ms: number,
): T | null {
  const [goneAt, setGoneAt] = useState<number | null>(null);
  useEffect(() => {
    if (!item) return;
    const timer = setTimeout(() => setGoneAt(item.at), ms);
    return () => clearTimeout(timer);
  }, [item, ms]);
  return item && item.at !== goneAt ? item : null;
}

const HANDLE_DOWN = (
  <svg viewBox="0 0 24 8" aria-hidden="true">
    <path d="M2 1.5 12 6.5 22 1.5" />
  </svg>
);
const HANDLE_UP = (
  <svg viewBox="0 0 24 8" aria-hidden="true">
    <path d="M2 6.5 12 1.5 22 6.5" />
  </svg>
);

/** The pictures of a step of a Hokm game, from the step before it. */
const hokmFrames = (before: HokmGameMessage | null, message: HokmGameMessage) =>
  framesFor(before?.view ?? null, message);

/** What the table screen shows and what it sends out. */
export interface HokmTableProps {
  me: Me;
  table: TableInfo;
  chat: readonly ChatLine[];
  /** The last reaction that was sent at the table. */
  reaction: ReactionServerMessage | null;
  voice: TableVoice | null;
  onAction: (action: HokmAction) => void;
  onSendChat: (text: string) => void;
  onReact: (reaction: Reaction) => void;
  onToggleMic: () => void;
  /** Mute or unmute the player at a table seat, for me only. */
  onToggleMute: (tableSeat: number) => void;
  /** Invite someone by email. A refusal is thrown and shown in the form. */
  onSendInvite: (invite: InviteDraft) => void | Promise<void>;
  /** Start the game. The button is dimmed until the server says I may. */
  onStart: () => void;
  /**
   * Put bots in the empty seats, before the game.
   * The protocol has no call for this yet. `null` hides the button.
   */
  onFillBots: (() => void) | null;
  /** Take a seat. `null` when I sit already or may not sit. */
  onSit: (() => void) | null;
  /** How the game ended, once it is over. */
  end: GameEnd | null;
  /** Put the finished game away and go back to the table before a game. */
  onPlayAgain: () => void;
  /** Open the page of who owes whom. */
  onSeeAccounts: () => void;
  /** Give up my seat, after I said yes to "Leave the table?". */
  onLeave: () => void;
}

/**
 * The Hokm table. It fills the window and does not scroll.
 *
 * It is driven by the messages of the table socket: `table` for the
 * people and the terms, `game` for the view of my seat with its legal
 * actions. With no game (`null`), it shows the table before the game.
 * What I do goes out through the callbacks. The screen sends nothing by
 * itself.
 */
export function HokmTableScreen(
  props: HokmTableProps & {
    game: HokmGameMessage | null;
    /** The connection to the server is open. */
    connected: boolean;
  },
) {
  const { game, connected, ...rest } = props;
  const { frame, clockOffset } = useTableFrame(game, hokmFrames);
  // News about another player shows for a while. That my own connection
  // is lost shows as long as it is lost.
  const news = tableNews(
    rest.table,
    frame !== null && frame.view.result === null && rest.end === null,
  );
  const fresh = useFresh(news?.key ?? null, NOTICE_MS);
  const notice: TableNotice | null = !connected
    ? { kind: "offline" }
    : news && fresh
      ? news.notice
      : null;
  const me = frame ? viewerSeat(frame.view) : null;
  const watching = frame?.view.viewer === "spectator";
  const myDeadline =
    game?.turn.find((turn) => turn.seat === me)?.deadline ?? null;
  const secondsLeft = useSecondsLeft(watching ? null : myDeadline, clockOffset);
  return (
    <HokmTableView
      {...rest}
      frame={frame}
      seatMap={game?.seatMap ?? null}
      secondsLeft={secondsLeft}
      notice={notice}
    />
  );
}

/**
 * The table screen for one picture of the table. `HokmTableScreen` feeds
 * it the pictures of a game in order. The sample pages give it a fixed
 * picture, to show one moment of the table.
 */
export function HokmTableView(
  props: HokmTableProps & {
    /** The picture of the game, or `null` when no game is in play. */
    frame: TableFrame | null;
    /** `seatMap[gameSeat]` is the table seat. `null`: they are the same. */
    seatMap: readonly number[] | null;
    /** Seconds left of my turn, or `null` when the table has no timer. */
    secondsLeft: number | null;
    /** News about the people at the table, shown as a slip on the cloth. */
    notice: TableNotice | null;
  },
) {
  const { t } = useI18n();
  const toast = useToast();
  const desktop = useLayoutMode() === "desktop";
  const { table, voice, notice, end } = props;
  // The match ended early because a player left: its last picture stays
  // under the layer that says so. With no connection nobody can act.
  const leftEnd = end?.reason === "player_left";
  const frame =
    props.frame && (leftEnd || notice?.kind === "offline")
      ? { ...props.frame, live: false }
      : props.frame;

  const view = frame?.view ?? null;
  // A person with no seat at the table watches: no chat, no reactions.
  const watching = table.you.seat === null;
  // I hold a seat in a game that is in play now.
  const playing =
    view !== null && view.viewer !== "spectator" && view.result === null;
  const stamp = useFor(props.reaction, STAMP_MS);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);

  // The panel with the top bar: open at the start on desktop, closed on
  // the phone. After that the person decides.
  const [barChoice, setBarChoice] = useState<boolean | null>(null);
  const barOpen = barChoice ?? desktop;
  const [trayOpen, setTrayOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const panelId = useId();
  const openHandle = useRef<HTMLButtonElement>(null);
  const closeHandle = useRef<HTMLButtonElement>(null);
  const foot = useRef<HTMLDivElement>(null);

  const toggleBar = () => {
    setBarChoice(!barOpen);
    // The focus goes to the handle that is shown now.
    requestAnimationFrame(() =>
      (barOpen ? openHandle : closeHandle).current?.focus(),
    );
  };

  // On the phone, Escape closes the panel. A sheet takes Escape first.
  useEffect(() => {
    if (desktop || !barOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector("dialog[open]"))
        return;
      setBarChoice(false);
      requestAnimationFrame(() => openHandle.current?.focus());
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [desktop, barOpen]);

  // A click outside the reaction tray closes it.
  useEffect(() => {
    if (!trayOpen) return;
    const onClick = (event: MouseEvent) => {
      if (!foot.current?.contains(event.target as Node)) setTrayOpen(false);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [trayOpen]);

  // The table seat at each side of the cloth. During a game the cloth is
  // drawn from my game seat, before it from my table seat.
  const tableSeatOf = (seat: GameSeat) => props.seatMap?.[seat] ?? seat;
  const tableSeatAt = (side: Side) =>
    view
      ? tableSeatOf(hokmSeat(side, viewerSeat(view)))
      : (viewerTableSeat(table) + ["s", "e", "n", "w"].indexOf(side)) %
        table.seats.length;
  const words = { bot: t("bot"), empty: t("emptySeat") };
  const faceAt = (tableSeat: number) => seatFace(table, tableSeat, words);
  const nameAt = (side: Side) => faceAt(tableSeatAt(side)).name;
  // The score sheet names the player of a seat, also after they left: a
  // bot plays for them, or the seat is empty because they left.
  const sheetName = (tableSeat: number) => {
    const face = faceAt(tableSeat);
    if (face.kind === "bot") return face.standsInFor ?? face.name;
    return face.kind === "empty" ? (end?.leftBy ?? face.name) : face.name;
  };
  const personAt = (side: Side) => {
    const seat = table.seats[tableSeatAt(side)];
    return seat?.kind === "person" ? seat.user : null;
  };
  const others = (["n", "e", "w"] as const).map(tableSeatAt);
  const watchers = table.watchers.map((person) => person.name);

  const voiceButton = (tableSeat: number, onPage: boolean) => {
    const face = faceAt(tableSeat);
    if (!voice || face.kind !== "person") return null;
    const muted = voice.muted.includes(tableSeat);
    return (
      <VoiceButton
        name={face.name}
        talking={voice.talking.includes(tableSeat)}
        muted={muted}
        onPage={onPage}
        onToggle={() => {
          props.onToggleMute(tableSeat);
          toast(t(muted ? "unmutedX" : "mutedX", face.name));
        }}
      />
    );
  };
  const mic = voice && !watching && (
    <MicButton on={voice.micOn} onToggle={props.onToggleMic} />
  );

  const slip = notice && (
    <NoticeSlip notice={notice} bots={table.botsAllowed} />
  );
  // The seat of the player who left is empty now. The rule of the slip
  // names the partner of that player.
  const leftSide = (["s", "e", "n", "w"] as const).findIndex(
    (side) => faceAt(tableSeatAt(side)).kind === "empty",
  );
  const sparedName =
    leftSide === -1 ? null : nameAt((["n", "w", "s", "e"] as const)[leftSide]!);

  const react = (reaction: Reaction) => {
    setTrayOpen(false);
    setChatOpen(false);
    props.onReact(reaction);
  };
  const play = (action: HokmAction) => {
    if (frame?.live) props.onAction(action);
  };

  const we = view ? ourTeam(view) : 0;
  const tricks = weFirst(view?.tricksWon ?? [0, 0], we);
  const points = weFirst(view?.score ?? [0, 0], we);
  const hands = view
    ? sheetHands(view, (seat) => sheetName(tableSeatOf(seat)), frame?.handEnded)
    : [];
  const info = [
    t("g_hokm"),
    t(table.visibility === "private" ? "priv" : "open"),
    watchers.length > 0 && t("watching", watchers.length),
  ]
    .filter(Boolean)
    .join(" · ");
  const chat = (inSheet: boolean) => (
    <Chat
      lines={props.chat}
      meId={props.me.id}
      watchers={watchers}
      inSheet={inSheet}
      onSend={watching ? undefined : props.onSendChat}
    />
  );

  return (
    <div className={cx("table-screen", barOpen && "is-open")}>
      <div className="table-panel" id={panelId}>
        <header className="table-bar">
          {/* A guest has only this table, so there is no way to the lobby. */}
          {props.me.role !== "guest" && (
            <Link className="cut barbtn barbtn--back" to="/">
              <Icon name="back" />
              <span>{t("lobby")}</span>
            </Link>
          )}
          <div className="table-bar__title">
            <h1>{table.name}</h1>
            <p>{info}</p>
          </div>
          {!watching && desktop && (
            <BarButton
              kind="lang"
              className="table-bar__leave"
              onClick={() => setLeaveOpen(true)}
            >
              {t("tb_leave")}
            </BarButton>
          )}
          <LangButton />
        </header>
        <div className="table-panel__score">
          <ScoreSheet
            target={HOKM_POINTS_TO_WIN}
            stake={table.stake}
            hands={hands}
            teams={{
              we: [nameAt("s"), nameAt("n")],
              they: [nameAt("e"), nameAt("w")],
              tricks,
              points,
            }}
          />
        </div>
        {!watching && !desktop && (
          <div className="leave-row">
            <Button onClick={() => setLeaveOpen(true)}>{t("tb_leave")}</Button>
          </div>
        )}
        <button
          type="button"
          ref={closeHandle}
          className="handle handle--close"
          aria-controls={panelId}
          aria-expanded="true"
          aria-label={t("barClose")}
          onClick={toggleBar}
        >
          {HANDLE_UP}
        </button>
      </div>
      <div className="table-screen__scrim" onClick={toggleBar} />
      <button
        type="button"
        ref={openHandle}
        className="handle handle--open is-fresh"
        aria-controls={panelId}
        aria-expanded="false"
        aria-label={t("barOpen")}
        onClick={toggleBar}
      >
        {HANDLE_DOWN}
      </button>

      <div className="table-body">
        <ScoreLine tricks={tricks} points={points} />
        {frame ? (
          <HokmCloth
            frame={frame}
            faceOf={(seat) => faceAt(tableSeatOf(seat))}
            secondsLeft={props.secondsLeft}
            voiceOf={(seat) => voiceButton(tableSeatOf(seat), false)}
            onPlay={(card) => play({ type: "playCard", card })}
            onChooseTrump={(suit) => play({ type: "chooseTrump", suit })}
            slip={slip}
            layer={
              leftEnd ? (
                <LeftEnd
                  leftBy={end.leftBy}
                  points={points}
                  stake={table.stake}
                  debts={end.debts}
                  spared={sparedName}
                  meId={props.me.id}
                  lobby={props.me.role !== "guest"}
                  onStay={props.onPlayAgain}
                  onSeeAccounts={props.onSeeAccounts}
                />
              ) : (
                // The match is over, and its last trick was shown.
                view?.result &&
                frame.live && (
                  <MatchEnd
                    won={view.result.winner === we}
                    hands={view.history.length}
                    points={weFirst(view.result.score, we)}
                    stake={table.stake}
                    debts={props.end?.debts ?? null}
                    meId={props.me.id}
                    lobby={props.me.role !== "guest"}
                    onPlayAgain={props.onPlayAgain}
                    onSeeAccounts={props.onSeeAccounts}
                  />
                )
              )
            }
          />
        ) : (
          <BeforeGameCloth
            table={table}
            target={HOKM_POINTS_TO_WIN}
            faceOf={faceAt}
            voiceOf={(tableSeat) => voiceButton(tableSeat, false)}
            slip={slip}
            onInvite={() => setInviteOpen(true)}
            onFillBots={props.onFillBots}
            onStart={props.onStart}
            onSit={props.onSit}
          />
        )}
        <div className="table-body__stamp" aria-live="polite">
          {stamp && (
            <Stamp
              key={stamp.at}
              from={stamp.from.name}
              reaction={stamp.reaction}
            />
          )}
        </div>

        <aside className={cx("table-side", !voice && "table-side--no-voice")}>
          {voice && (
            <section className="panel voice-box">
              <div className="voice-box__head">
                <h2 className="heading">{t("voice")}</h2>
                {mic}
              </div>
              <div className="voice-box__people">
                {others.map(
                  (seat) =>
                    faceAt(seat).kind === "person" && (
                      <span className="voice-box__person" key={seat}>
                        <b>{faceAt(seat).name}</b>
                        {voiceButton(seat, true)}
                      </span>
                    ),
                )}
              </div>
              {watchers.length > 0 && (
                <p className="voice-box__note">
                  <Icon name="eye" />
                  <span>{t("listenOnly", watchers.join(t("sep")))}</span>
                </p>
              )}
            </section>
          )}
          <section className="panel score-box">
            <ScoreSheet
              target={HOKM_POINTS_TO_WIN}
              stake={table.stake}
              hands={hands}
            />
          </section>
          {!watching && (
            <section className="panel shout-box">
              <ReactionButtons onSend={react} />
            </section>
          )}
          <section className="panel chat">{chat(false)}</section>
        </aside>

        <div
          className={cx("table-foot", !mic && "table-foot--no-mic")}
          ref={foot}
        >
          {trayOpen && <ReactionTray onSend={react} />}
          {mic}
          <Button kind="quiet" onClick={() => setChatOpen(true)}>
            {t("chat")}
          </Button>
          {!watching && (
            <Button
              className="btn--react"
              aria-expanded={trayOpen}
              onClick={() => setTrayOpen(!trayOpen)}
            >
              {t("react")}
            </Button>
          )}
        </div>
      </div>

      <Sheet
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        title={t("chat")}
      >
        <div className="chat chat--in-sheet">{chat(true)}</div>
      </Sheet>
      <Sheet
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title={t("invite")}
      >
        <InviteForm table={table} startTo="table" onSend={props.onSendInvite} />
      </Sheet>
      <Sheet
        open={leaveOpen}
        onClose={() => setLeaveOpen(false)}
        title={t("lv_q")}
      >
        <LeaveQuestion
          table={table}
          kind={leaveKind(table, playing)}
          meId={props.me.id}
          guest={props.me.role === "guest"}
          partner={personAt("n")?.name ?? null}
          onStay={() => setLeaveOpen(false)}
          onLeave={() => {
            setLeaveOpen(false);
            props.onLeave();
          }}
        />
      </Sheet>
    </div>
  );
}
