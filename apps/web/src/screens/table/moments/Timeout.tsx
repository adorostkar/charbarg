import { useEffect, useState, type ReactNode } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Slip } from "./Slip.tsx";

/** How long the slip about a turn that ran out stays, in milliseconds. */
export const TIMEOUT_SLIP_MS = 6000;

/** What the slip needs to know of a message of a game. */
export interface TimedStep {
  gameId: string;
  seq: number;
  /**
   * The game seats the server acted for in this step because the time
   * of their person ran out. What it did is in the events of the step.
   */
  timedOut?: readonly number[];
}

/**
 * The step in which the time of a player ran out, for a while after it
 * came in: the message itself, so that the game can say whose time it
 * was (`timedOut[0]`) and what the server did (its events). `null`
 * when there is nothing to say. Steps that come after it do not take
 * the slip away: a bot may play a moment later.
 */
export function useTimedOutStep<M extends TimedStep>(
  message: M | null,
  ms = TIMEOUT_SLIP_MS,
): M | null {
  const [held, setHeld] = useState<{
    key: string;
    step: M;
    over: boolean;
  } | null>(null);
  const key =
    message && message.timedOut && message.timedOut.length > 0
      ? `${message.gameId}:${message.seq}`
      : null;
  // A new step of this kind is kept from the render that brings it.
  if (message && key !== null && held?.key !== key) {
    setHeld({ key, step: message, over: false });
  }
  const heldKey = held && !held.over ? held.key : null;
  useEffect(() => {
    if (heldKey === null) return;
    const timer = setTimeout(
      () =>
        setHeld((now) =>
          now && now.key === heldKey ? { ...now, over: true } : now,
        ),
      ms,
    );
    return () => clearTimeout(timer);
  }, [heldKey, ms]);
  if (!held || held.over || held.step.gameId !== message?.gameId) return null;
  return held.step;
}

/**
 * The slip for a player whose time ran out: the game acted for them.
 * The heading is the same in every game. The children are the sentence
 * of the game: what it did, such as "The game played 7♣ for you."
 *
 * Lay it on the cloth in the place of the slip, before other news.
 */
export function TimeoutSlip(props: {
  /** The name of the player, or `null` when it was my own time. */
  name: string | null;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <Slip status>
      <b>{props.name === null ? t("tu_outYou") : t("tu_out", props.name)}</b>
      {props.children}
    </Slip>
  );
}
