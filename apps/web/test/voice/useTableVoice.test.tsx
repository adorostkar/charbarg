import type { SeatInfo, TableInfo } from "@charbarg/protocol";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import type { Lang } from "../../src/i18n/format.ts";
import { ToastProvider } from "../../src/ui/Toast.tsx";
import {
  useTableVoice,
  type VoiceParts,
} from "../../src/voice/useTableVoice.ts";
import { FakeVoice } from "./fakeLink.ts";

const euro = { code: "EUR", decimals: 2 };
const ME = { id: "me" };
const person = (id: string): SeatInfo => ({
  kind: "person",
  user: { id, name: id },
  guest: false,
  connected: true,
  keptUntil: null,
  chips: null,
});

/** A Hokm table: Sara, a bot, Omid, and my seat or an empty one. */
function tableOf(
  mine: "seat" | "watch" | "away",
  changes: Partial<TableInfo> = {},
): TableInfo {
  return {
    id: "t1",
    game: "hokm",
    variant: null,
    name: "Friday",
    host: { id: "sara", name: "sara" },
    visibility: "open",
    botsAllowed: true,
    voice: true,
    turnSeconds: null,
    stake: 0,
    options: {},
    status: "waiting",
    seats: [
      person("sara"),
      { kind: "bot", standsInFor: null, chips: null },
      person("omid"),
      mine === "seat" ? person("me") : { kind: "empty" },
    ],
    sheet: null,
    chipValue: null,
    stopped: null,
    nextHandAt: null,
    watchers: mine === "watch" ? [{ id: "me", name: "me" }] : [],
    createdAt: 0,
    you: {
      seat: mine === "seat" ? 3 : null,
      isHost: false,
      canSit: mine !== "seat",
      canStart: false,
      canInvite: false,
      canArrange: false,
      invited: null,
      left: null,
    },
    ...changes,
  };
}

/** A page that shows what the hook gives, and has its three buttons. */
function Probe(props: { table: TableInfo | null; parts: VoiceParts }) {
  const { voice, onToggleMic, onToggleSound, onToggleMute } = useTableVoice(
    ME,
    props.table,
    props.parts,
  );
  return (
    <>
      <pre data-testid="voice">{JSON.stringify(voice)}</pre>
      <button onClick={onToggleMic}>mic</button>
      <button onClick={onToggleSound}>sound</button>
      <button onClick={() => onToggleMute(2)}>mute omid</button>
      <button onClick={() => onToggleMute(1)}>mute the bot</button>
    </>
  );
}

function setUp(
  table: TableInfo | null,
  lang: Lang = "en",
  prepare: (voice: FakeVoice) => void = () => {},
) {
  const voice = new FakeVoice();
  prepare(voice);
  const parts: VoiceParts = {
    open: voice.open,
    join: voice.join,
    micAllowed: async () => voice.micAllowed,
    store: voice.store,
  };
  const page = (shown: TableInfo | null) => (
    <I18nProvider currency={euro} lang={lang}>
      <ToastProvider>
        <Probe table={shown} parts={parts} />
      </ToastProvider>
    </I18nProvider>
  );
  const view = render(page(table));
  return {
    voice,
    show: (next: TableInfo | null) => view.rerender(page(next)),
    unmount: view.unmount,
    /** What the hook gives right now. */
    given: () =>
      JSON.parse(screen.getByTestId("voice").textContent || "null") as Record<
        string,
        unknown
      > | null,
    /** Let everything that is on its way happen. */
    settle: () => act(() => new Promise<void>((done) => setTimeout(done, 0))),
  };
}

describe("voice at the table of a page", () => {
  it("gives no voice for a table without it, and comes into nothing", async () => {
    const { voice, given, settle } = setUp(tableOf("seat", { voice: false }));
    await settle();
    expect(given()).toBeNull();
    expect(voice.joins).toBe(0);
  });

  it("waits until the table is there and I am at it", async () => {
    const { voice, given, show, settle } = setUp(null);
    await settle();
    expect(given()).toBeNull();
    // The table came, but my connection to it is not counted yet.
    show(tableOf("away"));
    await settle();
    expect(voice.joins).toBe(0);
    expect(given()).toMatchObject({ micOn: false, usable: false });
    show(tableOf("watch"));
    await settle();
    expect(voice.joins).toBe(1);
    expect(given()).toMatchObject({ usable: true, soundOn: true });
    expect(given()).not.toHaveProperty("note");
  });

  it("turns the people who talk and the people I muted into seats", async () => {
    const { voice, given, settle } = setUp(tableOf("seat"));
    await settle();
    // Nima watches: he has no seat, so no mark.
    act(() => voice.link.events.talking(["omid", "me", "nima"]));
    expect(given()).toMatchObject({ talking: [2, 3], muted: [] });
    await userEvent.click(screen.getByText("mute omid"));
    await userEvent.click(screen.getByText("mute the bot"));
    expect(given()).toMatchObject({ muted: [2] });
    expect(voice.link.quiet.ids).toEqual(["omid"]);
  });

  it("opens the microphone on a tap, and closes it when I give up the seat", async () => {
    const { voice, given, show, settle } = setUp(tableOf("seat"));
    voice.canTalk = true;
    await settle();
    expect(given()).toMatchObject({ micOn: false });
    await userEvent.click(screen.getByText("mic"));
    await settle();
    expect(given()).toMatchObject({ micOn: true });
    show(tableOf("watch"));
    await settle();
    expect(given()).toMatchObject({ micOn: false, usable: true });
    expect(voice.link.micOpen).toBe(false);
    expect(voice.link.closed).toBe(false);
  });

  it("leaves the voice when the page goes away, and when the table closes", async () => {
    const first = setUp(tableOf("watch"));
    await first.settle();
    first.unmount();
    expect(first.voice.link.closed).toBe(true);

    const second = setUp(tableOf("watch"));
    await second.settle();
    second.show(tableOf("away", { status: "closed" }));
    await second.settle();
    expect(second.voice.link.closed).toBe(true);
    expect(second.given()).toBeNull();
  });

  it.each([
    ["en", "Voice is not available right now."],
    ["fa", "صدا الان در دسترس نیست."],
  ] as const)(
    "says in %s that voice is not available: as a line and as a note",
    async (lang, text) => {
      const { given, settle } = setUp(tableOf("seat"), lang, (voice) => {
        voice.reply = { status: "unavailable", reason: "off" };
      });
      await settle();
      expect(given()).toMatchObject({
        usable: false,
        micOn: false,
        note: text,
      });
      // No note at the bottom that nobody asked for.
      expect(screen.getByRole("status").textContent).toBe("");
      // A tap on "Mic" says it there too.
      await userEvent.click(screen.getByText("mic"));
      expect(screen.getByRole("status").textContent).toBe(text);
      expect(given()).toMatchObject({ micOn: false, note: text });
    },
  );

  it("says that the browser did not allow the microphone", async () => {
    const { voice, given, settle } = setUp(tableOf("seat"));
    voice.canTalk = true;
    voice.micProblem = "micRefused";
    await settle();
    await userEvent.click(screen.getByText("mic"));
    await settle();
    expect(given()).toMatchObject({ micOn: false });
    expect(String(given()?.note)).toMatch(/did not allow the microphone/);
    expect(screen.getByRole("status").textContent).toMatch(
      /did not allow the microphone/,
    );
  });
});
