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
import { Button, LangButton } from "../../ui/Button.tsx";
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
import { Chat, type ChatLine } from "./Chat.tsx";
import { useSecondsLeft, useTableFrame } from "./FramePlayer.ts";
import { HokmCloth } from "./HokmCloth.tsx";
import {
  ourTeam,
  seatAt,
  sheetHands,
  viewerSeat,
  weFirst,
  type HokmGameMessage,
} from "./hokmTable.ts";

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

/**
 * The Hokm table. It fills the window and does not scroll.
 *
 * It is driven by the messages of the table socket: `table` for the
 * people and the terms, `game` for the view of my seat with its legal
 * actions. What I do goes out through the callbacks. The screen sends
 * nothing by itself.
 */
export function HokmTableScreen(props: {
  me: Me;
  table: TableInfo;
  game: HokmGameMessage;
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
}) {
  const { t } = useI18n();
  const toast = useToast();
  const desktop = useLayoutMode() === "desktop";
  const { table, game, voice } = props;

  const { frame, clockOffset } = useTableFrame(game);
  const { view } = frame;
  const me = viewerSeat(view);
  const we = ourTeam(view);
  const watching = view.viewer === "spectator";
  const myDeadline =
    game.turn.find((turn) => turn.seat === me)?.deadline ?? null;
  const secondsLeft = useSecondsLeft(watching ? null : myDeadline, clockOffset);
  const stamp = useFor(props.reaction, STAMP_MS);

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

  const tableSeatOf = (seat: GameSeat) => game.seatMap[seat] ?? seat;
  const nameOf = (seat: GameSeat) => {
    const info = table.seats[tableSeatOf(seat)];
    if (info?.kind === "person") return info.user.name;
    return info?.kind === "bot" ? t("bot") : "";
  };
  const others = (["n", "e", "w"] as const).map((side) => seatAt(side, me));
  const watchers = table.watchers.map((person) => person.name);

  const voiceButton = (seat: GameSeat, onPage: boolean) => {
    if (!voice) return null;
    const tableSeat = tableSeatOf(seat);
    const muted = voice.muted.includes(tableSeat);
    return (
      <VoiceButton
        name={nameOf(seat)}
        talking={voice.talking.includes(tableSeat)}
        muted={muted}
        onPage={onPage}
        onToggle={() => {
          props.onToggleMute(tableSeat);
          toast(t(muted ? "unmutedX" : "mutedX", nameOf(seat)));
        }}
      />
    );
  };
  const mic = voice && !watching && (
    <MicButton on={voice.micOn} onToggle={props.onToggleMic} />
  );

  const react = (reaction: Reaction) => {
    setTrayOpen(false);
    setChatOpen(false);
    props.onReact(reaction);
  };
  const play = (action: HokmAction) => {
    if (frame.live) props.onAction(action);
  };

  const tricks = weFirst(view.tricksWon, we);
  const points = weFirst(view.score, we);
  const hands = sheetHands(view, nameOf);
  const info = [
    t("g_hokm"),
    t(table.visibility === "private" ? "priv" : "open"),
    watchers.length > 0 && t("watching", watchers.length),
  ]
    .filter(Boolean)
    .join(" · ");
  const partner = seatAt("n", me);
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
          <Link className="cut barbtn barbtn--back" to="/">
            <Icon name="back" />
            <span>{t("lobby")}</span>
          </Link>
          <div className="table-bar__title">
            <h1>{table.name}</h1>
            <p>{info}</p>
          </div>
          <LangButton />
        </header>
        <div className="table-panel__score">
          <ScoreSheet
            target={HOKM_POINTS_TO_WIN}
            stake={table.stake}
            hands={hands}
            teams={{
              we: [nameOf(me), nameOf(partner)],
              they: [nameOf(seatAt("e", me)), nameOf(seatAt("w", me))],
              tricks,
              points,
            }}
          />
        </div>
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
        <HokmCloth
          frame={frame}
          nameOf={nameOf}
          secondsLeft={secondsLeft}
          voiceOf={(seat) => voiceButton(seat, false)}
          onPlay={(card) => play({ type: "playCard", card })}
        />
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
                {others.map((seat) => (
                  <span className="voice-box__person" key={seat}>
                    <b>{nameOf(seat)}</b>
                    {voiceButton(seat, true)}
                  </span>
                ))}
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
    </div>
  );
}
