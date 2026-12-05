import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  framesFor,
  secondsLeft,
  type HokmGameMessage,
  type TableFrame,
} from "./hokmTable.ts";

/**
 * Turns the messages of a game into the pictures the table shows, one
 * after the other. A finished trick and the result of a hand are held on
 * the table for a moment. Messages that come in during that moment wait
 * for their turn, so nothing is skipped.
 */
export class FramePlayer {
  private frame: TableFrame;
  private waiting: TableFrame[] = [];
  private lastMessage: HokmGameMessage;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private listeners = new Set<() => void>();
  /** Add this to the local clock to get the clock of the server. */
  clockOffset: number;

  constructor(first: HokmGameMessage) {
    this.frame = framesFor(null, first).at(-1)!;
    this.lastMessage = first;
    this.clockOffset = first.now - Date.now();
  }

  /** Take in the next message. The same message twice counts once. */
  push(message: HokmGameMessage): void {
    const last = this.lastMessage;
    if (message.gameId === last.gameId && message.seq === last.seq) {
      this.run();
      return;
    }
    // Another game starts fresh: there is nothing to hold from the old one.
    const before = message.gameId === last.gameId ? last.view : null;
    this.lastMessage = message;
    this.clockOffset = message.now - Date.now();
    this.waiting.push(...framesFor(before, message));
    this.run();
  }

  /** Show the pictures that wait, up to and with the next held one. */
  private run(): void {
    if (this.timer !== undefined) return;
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

  current = (): TableFrame => this.frame;
}

/** The picture of the table to show now, for the newest message. */
export function useTableFrame(message: HokmGameMessage): {
  frame: TableFrame;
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
