import type { GameId } from "@charbarg/protocol";
import { useCallback, useLayoutEffect, useRef, type ReactNode } from "react";
import { Cloth, ClothArt } from "../../ui/Cloth.tsx";

/** The smallest share of its full size that my hand is asked to take. */
const SMALLEST_FIT = 0.6;
/** How much smaller the hand is made to measure how its height follows. */
const TRIAL_STEP = 0.2;
/** Free pixels that stay between the middle and my row. */
const AIR = 2;

/** How high the parts of the middle are together, from the highest to the lowest. */
function heightOfParts(middle: HTMLElement): number {
  let top = Infinity;
  let bottom = -Infinity;
  for (const part of middle.children) {
    if (part.classList.contains("cloth-art")) continue;
    if (getComputedStyle(part).position === "absolute") continue;
    const box = part.getBoundingClientRect();
    if (box.height === 0) continue;
    top = Math.min(top, box.top);
    bottom = Math.max(bottom, box.bottom);
  }
  return bottom > top ? bottom - top : 0;
}

/**
 * My hand gives room to the middle of the cloth.
 *
 * The cloth has a fixed height. A layout of my hand ("big", "fan",
 * "rows") is higher than the plain row. When the middle needs the room
 * (the Hakem chooses the trump, a bid, a short window), the cards of my
 * hand get smaller, so no part of the middle lies under my row. The
 * styles of the layouts read `--hand-fit` (1 is the full size) and keep
 * a smallest size of their own.
 */
function useHandFit() {
  const cloth = useRef<HTMLDivElement>(null);
  const middle = useRef<HTMLDivElement>(null);
  const fit = useCallback(() => {
    const box = cloth.current;
    const mid = middle.current;
    if (!box || !mid) return;
    const hand = box.querySelector<HTMLElement>(
      ".hand--big, .hand--fan, .hand--rows",
    );
    const set = (value: number) =>
      box.style.setProperty("--hand-fit", String(value));
    // Measure with the full size first.
    set(1);
    if (!hand) return;
    let at = 1;
    let height = hand.offsetHeight;
    // The cloth is as high as it is: what my hand gives, the middle gets.
    const room = mid.clientHeight + height - heightOfParts(mid) - AIR;
    // The height of my hand follows its size nearly in a straight line:
    // measure a smaller size, and work out the size that fits.
    for (let turn = 0; turn < 3; turn += 1) {
      if (height <= room || at <= SMALLEST_FIT) break;
      const trial = Math.max(SMALLEST_FIT, at - TRIAL_STEP);
      set(trial);
      const lower = hand.offsetHeight;
      const perStep = (height - lower) / (at - trial);
      // The layout is at its smallest size: it gives no more.
      if (perStep <= 0) break;
      const wanted = Math.floor((at - (height - room) / perStep) * 100) / 100;
      if (wanted <= trial) {
        at = trial;
        height = lower;
      } else {
        at = Math.min(at, wanted);
        set(at);
        height = hand.offsetHeight;
      }
    }
  }, []);
  // A new picture of the table is fitted before it is painted.
  useLayoutEffect(fit);
  // The window changes its size, or a part of the middle does (a button
  // comes): fit again, in the next frame. Not inside the callback: `fit`
  // changes the sizes that are watched, and a browser reports that as a
  // loop.
  useLayoutEffect(() => {
    const mid = middle.current;
    if (!mid || typeof ResizeObserver === "undefined") return;
    let frame = 0;
    const watch = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    });
    watch.observe(mid);
    for (const part of mid.children) watch.observe(part);
    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
    };
  });
  return [cloth, middle] as const;
}

/**
 * The cloth of a table with up to four sides, and where things lie on
 * it: a mark in the corner (the trump of Hokm), the seat at the top, the
 * middle between the two side seats, the row of the seat at the bottom,
 * and under it the hand.
 *
 * Every game and every moment of a table fills these places with its own
 * parts. A side with no seat (`null`) keeps its place, so the middle
 * stays in the middle.
 */
export function TableCloth(props: {
  /** The game, for the line art in the middle of the cloth. */
  game: GameId;
  /** The mark in the top corner, such as the trump of the hand. */
  corner?: ReactNode;
  top: ReactNode;
  west: ReactNode;
  east: ReactNode;
  /** What lies in the middle: the trick, or the words of a moment. */
  middle: ReactNode;
  /** A small ivory note at the lower edge of the middle. */
  slip?: ReactNode;
  /** The row of the seat at the bottom. */
  mine: ReactNode;
  /** My hand, or a message with its buttons when I hold no cards. */
  bottom: ReactNode;
  /** A layer that covers the cloth: the end of a hand or of the match. */
  layer?: ReactNode;
  /** Something that moves over the cloth and takes no tap: a deal. */
  scene?: ReactNode;
}) {
  const [cloth, middle] = useHandFit();
  return (
    <Cloth className="table-cloth" ref={cloth}>
      {props.corner}
      <div className="table-cloth__top">{props.top}</div>
      <div className="table-cloth__mid" ref={middle}>
        <ClothArt game={props.game} />
        {props.west ?? <span />}
        {props.middle}
        {props.east ?? <span />}
        {props.slip}
      </div>
      {props.mine}
      {props.bottom}
      {props.scene}
      {props.layer}
    </Cloth>
  );
}
