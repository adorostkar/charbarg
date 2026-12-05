import type { Card } from "@charbarg/engine";
import type { ReactNode } from "react";
import { Filled } from "../../../i18n/Filled.tsx";
import type { MessageKey } from "../../../i18n/messages.ts";
import { CardName } from "../../../ui/PlayingCard.tsx";
import { TimeoutSlip } from "../moments/Timeout.tsx";

/**
 * A step in which the time of a player ran out and the server acted for
 * them: the game seat, and the public events of that step.
 */
export interface TimedOut<Event> {
  seat: number;
  events: readonly Event[];
}

/** The seat and the events of the step the shared hook holds. `null`: none. */
export function timedOutOf<Event>(
  step: { timedOut?: readonly number[]; events: readonly Event[] } | null,
): TimedOut<Event> | null {
  const seat = step?.timedOut?.[0];
  return step && seat !== undefined ? { seat, events: step.events } : null;
}

/**
 * The slip for a player whose time ran out, with the sentence of the
 * game: what the game did for them. `text` is the sentence for another
 * player, with the name of the player as its last value. The sentence
 * for me has the same key with `You` at its end, and no name.
 */
export function GameTimeoutSlip(props: {
  /** The name of the player, or `null` when it was my own time. */
  name: string | null;
  text: MessageKey;
  /** The values of the sentence, before the name. */
  parts?: ReactNode[];
}) {
  const { name, parts = [] } = props;
  return (
    <TimeoutSlip name={name}>
      {name === null ? (
        <Filled text={`${props.text}You` as MessageKey} parts={parts} />
      ) : (
        <Filled text={props.text} parts={[...parts, name]} />
      )}
    </TimeoutSlip>
  );
}

/** The card the game played, as a value of the shared sentence. */
export function playedCard(card: Card): ReactNode {
  return <CardName card={card} colour />;
}
