import { useEffect, useRef, type CSSProperties } from "react";
import { sounds } from "../../sound/sounds.ts";
import type { Side } from "./common.ts";

/*
 * What moves on the cloth of a trick game, and the sounds that go with
 * it: a card that is played, and a trick that is taken. The deal has its
 * own file (`deal.ts`). The styles are in `Table.css`.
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
 * The class and the style of a trick: with a winner, its cards slide to
 * that side of the cloth.
 */
export function trickTake(to: Side | null): {
  className: string | false;
  style: CSSProperties | undefined;
} {
  if (to === null) return { className: false, style: undefined };
  return {
    className: `trick--to-${to}`,
    style: {
      "--take-at": `${TRICK_TAKE.atMs}ms`,
      "--take-ms": `${TRICK_TAKE.slideMs}ms`,
    } as CSSProperties,
  };
}

/** The sound of a card that is played: it leaves a hand, then lands. */
export function playCardSound(): void {
  sounds.play("swish");
  sounds.play("land", CARD_FLY_MS - 50);
}

/**
 * Play the sounds of a picture of the table, once, when it comes on
 * show. `cue` says which: it reads the picture.
 */
export function useFrameSounds(frame: unknown, cue: () => void): void {
  const latest = useRef(cue);
  useEffect(() => {
    latest.current = cue;
  });
  // Once for a picture: in development React runs an effect twice.
  const sounded = useRef<unknown>(undefined);
  useEffect(() => {
    if (sounded.current === frame) return;
    sounded.current = frame;
    latest.current();
  }, [frame]);
}

/**
 * The sound of "your turn": two soft notes when my turn starts. Not for
 * a turn that is on when the page opens: the person looks at it then.
 */
export function useTurnSound(myTurn: boolean): void {
  const before = useRef(myTurn);
  useEffect(() => {
    if (myTurn && !before.current) sounds.play("turn");
    before.current = myTurn;
  }, [myTurn]);
}
