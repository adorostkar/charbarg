import type { Reaction } from "@charbarg/protocol";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link } from "react-router";
import { Filled } from "../../i18n/Filled.tsx";
import { useI18n } from "../../i18n/I18n.tsx";
import { useLayoutMode } from "../../layout/LayoutMode.tsx";
import { BarButton, Button, LangButton, LinkButton } from "../../ui/Button.tsx";
import { Ltr } from "../../ui/ContextBox.tsx";
import { cx } from "../../ui/cx.ts";
import { sounds } from "../../sound/sounds.ts";
import { AutoPlayContext } from "../../ui/autoPlay.ts";
import { HandLayoutContext } from "../../ui/handLayout.ts";
import { Icon } from "../../ui/Icon.tsx";
import { PlaySettings } from "../../ui/PlaySettings.tsx";
import {
  ReactionButtons,
  ReactionTray,
  Stamp,
  STAMP_MS,
} from "../../ui/Reactions.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import { useToast } from "../../ui/Toast.tsx";
import { MicButton, SoundButton, VoiceButton } from "../../ui/Voice.tsx";
import { InviteForm } from "../lobby/InviteForm.tsx";
import { freeSeats } from "../lobby/lobby.ts";
import { useGameName } from "../lobby/TableRow.tsx";
import { partnerOf, seatsArranged } from "./arrange.ts";
import { Chat } from "./Chat.tsx";
import { isHandsTable, turnsAreTimed, type Side } from "./common.ts";
import { ArrangeSeatsSheet } from "./moments/ArrangeSeats.tsx";
import { AwayEndLayer } from "./moments/AwayEnd.tsx";
import { BeforeGameCloth } from "./moments/BeforeGame.tsx";
import { GuestRenameForm, TableGuestProvider } from "./moments/Guest.tsx";
import { leaveKind, LeaveQuestion } from "./moments/Leave.tsx";
import {
  ElsewhereLayer,
  NoticeSlip,
  OfflineLayer,
  SEAT_KEPT_SECONDS,
  type TableNotice,
} from "./moments/Notice.tsx";
import { SeatBackBrief, WatchBrief } from "./moments/Watch.tsx";
import {
  standInSeat,
  tableSeatAt,
  useSeatFaces,
  type SeatFace,
} from "./seats.ts";
import type { TableShellProps } from "./tableScreen.ts";
import { TableTimesProvider } from "./tableTimes.tsx";

