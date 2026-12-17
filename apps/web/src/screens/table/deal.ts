import type { Card } from "@charbarg/engine";
import { DEAL, dealMs, dealPackets } from "@charbarg/protocol";
import type { CSSProperties } from "react";
import { sideOf, type Side } from "./common.ts";

/*
 * A deal, as the page shows it: packets of cards go out from the dealer
 * to the seats, round by round. In one round every seat gets one packet,
 * the first seat first. The server holds the next turn, its timer and
 * the bots for as long (`DEAL` in the protocol), and nobody can play
 * meanwhile.
 *
 * See "Sounds and motion" in design/tilework/DESIGN.md.
 */

/** The event of a game that says cards were dealt. */
interface DealtEvent {
  type: "dealt";
  /** The seat that got its cards first. */
  firstSeat: number;
  /** How many cards every seat got. */
  count: number;
  /** Shelem: the cards that went to the middle. */
  widow?: number;
}

/** A deal that is shown now. */
export interface Dealing {
  /** The seat that gets the first packet of each round. */
  firstSeat: number;
  /** How many seats the table has. */
  seats: number;
  /** The packet of each round: how many cards every seat gets in it. */
  rounds: readonly number[];
  /** The cards that go to the middle with the first round. 0 with none. */
  middle: number;
  /**
   * The round in which each of my new cards comes. Empty for a person
   * who watches.
   */
  mine: Readonly<Record<string, number>>;
}

/** How long a packet is on its way, in milliseconds. */
export const PACKET_FLY_MS = 240;

/**
 * The deal of a step of a game, from its events, or `null` when no card
 * was dealt in it.
 *
 * `newCards` are the cards I got in this step, in the order of my hand.
 * `middle` is how many cards went to the middle of the table, where the
 * events do not say it.
 */
export function dealingOf(
  events: readonly { type: string }[],
  seats: number,
  newCards: readonly Card[],
  middle = 0,
): Dealing | null {
  const dealt = events.filter(
    (event): event is DealtEvent => event.type === "dealt",
  );
  const first = dealt[0];
  if (!first) return null;
  const rounds = dealt.flatMap((event) => dealPackets(event.count));
  const mine: Record<string, number> = {};
  let at = 0;
  rounds.forEach((packet, round) => {
    for (const card of newCards.slice(at, at + packet)) mine[card] = round;
    at += packet;
  });
  return {
    firstSeat: first.firstSeat,
    seats,
    rounds,
    middle: middle + dealt.reduce((sum, event) => sum + (event.widow ?? 0), 0),
    mine,
  };
}

/** How many cards every seat gets in a deal. */
export function cardsDealt(dealing: Dealing): number {
  return dealing.rounds.reduce((sum, packet) => sum + packet, 0);
}

/** How long the page shows a deal: as long as the server waits for it. */
export function dealHoldMs(dealing: Dealing): number {
  return dealMs(dealing.rounds.length);
}

/**
 * When the packet of a seat leaves the dealer, in milliseconds from the
 * start of the deal. In a round the seats come one after another.
 */
export function packetStartMs(
  dealing: Dealing,
  round: number,
  seat: number,
): number {
  const { seats, firstSeat } = dealing;
  const place = (((seat - firstSeat) % seats) + seats) % seats;
  return round * DEAL.roundMs + (place * DEAL.roundMs) / seats;
}

/** The seat that deals: the one before the seat that gets cards first. */
export function dealerOf(dealing: Dealing): number {
  return (dealing.firstSeat - 1 + dealing.seats) % dealing.seats;
}

/** One packet of a deal on its way. */
export interface Packet {
  key: string;
  /** Where it goes: a side of the cloth, or the middle. */
  to: Side | "mid";
  /** When it leaves the dealer, in milliseconds. */
  startMs: number;
}

/** Every packet of a deal, in the order they leave the dealer. */
export function packetsOf(dealing: Dealing, viewer: number): Packet[] {
  const { seats, firstSeat, rounds, middle } = dealing;
  const packets: Packet[] = [];
  rounds.forEach((_, round) => {
    for (let place = 0; place < seats; place += 1) {
      const seat = (firstSeat + place) % seats;
      const to = sideOf(seat, viewer, seats);
      if (to === null) continue;
      packets.push({
        key: `${round}:${seat}`,
        to,
        startMs: packetStartMs(dealing, round, seat),
      });
    }
    // The cards for the middle go out with the first round, last.
    if (round === 0 && middle > 0) {
      packets.push({
        key: "mid",
        to: "mid",
        startMs: DEAL.roundMs - DEAL.roundMs / (2 * seats),
      });
    }
  });
  return packets;
}

/**
 * How a card of my hand comes in during a deal: its class and its
 * style, or nothing for a card I held before. A card shows when its
 * packet lands.
 */
export function dealtCard(
  dealing: Dealing | undefined,
  viewer: number,
  card: Card,
): { className: string; style: CSSProperties } | null {
  const round = dealing?.mine[card];
  if (dealing === undefined || round === undefined) return null;
  const lands = packetStartMs(dealing, round, viewer) + PACKET_FLY_MS;
  return {
    className: "is-dealt",
    style: { "--deal-at": `${Math.round(lands)}ms` } as CSSProperties,
  };
}
