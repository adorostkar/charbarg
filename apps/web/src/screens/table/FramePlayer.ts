import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { secondsLeft } from "./common.ts";

/** What the player needs to know of a message of a game. */
export interface GameStep {
  gameId: string;
  /** Counts the steps of the game. */
  seq: number;
  /** The clock of the server when the message was sent. */
  now: number;
}

/** What the player needs to know of a picture of the table. */
export interface HeldFrame {
  /**
   * How long this picture stays before the next one may show, in
   * milliseconds. 0 for the picture of the game as it is now.
   */
  holdMs: number;
  /**
   * The player sets this when the picture comes on show as news: a
   * number that no other picture of this table has. The sounds of a
   * picture play once for this number (`useFrameSounds`).
   *
   * It is left out for a picture that is no news: one that only took
   * the place of the picture of the same step (a seat was taken back, a
   * player left), and a fixed picture that no player shows. Nothing was
   * played then, so nothing sounds.
   *
   * A screen may copy a picture (`{ ...frame, live: false }`) on every
   * render. The copy has the same number, so it does not sound again.
   */
  news?: number;
}

/**
 * The pictures that took the place of the picture of the same step (see
 * `renew`). Such a picture is no news: what it shows as new was shown
 * before.
 */
const renewed = new WeakSet<object>();

/**
 * The pictures to show for a new message, in order. `before` is the
 * message before it in the same game, or `null` for the first one.
 * Each game has its own.
 */
export type FramesFor<M, F> = (before: M | null, message: M) => F[];

/**
 * Turns the messages of a game into the pictures the table shows, one
 * after the other. Some pictures are held on the table for a moment: a
 * finished trick, the result of a hand. Messages that come in during
 * that moment wait for their turn, so nothing is skipped.
 *
 * It works for every game: `framesFor` makes the pictures of that game.
 * With no game there is no picture.
 */
export class FramePlayer<M extends GameStep, F extends HeldFrame> {
  private frame: F | null = null;
  private waiting: F[] = [];
  private lastMessage: M | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /**
   * When the time of the held picture on show is over, by the clock of
   * this device. `null` while its clock has not started.
   */
  private endsAt: number | null = null;
  private listeners = new Set<() => void>();
  /** Counts the pictures that came on show as news. */
  private shown = 0;
  private readonly framesFor: FramesFor<M, F>;
  /** Add this to the local clock to get the clock of the server. */
  clockOffset = 0;

  constructor(framesFor: FramesFor<M, F>, first: M | null = null) {
    this.framesFor = framesFor;
    if (first) this.take(null, first);
  }

  /** Queue the pictures of a message. The first message shows at once. */
  private take(before: M | null, message: M): void {
    this.lastMessage = message;
    this.clockOffset = message.now - Date.now();
    const frames = this.framesFor(before, message);
    if (this.frame === null) this.show(frames.shift() ?? null);
    this.waiting.push(...frames);
  }

  /** Put a picture on show as news. */
  private show(frame: F | null): void {
    if (frame && !renewed.has(frame)) frame.news = this.shown += 1;
    this.frame = frame;
  }

  /**
   * Take in the next message. The same message twice counts once. The
   * same step with another picture replaces the picture of the game as
   * it is now. `null` means there is no game any more: the table is
   * cleared.
   */
  push(message: M | null): void {
    const last = this.lastMessage;
    if (message === null) {
      if (last === null) return;
      this.pause();
      this.endsAt = null;
      this.lastMessage = null;
      this.frame = null;
      this.waiting = [];
      this.tell();
      return;
    }
    if (last && message.gameId === last.gameId && message.seq === last.seq) {
      if (message !== last) this.renew(last, message);
      this.run();
      return;
    }
    // Another game starts fresh: there is nothing to hold from the old one.
    const sameGame = last !== null && message.gameId === last.gameId;
    if (!sameGame && last !== null) {
      this.pause();
      this.endsAt = null;
      this.frame = null;
      this.waiting = [];
    }
    const hadFrame = this.frame !== null;
    this.take(sameGame ? last : null, message);
    if (!hadFrame) this.tell();
    this.run();
  }

  /**
   * The server sent the same step again with another picture: a seat
   * was taken back, or a player left. The picture of the game as it is
   * now is replaced. Nothing is played again, and a picture that is
   * held stays for its time.
   */
  private renew(last: M, message: M): void {
    this.lastMessage = message;
    this.clockOffset = message.now - Date.now();
    // A page may pass the same message as a new object on every render.
    if (JSON.stringify(message) === JSON.stringify(last)) return;
    const live = this.framesFor(null, message).at(-1);
    if (!live) return;
    if (this.waiting.length > 0) {
      // The last picture that waits is the game as it is now.
      this.waiting[this.waiting.length - 1] = live;
    } else if (this.frame === null || this.frame.holdMs === 0) {
      renewed.add(live);
      this.frame = live;
      this.tell();
    } else {
      renewed.add(live);
      this.waiting.push(live);
    }
  }

  /** Show the pictures that wait, up to and with the next held one. */
  private run(): void {
    if (this.timer !== undefined || this.frame === null) return;
    if (this.frame.holdMs === 0) {
      if (this.waiting.length === 0) return;
      // Pictures that are not held need no time: go to the newest one.
      const stop = this.waiting.findIndex((frame) => frame.holdMs > 0);
      const upTo = stop === -1 ? this.waiting.length - 1 : stop;
      this.show(this.waiting[upTo]!);
      this.waiting = this.waiting.slice(upTo + 1);
      this.tell();
    }
    if (this.frame.holdMs > 0) {
      // A picture is held for its time once. A message that comes in
      // meanwhile stops the timer for a moment (`pause`): the picture
      // then stays for the rest of its time, not for all of it again.
      this.endsAt ??= Date.now() + this.frame.holdMs;
      this.timer = setTimeout(
        () => {
          this.timer = undefined;
          this.endsAt = null;
          const next = this.waiting.shift();
          if (next) {
            this.show(next);
            this.tell();
          }
          this.run();
        },
        Math.max(0, this.endsAt - Date.now()),
      );
    }
  }

  private tell(): void {
    for (const listener of this.listeners) listener();
  }

  /**
   * Stop the timer of a held picture. `push` starts it again, for the
   * rest of the time of the picture.
   */
  pause(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  current = (): F | null => this.frame;
}

/**
 * The picture of the table to show now, for the newest message.
 * `framesFor` must be the same function on every render.
 */
export function useTableFrame<M extends GameStep, F extends HeldFrame>(
  message: M | null,
  framesFor: FramesFor<M, F>,
): { frame: F | null; clockOffset: number } {
  const [player] = useState(() => new FramePlayer(framesFor, message));
  useEffect(() => {
    player.push(message);
    return () => player.pause();
  }, [player, message]);
  const frame = useSyncExternalStore(player.subscribe, player.current);
  return { frame, clockOffset: player.clockOffset };
}

/**
 * Whole seconds until a deadline of the server, counted down live.
 * `null` when there is no deadline.
 */
export function useSecondsLeft(
  deadline: number | null,
  clockOffset: number,
): number | null {
  const subscribe = useCallback(
    (onTick: () => void) => {
      if (deadline === null) return () => {};
      const timer = setInterval(onTick, 250);
      return () => clearInterval(timer);
    },
    [deadline],
  );
  return useSyncExternalStore(subscribe, () =>
    deadline === null ? null : secondsLeft(deadline, Date.now() + clockOffset),
  );
}
