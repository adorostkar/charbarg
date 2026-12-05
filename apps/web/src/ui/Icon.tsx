import type { Suit } from "@charbarg/engine";
import type { GameId } from "@charbarg/protocol";
import type { ReactNode } from "react";

/* All drawings come from the approved design (design/tilework). */

const ICONS = {
  back: <path d="M15 5 8 12l7 7" />,
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  down: <path d="M5 9l7 7 7-7" />,
  lock: <path d="M7.5 11V8a4.5 4.5 0 0 1 9 0v3M5.5 11h13v9.5h-13z" />,
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.6" />
    </>
  ),
  mic: (
    <path d="M12 3.5a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0v-5a3 3 0 0 1 3-3ZM6 11.5a6 6 0 0 0 12 0M12 17.5v3M8.5 20.5h7" />
  ),
  micOff: (
    <path d="M15 9.5v-3a3 3 0 0 0-5.6-1.5M9 9v2.5a3 3 0 0 0 4.8 2.4M6 11.5a6 6 0 0 0 9.7 4.7M18 11.5c0 .9-.2 1.7-.5 2.5M12 17.5v3M8.5 20.5h7M4 4l16 16" />
  ),
  speaker: (
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
  ),
  speakerOff: (
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM16 9.5l5 5M21 9.5l-5 5" />
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof ICONS;

/** A small line icon. It takes the size and the colour of the text. */
export function Icon(props: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      {ICONS[props.name]}
    </svg>
  );
}

const SUITS: Record<Suit, ReactNode> = {
  S: (
    <path d="M12 2C19 8 22 11.5 22 15c0 2.8-2.1 4.6-4.6 4.6-1.8 0-3.3-.8-4.4-2.2.3 2.2 1.2 3.6 2.5 4.6h-7c1.3-1 2.2-2.4 2.5-4.6-1.1 1.4-2.6 2.2-4.4 2.2C4.1 19.6 2 17.8 2 15c0-3.5 3-7 10-13Z" />
  ),
  H: (
    <path d="M12 21.5C5 15.5 2 12 2 8.3 2 5.4 4.2 3.2 6.9 3.2c2.1 0 4 1.2 5.1 3.2 1.1-2 3-3.2 5.1-3.2 2.7 0 4.9 2.2 4.9 5.1 0 3.7-3 7.2-10 13.2Z" />
  ),
  D: <path d="M12 1.5 20.5 12 12 22.5 3.5 12Z" />,
  C: (
    <>
      <circle cx="12" cy="6.8" r="4.7" />
      <circle cx="6.5" cy="13.7" r="4.7" />
      <circle cx="17.5" cy="13.7" r="4.7" />
      <path d="M12 9.5 14.2 13 13 15.5c.3 3.1 1.2 5.1 2.6 6.5H8.4c1.4-1.4 2.3-3.4 2.6-6.5L9.8 13Z" />
    </>
  ),
};

/** Hearts and diamonds are red. Spades and clubs are lapis. */
export function isRedSuit(suit: Suit): boolean {
  return suit === "H" || suit === "D";
}

/** A suit mark. It takes the colour of the text. */
export function SuitIcon(props: { suit: Suit }) {
  return (
    <svg className="suit" viewBox="0 0 24 24" aria-hidden="true">
      {SUITS[props.suit]}
    </svg>
  );
}

/* One family: a shape in the text colour and one saffron jewel. */
const JEWEL = { fill: "var(--emblem-jewel, #e0a11f)" };
const LEAF = "M23 23C21.5 14.5 15.5 8.5 6 6c2.5 9.5 8.5 15.5 17 17Z";

