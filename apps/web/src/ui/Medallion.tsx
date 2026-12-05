import { STAR_OUTLINE } from "./Icon.tsx";

/**
 * A large thin star medallion: stars and circles around one point.
 * It takes the colour of the text. Pattern only frames content: never
 * put it under text that people must read fast.
 *
 * `half` shows only its left half, for the end side of a banner.
 */
export function Medallion(props: { half?: boolean; className?: string }) {
  const star = (transform: string) => (
    <path
      d={STAR_OUTLINE}
      vectorEffect="non-scaling-stroke"
      transform={transform}
    />
  );
  return (
    <svg
      className={props.className}
      viewBox={props.half ? "-100 -100 100 200" : "-100 -100 200 200"}
      aria-hidden="true"
    >
      <g fill="none" stroke="currentColor" strokeWidth="1">
        {star("scale(7.9)")}
        {star("rotate(22.5) scale(7.9)")}
        <circle r="66" vectorEffect="non-scaling-stroke" />
        {star("scale(4.8)")}
        <circle r="38" vectorEffect="non-scaling-stroke" />
        {star("rotate(22.5) scale(2.3)")}
      </g>
    </svg>
  );
}
