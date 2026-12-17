import { useEffect, useRef, type CSSProperties } from "react";
import { sounds, type CancelSound } from "../../sound/sounds.ts";
import type { Side } from "./common.ts";

/*
 * What moves on the cloth of a trick game, and the sounds that go with
 * it: a card that is played, and a trick that is taken. The deal has its
 * own file (`deal.ts`). The styles are in `Table.css`.
 *
 * A sound goes with a move that the person sees at that moment, and one
 * move makes one sound.
 *
 * See "Sounds and motion" in design/tilework/DESIGN.md.
 */

/**
 * How long a played card travels to its place, in milliseconds.
 * `Table.css` has the same time (`lay-card`).
 */
export const CARD_FLY_MS = 300;

/**
 * A trick that is won: its cards slide to the winner inside the time
 * the trick is held. `atMs` is when they leave, after the trick showed.
 */
export const TRICK_TAKE = { atMs: 1100, slideMs: 420 };

/**
 * A capture in Charbarg: the card and the cards it takes slide to the
 * player who took them, inside the time the capture is held
 * (`CAPTURE_HOLD_MS`). `atMs` is when they leave, after the look.
 */
export const CAPTURE_TAKE = { atMs: 680, slideMs: 400 };

/** When cards leave for a player, and how long they slide. */
type Take = typeof TRICK_TAKE;

/** The style of cards that slide to a player: when, and how long. */
export function takeStyle(take: Take): CSSProperties {
  return {
    "--take-at": `${take.atMs}ms`,
    "--take-ms": `${take.slideMs}ms`,
  } as CSSProperties;
}

/**
 * The class and the style of a trick: with a winner, its cards slide to
 * that side of the cloth.
 */
export function trickTake(to: Side | null): {
  className: string | false;
  style: CSSProperties | undefined;
} {
  if (to === null) return { className: false, style: undefined };
  return { className: `trick--to-${to}`, style: takeStyle(TRICK_TAKE) };
}

/**
 * Do things move on this device? With "reduce motion" nothing travels.
 * A sound that goes with a slide has no move then, so it is not played.
 */
export function thingsMove(): boolean {
  return !(
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * The sound of cards that slide to a player, when they leave. With
 * reduced motion they do not slide, so there is no sound.
 */
export function playTake(take: Take): CancelSound | false {
  return thingsMove() && sounds.play("take", take.atMs);
}

/** What a cue asked for: a sound, or `false` for none. */
type Asked = CancelSound | false | null | undefined;

/**
 * Play the sounds of a picture of the table, once, when it comes on
 * show. `news` is the number the player gave the picture (`news` of
 * `HeldFrame`): a picture with no number is no news and has no sound.
 * `cue` says which sounds: it reads the picture, plays, and gives back
 * what it asked for.
 *
 * A sound that waits for its move (a trick that slides away after a
 * look) is stopped when another picture comes first: its move does not
 * happen then.
 */
export function useFrameSounds(
  news: number | undefined,
  cue: () => readonly Asked[],
): void {
  const latest = useRef(cue);
  useEffect(() => {
    latest.current = cue;
  });
  // Once for a picture: in development React runs an effect twice.
  const sounded = useRef<number | undefined>(undefined);
  const waiting = useRef<readonly Asked[]>([]);
  useEffect(() => {
    if (news === undefined || sounded.current === news) return;
    sounded.current = news;
    stopAll(waiting.current);
    waiting.current = latest.current();
  }, [news]);
  // The table is gone: nothing moves there any more.
  useEffect(() => () => stopAll(waiting.current), [waiting]);
}

function stopAll(asked: readonly Asked[]): void {
  for (const cancel of asked) if (cancel) cancel();
}

/**
 * The sound of "your turn": two soft notes when my turn starts. They
 * come after the other sounds of that moment are over (the card of the
 * player before me), so nobody takes them for the sound of that card.
 * When I play before they start, they do not play.
 *
 * Not for a turn that is on when the page opens: the person looks at it
 * then.
 */
export function useTurnSound(myTurn: boolean): void {
  const before = useRef(myTurn);
  const waiting = useRef<CancelSound | null>(null);
  useEffect(() => {
    if (myTurn && !before.current) waiting.current = sounds.play("turn");
    if (!myTurn) {
      waiting.current?.();
      waiting.current = null;
    }
    before.current = myTurn;
  }, [myTurn]);
}
