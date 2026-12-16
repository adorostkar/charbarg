import { useEffect, useRef, type CSSProperties } from "react";
import { sounds } from "../../../sound/sounds.ts";
import { sideOf } from "../common.ts";
import { dealerOf, PACKET_FLY_MS, packetsOf, type Dealing } from "../deal.ts";

/**
 * A deal on the cloth: packets of cards fly from the dealer to the
 * seats, round by round, each with a short swish. It lies over the
 * cloth and takes no tap.
 *
 * With reduced motion nothing flies: the cards are there, and the
 * sounds stay.
 */
export function DealScene(props: {
  dealing: Dealing;
  /** The seat the cloth is drawn from. */
  viewer: number;
}) {
  const { dealing, viewer } = props;
  const packets = packetsOf(dealing, viewer);
  const from = sideOf(dealerOf(dealing), viewer, dealing.seats) ?? "n";
  // One swish for each packet, when it leaves the dealer. Once for a
  // deal: in development React runs an effect twice.
  const sounded = useRef<Dealing | null>(null);
  useEffect(() => {
    if (sounded.current === dealing) return;
    sounded.current = dealing;
    for (const packet of packetsOf(dealing, viewer)) {
      sounds.play("deal", packet.startMs);
    }
  }, [dealing, viewer]);
  return (
    <div className={`deal deal--from-${from}`} aria-hidden="true">
      {packets.map((packet) => (
        <i
          key={packet.key}
          className={`deal__packet deal__packet--${packet.to}`}
          style={
            {
              "--at": `${Math.round(packet.startMs)}ms`,
              "--fly": `${PACKET_FLY_MS}ms`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
