import type { Card } from "@charbarg/engine";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

/*
 * The only card I can play.
 *
 * When it is my turn and exactly one card can be played, with nothing
 * to choose, the page lifts that card by itself: one tap plays it. That
 * is for everybody (`Hand` does it). It is not advice: there is no
 * other play.
 *
 * A person can also turn on "Auto-play" in the settings
 * (`Me.preferences.autoPlay`). Then the page plays that card for them
 * after a short wait. The server knows nothing of it: the page sends
 * the normal play.
 *
 * See "The only card I can play" in design/tilework/DESIGN.md.
 */

/** I turned "Auto-play" on. The frame of a table gives it. */
export const AutoPlayContext = createContext(false);

/**
 * How long the page waits before it plays my only card, in ms. A card
 * that flies out at once tells the others that it was my only one. The
 * wait is about as long as a person takes, and not always the same.
 */
export const AUTO_PLAY_WAIT_MS = { least: 900, most: 1500 };

/** How long the line "played for you" stays beside my name, in ms. */
export const AUTO_PLAY_NOTE_MS = 4000;

function waitMs(): number {
  const { least, most } = AUTO_PLAY_WAIT_MS;
  return least + Math.random() * (most - least);
}

/**
 * Plays my only card for me after the wait, if I turned "Auto-play" on.
 *
 * `card` is the only card I can play now, or `null`. `play` plays it.
 * Call the function this gives when I play the card myself: then the
 * page does not play it a second time.
 */
export function useAutoPlay(
  card: Card | null,
  play: (card: Card) => void,
): () => void {
  const on = useContext(AutoPlayContext);
  // The card was played in this turn, by me or by the page.
  const played = useRef(false);
  const latest = useRef(play);
  useEffect(() => {
    latest.current = play;
  });
  useEffect(() => {
    played.current = false;
    if (!on || card === null) return;
    const timer = setTimeout(() => {
      if (played.current) return;
      played.current = true;
      latest.current(card);
    }, waitMs());
    return () => clearTimeout(timer);
  }, [on, card]);
  return useCallback(() => {
    played.current = true;
  }, []);
}

/**
 * The line beside my name that says the page played my only card. It
 * gives whether the line shows now, and the function that shows it for
 * a few seconds.
 */
export function useAutoPlayNote(): [boolean, () => void] {
  const [since, setSince] = useState<number | null>(null);
  useEffect(() => {
    if (since === null) return;
    const timer = setTimeout(() => setSince(null), AUTO_PLAY_NOTE_MS);
    return () => clearTimeout(timer);
  }, [since]);
  const show = useCallback(() => setSince(Date.now()), []);
  return [since !== null, show];
}