/** What the shell gives to the cloth of a game. */
export interface ClothParts {
  /** Who is in a table seat. */
  faceOf: (tableSeat: number) => SeatFace;
  /**
   * The speaker mark of the player at a table seat, for the cloth.
   * Nothing when the table has no voice, or no person sits there.
   */
  voiceOf: (tableSeat: number) => ReactNode;
  /** News about the people at the table, as a slip to lay on the cloth. */
  slip: ReactNode;
  /**
   * What a person who watches gets in the place of a hand. `null` for a
   * person with a seat at the table. For a person whose seat a bot
   * plays, it offers the seat back.
   */
  watchBrief: ReactNode;
  /** Open the sheet that invites someone to the table. */
  openInvite: () => void;
  /** Open the question "Leave the table?". */
  openLeave: () => void;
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
 * The frame around the cloth of a table, the same for every game: the
 * top bar with the panel behind its handle, the side boxes of desktop
 * (voice, score sheet, reactions, chat), the bottom row of the phone,
 * the stamp of a reaction, and the sheets for the chat, an invite and
 * "Leave the table?". It fills the window and does not scroll.
 *
 * The game gives its own parts: the score line, the score sheet, and the
 * cloth. Before a game the shell draws the shared cloth of that moment,
 * unless the game gives its own.
 */
export function TableShell(
  props: TableShellProps & {
    /** The slim line above the cloth. */
    scoreLine: ReactNode;
    /**
     * The score sheet. `withTeams` is true in the panel of the phone,
     * where it also names the players, and false in the side box.
     */
    scoreSheet: (withTeams: boolean) => ReactNode;
    /** The points that win a match, for the terms before a game. */
    target?: number;
    /**
     * The table seat drawn at a side of the cloth while a game is in
     * play, or `null` for a side with no seat. Without it the sides
     * follow the seats of the table, seen from my seat.
     * It gives the order of the people in the voice box.
     */
    seatAt?: (side: Side) => number | null;
    /** I hold a seat in a game that is in play now. */
    playing: boolean;
    /**
     * The table seat of my partner, for the leave question. `null` when
     * I play alone.
     */
    partner: number | null;
    /** News about the people at the table. It becomes `parts.slip`. */
    notice: TableNotice | null;
    /**
     * The cloth of the game in play. `null` when no game is in play:
     * then the table before a game shows.
     */
    cloth: ((parts: ClothParts) => ReactNode) | null;
    /** The cloth before a game, when a game has its own. */
    beforeGame?: (parts: ClothParts) => ReactNode;
    /**
     * What leaving means now, when the game says it itself: the body of
     * the leave question, above its two buttons. Without it the shell
     * says it from the table (the seat becomes free, a bot takes the
     * seat, the match ends).
     */
    leaveInfo?: ReactNode;
    /** The line under the name of the table. Without it: game, open or private, watchers. */
    info?: string;
  },
) {
  const { t } = useI18n();
  const toast = useToast();
  const gameName = useGameName();
  const desktop = useLayoutMode() === "desktop";
  const { table, voice, notice, guestEmail, onLeave: leaveNow } = props;
  const faceOf = useSeatFaces(table);

  // A person with no seat at the table watches: no chat, no reactions.
  const watching = table.you.seat === null;
  // Open in too many other tabs: that says more than "Connection lost".
  const elsewhere = props.elsewhere ?? null;
  const offline = elsewhere === null && notice?.kind === "offline";
  const guest = props.me.role === "guest";
  const tableGuest = useMemo(
    () => (guest ? { email: guestEmail ?? null, onLeave: leaveNow } : null),
    [guest, guestEmail, leaveNow],
  );
  // A bot plays in my seat: I was away too long, or I left the match.
  const standIn = watching && standInSeat(table, props.me.id) !== null;
  // The news that a bot plays for a player who left is for the others.
  // The one who left reads it in the brief, in words for them.
  const aboutMe =
    standIn && notice?.kind === "left" && notice.name === props.me.name;
  const stamp = useFor(props.reaction, STAMP_MS);
  const [inviteOpen, setInviteOpen] = useState(
    props.inviteAtStart === true && table.you.canInvite,
  );
  const [leaveOpen, setLeaveOpen] = useState(false);
  // The host arranges the seats, while the server says they may. When
  // a match starts the sheet goes, and it does not come back by itself.
  const arrange = table.you.canArrange ? (props.arrange ?? null) : null;
  const [arrangeOpen, setArrangeOpen] = useState(false);
  if (arrangeOpen && arrange === null) setArrangeOpen(false);
  // The host changed the seats: the others read that it was the host,
  // and a player whose partner is another person now reads who it is.
  const seenTable = useRef(table);
  // The setting "Game sounds" of the person: off stops every sound.
  // With the sounds on, a table fetches their files when it opens, so
  // they are there at the first tap: see `prepare`. With them off no
  // file is fetched.
  const soundsOn = props.me.preferences.sounds;
  useEffect(() => {
    sounds.setOn(soundsOn);
    if (soundsOn) sounds.prepare();
    // The table is gone: its sounds stop, and a tap in the lobby wakes
    // nothing.
    return () => sounds.setOn(false);
  }, [soundsOn]);
  useEffect(() => {
    const before = seenTable.current;
    seenTable.current = table;
    if (before.id !== table.id || table.you.isHost) return;
    if (isHandsTable(table) || !seatsArranged(before, table)) return;
    const mine = table.you.seat;
    const partner = mine === null ? null : partnerOf(table, mine);
    const was =
      before.you.seat === null ? null : partnerOf(before, before.you.seat);
    toast(
      partner && partner.id !== was?.id
        ? t("sd_changedWith", table.host.name, partner.name)
        : t("sd_changed", table.host.name),
    );
  }, [table, toast, t]);
  const [renameOpen, setRenameOpen] = useState(false);
  // My switches for play. On the phone they stand in the panel. On
  // desktop the bar has a button that opens them in a sheet.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settings = props.onSetPreferences && (
    <PlaySettings
      preferences={props.me.preferences}
      onChange={props.onSetPreferences}
    />
  );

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

  // The people in the voice box: everyone but me. At a table with sides
  // they come as partner, right, left. A person who watches sees all.
  const sideSeat = props.seatAt ?? ((side: Side) => tableSeatAt(table, side));
  const bySide = (watching ? ["s", "n", "e", "w"] : ["n", "e", "w"])
    .map((side) => sideSeat(side as Side))
    .filter((seat) => seat !== null);
  const others =
    bySide.length > 0
      ? bySide
      : table.seats
          .map((_, seat) => seat)
          .filter((seat) => seat !== table.you.seat);
  // I come first among the people who watch, as "You".
  const watchers = [
    ...table.watchers
      .filter((person) => person.id === props.me.id)
      .map(() => t("you")),
    ...table.watchers
      .filter((person) => person.id !== props.me.id)
      .map((person) => person.name),
  ];

