import { API, type TableInfo } from "@charbarg/protocol";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiRefusal, call } from "../api/client.ts";
import { useI18n } from "../i18n/I18n.tsx";
import type { TableVoice } from "../screens/table/tableScreen.ts";
import { useToast } from "../ui/Toast.tsx";
import type { OpenLink } from "./link.ts";
import { openLiveKit } from "./livekit.ts";
import {
  VoiceGone,
  VoiceSession,
  type VoicePlace,
  type VoiceSnapshot,
  type VoiceStore,
} from "./session.ts";
import { voiceText, type VoiceNote } from "./text.ts";

/**
 * Voice at a table, as the frame around the cloth shows it. It is the
 * `TableVoice` of the frame, with two more things to show.
 */
export interface VoiceAtTable extends TableVoice {
  /**
   * A short line about voice for the person, in their language: voice
   * is not available, it is connecting, the browser did not allow the
   * microphone. Left out when all is well.
   */
  note?: string;
  /**
   * `false` while voice cannot be used: it is connecting, or it is not
   * available. The Mic and Sound buttons can look dimmed then. A tap
   * on them still tells the person why.
   */
  usable: boolean;
}

/** What the page of a table gives to the screen of its game. */
export interface TableVoiceControls {
  /** `null`: the table has no voice. */
  voice: VoiceAtTable | null;
  onToggleMic: () => void;
  onToggleSound: () => void;
  onToggleMute: (tableSeat: number) => void;
}

/** Where voice gets what it needs. Tests give their own. */
export interface VoiceParts {
  open: OpenLink;
  join: (tableId: string) => ReturnType<typeof joinVoice>;
  micAllowed: () => Promise<boolean>;
  store: VoiceStore;
}

/** Ask the server for a way into the voice of a table. */
async function joinVoice(tableId: string) {
  try {
    return await call(API.joinVoice, null, { tableId });
  } catch (error) {
    // The table is gone, it has no voice, or I am logged out: there is
    // nothing to try again.
    if (
      error instanceof ApiRefusal &&
      ["not_found", "bad_request", "unauthorized", "table_closed"].includes(
        error.code,
      )
    ) {
      throw new VoiceGone(error.code);
    }
    throw error;
  }
}

/** Does the browser open the microphone for this site with no question? */
async function micAllowed(): Promise<boolean> {
  try {
    const status = await navigator.permissions.query({
      name: "microphone" as PermissionName,
    });
    return status.state === "granted";
  } catch {
    // This browser does not tell. Then the person is asked again.
    return false;
  }
}

/** The storage of this tab. It lasts over a reload, not longer. */
const tabStore: VoiceStore = {
  getItem: (key) => window.sessionStorage.getItem(key),
  setItem: (key, value) => window.sessionStorage.setItem(key, value),
  removeItem: (key) => window.sessionStorage.removeItem(key),
};

const REAL_PARTS: VoiceParts = {
  open: openLiveKit,
  join: joinVoice,
  micAllowed,
  store: tabStore,
};

const IDLE: VoiceSnapshot = {
  status: "idle",
  problem: null,
  micOn: false,
  soundOn: false,
  needsTap: false,
  talking: [],
  muted: [],
};

/**
 * Voice at the table of this page. Give it who I am and the table as
 * the server sent it: `null` while the table is not there yet.
 *
 * - It comes into the voice of the table when I sit at it or watch it,
 *   and leaves when I leave or the page goes away.
 * - The microphone opens only after a tap on "Mic".
 * - What cannot be done is said in a short note at the bottom of the
 *   screen, and in `voice.note`.
 */
export function useTableVoice(
  me: { id: string } | null,
  table: TableInfo | null,
  parts: VoiceParts = REAL_PARTS,
): TableVoiceControls {
  const { lang } = useI18n();
  const toast = useToast();
  const meId = me?.id ?? null;
  const tableId =
    meId !== null && table?.voice && table.status !== "closed"
      ? table.id
      : null;
  const place: VoicePlace =
    !table || tableId === null
      ? "away"
      : table.you.seat !== null
        ? "seat"
        : table.watchers.some((person) => person.id === meId)
          ? "watch"
          : "away";

  const [snapshot, setSnapshot] = useState<VoiceSnapshot>(IDLE);
  const session = useRef<VoiceSession | null>(null);
  // The newest of these, for the session to call.
  const say = useRef((note: VoiceNote) => toast(voiceText(lang, note)));
  useEffect(() => {
    say.current = (note) => toast(voiceText(lang, note));
  }, [toast, lang]);

  useEffect(() => {
    if (tableId === null) return;
    const made = new VoiceSession({
      tableId,
      join: () => parts.join(tableId),
      open: parts.open,
      micAllowed: parts.micAllowed,
      store: parts.store,
      onChange: () => setSnapshot(made.snapshot),
      onNote: (problem) => say.current(problem),
    });
    session.current = made;
    setSnapshot(made.snapshot);
    // A browser holds the sound back on a page that was just opened.
    // The first tap or key lets it play. A phone counts a tap when the
    // finger lifts, so these are the events to listen for.
    const tapped = () => made.tapped();
    const taps = ["click", "touchend", "keydown"] as const;
    for (const tap of taps) document.addEventListener(tap, tapped, true);
    return () => {
      for (const tap of taps) document.removeEventListener(tap, tapped, true);
      made.stop();
      session.current = null;
      setSnapshot(IDLE);
    };
  }, [tableId, parts]);

  useEffect(() => {
    session.current?.setPlace(place);
  }, [tableId, place, parts]);

  // The voice service knows people by the id of their account. The
  // frame wants seats.
  const seats = table?.seats;
  const voice = useMemo((): VoiceAtTable | null => {
    if (tableId === null || !seats) return null;
    const seatsOf = (ids: readonly string[]) =>
      seats.flatMap((seat, index) =>
        seat.kind === "person" && ids.includes(seat.user.id) ? [index] : [],
      );
    const note: VoiceNote | null =
      snapshot.problem ??
      (snapshot.status === "connecting"
        ? "connecting"
        : snapshot.needsTap
          ? "needsTap"
          : null);
    return {
      micOn: snapshot.micOn,
      talking: seatsOf(snapshot.talking),
      muted: seatsOf(snapshot.muted),
      soundOn: snapshot.soundOn,
      usable: snapshot.status === "on",
      ...(note ? { note: voiceText(lang, note) } : {}),
    };
  }, [tableId, seats, snapshot, lang]);

  const onToggleMic = useCallback(() => session.current?.toggleMic(), []);
  const onToggleSound = useCallback(() => session.current?.toggleSound(), []);
  const onToggleMute = useCallback(
    (tableSeat: number) => {
      const seat = seats?.[tableSeat];
      if (seat?.kind === "person") session.current?.toggleMuted(seat.user.id);
    },
    [seats],
  );
  return { voice, onToggleMic, onToggleSound, onToggleMute };
}
