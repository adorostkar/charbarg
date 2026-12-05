import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  framesFor,
  secondsLeft,
  type HokmGameMessage,
  type TableFrame,
} from "./hokmTable.ts";

/**
 * Turns the messages of a game into the pictures the table shows, one
 * after the other. Some pictures are held on the table for a moment: a
 * finished trick, the result of a hand. Messages that come in during
 * that moment wait for their turn, so nothing is skipped.
 *
 * With no game there is no picture.
 */
export class FramePlayer {
  private frame: TableFrame | null = null;
  private waiting: TableFrame[] = [];
  private lastMessage: HokmGameMessage | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private listeners = new Set<() => void>();
  /** Add this to the local clock to get the clock of the server. */
  clockOffset = 0;

  constructor(first: HokmGameMessage | null = null) {
    if (first) this.take(null, first);
  }

  /** Queue the pictures of a message. The first message shows at once. */
  private take(before: HokmGameMessage | null, message: HokmGameMessage): void {
    this.lastMessage = message;
    this.clockOffset = message.now - Date.now();
    const frames = framesFor(before?.view ?? null, message);
    if (this.frame === null) this.frame = frames.shift() ?? null;
    this.waiting.push(...frames);
  }

  /**
   * Take in the next message. The same message twice counts once.
   * `null` means there is no game any more: the table is cleared.
   */
  push(message: HokmGameMessage | null): void {
    const last = this.lastMessage;
    if (message === null) {
      if (last === null) return;
      this.pause();
      this.lastMessage = null;
      this.frame = null;
      this.waiting = [];
      this.tell();
      return;
    }
    if (last && message.gameId === last.gameId && message.seq === last.seq) {
      this.run();
      return;
    }
    // Another game starts fresh: there is nothing to hold from the old one.
    const sameGame = last !== null && message.gameId === last.gameId;
    if (!sameGame && last !== null) {
      this.pause();
      this.frame = null;
      this.waiting = [];
    }
    const hadFrame = this.frame !== null;
    this.take(sameGame ? last : null, message);
    if (!hadFrame) this.tell();
    this.run();
  }

  /** Show the pictures that wait, up to and with the next held one. */
  private run(): void {
    if (this.timer !== undefined || this.frame === null) return;
    if (this.frame.holdMs === 0) {
      if (this.waiting.length === 0) return;
      // Pictures that are not held need no time: go to the newest one.
      const stop = this.waiting.findIndex((frame) => frame.holdMs > 0);
      const upTo = stop === -1 ? this.waiting.length - 1 : stop;
      this.frame = this.waiting[upTo]!;
      this.waiting = this.waiting.slice(upTo + 1);
      this.tell();
    }
    if (this.frame.holdMs > 0) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        const next = this.waiting.shift();
        if (next) {
          this.frame = next;
          this.tell();
        }
        this.run();
      }, this.frame.holdMs);
    }
  }

  private tell(): void {
    for (const listener of this.listeners) listener();
  }

  /** Stop the clock of a held picture. `push` starts it again. */
  pause(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  current = (): TableFrame | null => this.frame;
}

/** The picture of the table to show now, for the newest message. */
export function useTableFrame(message: HokmGameMessage | null): {
  frame: TableFrame | null;
  clockOffset: number;
} {
  const [player] = useState(() => new FramePlayer(message));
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