  const voiceButton = (tableSeat: number, onPage: boolean) => {
    const face = faceOf(tableSeat);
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
  // My microphone. A person who watches only listens, and has a switch
  // for the sound in its place.
  const mic =
    voice &&
    (!watching ? (
      <MicButton
        on={voice.micOn}
        dim={voice.usable === false}
        onToggle={props.onToggleMic}
      />
    ) : (
      props.onToggleSound && (
        <SoundButton
          on={voice.soundOn !== false}
          dim={voice.usable === false}
          onToggle={props.onToggleSound}
        />
      )
    ));

  const react = (reaction: Reaction) => {
    setTrayOpen(false);
    setChatOpen(false);
    props.onReact(reaction);
  };

  const info =
    props.info ??
    [
      gameName(table),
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
      // The phone has no voice box: the line about voice is here.
      voiceNote={inSheet ? voice?.note : undefined}
      inSheet={inSheet}
      onSend={watching ? undefined : props.onSendChat}
    />
  );

  const parts: ClothParts = {
    faceOf,
    voiceOf: (tableSeat) => voiceButton(tableSeat, false),
    slip: notice && notice.kind !== "offline" && !aboutMe && (
      <NoticeSlip
        notice={notice}
        bots={table.botsAllowed}
        timer={turnsAreTimed(table)}
        hands={isHandsTable(table)}
      />
    ),
    watchBrief: !watching ? null : standIn ? (
      <SeatBackBrief
        why={table.you.left?.why}
        onTake={props.onSit}
        otherTable={props.otherTable}
        seatGraceSeconds={props.seatGraceSeconds}
      />
    ) : (
      <WatchBrief
        free={freeSeats(table)}
        // Only where voice works the watcher hears the table.
        voice={voice !== null && voice.usable !== false}
        onSit={props.onSit}
        invitedBy={table.you.invited?.by.name}
      />
    ),
    openInvite: () => setInviteOpen(true),
    openLeave: () => setLeaveOpen(true),
  };
  const partner = props.partner === null ? null : faceOf(props.partner);

  return (
    <TableTimesProvider table={table} idleTurnSeconds={props.idleTurnSeconds}>
      <div
        className={cx(
          "table-screen",
          barOpen && "is-open",
          (offline || elsewhere) && "is-offline",
        )}
      >
        <div className="table-panel" id={panelId}>
          <header className="table-bar">
            {/* A guest has only this table, so there is no way to the lobby:
              the place of the button says "Guest". */}
            {guest ? (
              <span className="table-bar__guest">{t("gs_tag")}</span>
            ) : (
              <Link className="cut barbtn barbtn--back" to="/">
                <Icon name="back" />
                <span>{t("lobby")}</span>
              </Link>
            )}
            <div className="table-bar__title">
              <h1>{table.name}</h1>
              <p>{info}</p>
            </div>
            {settings && desktop && (
              <BarButton
                kind="lang"
                className="table-bar__settings"
                onClick={() => setSettingsOpen(true)}
              >
                {t("set_h")}
              </BarButton>
            )}
            {!watching && desktop && (
              <BarButton
                kind="lang"
                className="table-bar__leave"
                onClick={parts.openLeave}
              >
                {t("tb_leave")}
              </BarButton>
            )}
            <LangButton />
          </header>
          <div className="table-panel__score">{props.scoreSheet(true)}</div>
          {settings && !desktop && (
            <section className="table-panel__settings" aria-label={t("set_h")}>
              {settings}
            </section>
          )}
          {!watching && (!desktop || guest) && (
            <div className={cx("leave-row", guest && "leave-row--guest")}>
              {guest && (
                // A guest reads where the result is kept.
                <p className="note">
                  {props.guestEmail ? (
                    <Filled
                      text="gs_note"
                      parts={[<Ltr key="email">{props.guestEmail}</Ltr>]}
                    />
                  ) : (
                    t("gs_noteAny")
                  )}
                  {props.onRename && (
                    <>
                      {" "}
                      <LinkButton onClick={() => setRenameOpen(true)}>
                        {t("acc_guestName")}
                      </LinkButton>
                    </>
                  )}
                </p>
              )}
              {!desktop && (
                <Button onClick={parts.openLeave}>{t("tb_leave")}</Button>
              )}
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
          {props.scoreLine}
          {/* My hand lies in the layout I chose in the settings, and
              the page plays my only card if I turned that on. */}
          <HandLayoutContext.Provider value={props.me.preferences.handLayout}>
            <AutoPlayContext.Provider value={props.me.preferences.autoPlay}>
              <TableGuestProvider guest={tableGuest}>
                {props.cloth
                  ? props.cloth(parts)
                  : (props.beforeGame?.(parts) ?? (
                      <BeforeGameCloth
                        table={table}
                        target={props.target}
                        faceOf={faceOf}
                        voiceOf={parts.voiceOf}
                        slip={parts.slip}
                        watchBrief={parts.watchBrief}
                        onInvite={parts.openInvite}
                        onFillBots={props.onFillBots}
                        onStart={props.onStart}
                        onSit={props.onSit}
                        onArrange={arrange && (() => setArrangeOpen(true))}
                      />
                    ))}
              </TableGuestProvider>
            </AutoPlayContext.Provider>
          </HandLayoutContext.Provider>
          {elsewhere && (
            <div className="table-body__layer">
              <ElsewhereLayer onTakeBack={elsewhere} />
            </div>
          )}
          {offline && (
            // My connection is lost: a layer over the cloth, for every game.
            <div className="table-body__layer">
              <OfflineLayer
                seconds={
                  notice.lostFor === undefined
                    ? (notice.seconds ?? null)
                    : // Only a person with a seat has a seat that is kept.
                      watching
                      ? null
                      : Math.max(
                          0,
                          (props.seatGraceSeconds ?? SEAT_KEPT_SECONDS) -
                            notice.lostFor,
                        )
                }
                playing={props.cloth !== null}
                bots={table.botsAllowed}
                timer={turnsAreTimed(table)}
                hands={isHandsTable(table)}
                onRetry={props.onRetry}
              />
            </div>
          )}
          {!offline && !elsewhere && props.awayEnd && props.cloth === null && (
            // My match ended while I was away: a layer over the table.
            <div className="table-body__layer">
              <TableGuestProvider guest={tableGuest}>
                <AwayEndLayer
                  end={props.awayEnd}
                  meId={props.me.id}
                  lobby={!guest}
                  onSit={props.onSit}
                  seatGraceSeconds={props.seatGraceSeconds}
                />
              </TableGuestProvider>
            </div>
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

          <aside
            className={cx(
              "table-side",
              !voice && "table-side--no-voice",
              watching && "table-side--watching",
            )}
          >
            {voice && (
              <section className="panel voice-box">
                <div className="voice-box__head">
                  <h2 className="heading">{t("voice")}</h2>
                  {mic}
                </div>
                <div className="voice-box__people">
                  {others.map(
                    (seat) =>
                      faceOf(seat).kind === "person" && (
                        <span className="voice-box__person" key={seat}>
                          <b>{faceOf(seat).name}</b>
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
                {voice.note && (
                  <p className="voice-box__note" role="status">
                    {voice.note}
                  </p>
                )}
              </section>
            )}
            <section className="panel score-box">
              {props.scoreSheet(false)}
            </section>
            {!watching && (
              <section className="panel shout-box">
                <ReactionButtons onSend={react} />
              </section>
            )}
            <section className="panel chat">{chat(false)}</section>
          </aside>

          <div
            className={cx(
              "table-foot",
              !mic && "table-foot--no-mic",
              watching && (mic ? "table-foot--two" : "table-foot--one"),
            )}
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
          <InviteForm
            table={table}
            startTo="table"
            onSend={props.onSendInvite}
            invites={props.invites}
            members={props.members}
          />
        </Sheet>
        {arrange && (
          <Sheet
            open={arrangeOpen}
            onClose={() => setArrangeOpen(false)}
            title={t("sd_btn")}
          >
            <ArrangeSeatsSheet
              table={table}
              faceOf={faceOf}
              arrange={arrange}
            />
          </Sheet>
        )}
        {settings && desktop && (
          <Sheet
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            title={t("set_h")}
          >
            {settings}
          </Sheet>
        )}
        {props.onRename && (
          <Sheet
            open={renameOpen}
            onClose={() => setRenameOpen(false)}
            title={t("acc_guestName")}
          >
            <GuestRenameForm
              name={props.me.name}
              onRename={props.onRename}
              onDone={() => {
                setRenameOpen(false);
                toast(t("acc_nameDone"));
              }}
            />
          </Sheet>
        )}
        <Sheet
          open={leaveOpen}
          onClose={() => setLeaveOpen(false)}
          title={t("lv_q")}
        >
          <LeaveQuestion
            table={table}
            kind={leaveKind(table, props.playing, props.me.id)}
            meId={props.me.id}
            guest={guest}
            partner={partner?.kind === "person" ? partner.name : null}
            info={props.leaveInfo}
            onStay={() => setLeaveOpen(false)}
            onLeave={() => {
              setLeaveOpen(false);
              props.onLeave();
            }}
          />
        </Sheet>
      </div>
    </TableTimesProvider>
  );
}