const EMBLEMS: Record<GameId, ReactNode> = {
  hokm: (
    <>
      <path
        fill="currentColor"
        d="M8 34V17l8 7 8-12 8 12 8-7v17ZM8 37h32v4H8Z"
      />
      <path
        style={JEWEL}
        d="M24 20l3.5 5-3.5 5-3.5-5ZM24 3l2.6 3.3L24 9.6l-2.6-3.3ZM8 8.5l2.4 3-2.4 3-2.4-3ZM40 8.5l2.4 3-2.4 3-2.4-3Z"
      />
    </>
  ),
  shelem: (
    <>
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M24 3.5L27 9.1L31.8 5.1L32.4 11.4L38.5 9.5L36.6 15.6L42.9 16.2L38.9 21L44.5 24L38.9 27L42.9 31.8L36.6 32.4L38.5 38.5L32.4 36.6L31.8 42.9L27 38.9L24 44.5L21 38.9L16.2 42.9L15.6 36.6L9.5 38.5L11.4 32.4L5.1 31.8L9.1 27L3.5 24L9.1 21L5.1 16.2L11.4 15.6L9.5 9.5L15.6 11.4L16.2 5.1L21 9.1ZM34.5 24a10.5 10.5 0 1 0-21 0 10.5 10.5 0 0 0 21 0Z"
      />
      <circle cx="24" cy="24" r="6.8" style={JEWEL} />
    </>
  ),
  spades: (
    <>
      <path
        fill="currentColor"
        d="M24 5C33 14 41 20 41 28a8.5 8.5 0 0 1-15 5.4c.4 3.6 1.7 6 4 8.6H18c2.3-2.6 3.6-5 4-8.6A8.5 8.5 0 0 1 7 28C7 20 15 14 24 5Z"
      />
      <path style={JEWEL} d="M24 17l4 6.5-4 6.5-4-6.5Z" />
    </>
  ),
  "twenty-one": (
    <>
      <rect
        x="8"
        y="12"
        width="19"
        height="27"
        rx="2.5"
        transform="rotate(-12 17.5 25.5)"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
      />
      <rect
        x="21"
        y="9"
        width="20"
        height="28"
        rx="2.5"
        transform="rotate(10 31 23)"
        fill="currentColor"
      />
      <path
        transform="rotate(10 31 23)"
        style={JEWEL}
        d="M31 16l4.5 7-4.5 7-4.5-7Z"
      />
    </>
  ),
  poker: (
    <>
      <circle
        cx="24"
        cy="24"
        r="16.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="7"
        strokeDasharray="12.78 4.5"
        transform="rotate(-15 24 24)"
      />
      <path style={JEWEL} d="M24 15l6 9-6 9-6-9Z" />
    </>
  ),
  charbarg: (
    <>
      <g fill="currentColor">
        <path d={LEAF} />
        <path transform="rotate(90 24 24)" d={LEAF} />
        <path transform="rotate(180 24 24)" d={LEAF} />
        <path transform="rotate(270 24 24)" d={LEAF} />
      </g>
      <path style={JEWEL} d="M24 19.5l4.5 4.5-4.5 4.5-4.5-4.5Z" />
    </>
  ),
};

/**
 * The mark of a game. Games are told apart by emblem and name.
 * There is no colour per game.
 */
export function Emblem(props: { game: GameId }) {
  return (
    <svg className="emblem" viewBox="0 0 48 48" aria-hidden="true">
      {EMBLEMS[props.game]}
    </svg>
  );
}

/** The four-leaf mark of the site, beside the site name. */
export function Logo() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path
        fill="#e0a11f"
        d="M16 1.5 21 9 16 15.5 11 9ZM16 16.5 21 23 16 30.5 11 23Z"
      />
      <path
        fill="#4fb3aa"
        d="M1.5 16 9 11 15.5 16 9 21ZM16.5 16 23 11 30.5 16 23 21Z"
      />
    </svg>
  );
}

/**
 * The outline of the eight-point star: two squares, one turned by 45
 * degrees. It is drawn around the point 0,0 and is 24 wide.
 */
export const STAR_OUTLINE =
  "M12 0 8.485 3.515V8.485H3.515L0 12-3.515 8.485H-8.485V3.515L-12 0-8.485-3.515V-8.485H-3.515L0-12 3.515-8.485H8.485V-3.515Z";
