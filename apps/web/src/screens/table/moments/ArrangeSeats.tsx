import type { TableInfo } from "@charbarg/protocol";
import { useState } from "react";
import { failureCode } from "../../../api/client.ts";
import { errorKey } from "../../../api/errorText.ts";
import { useI18n } from "../../../i18n/I18n.tsx";
import type { MessageKey } from "../../../i18n/messages.ts";
import { Button } from "../../../ui/Button.tsx";
import { cx } from "../../../ui/cx.ts";
import { FormResult } from "../../../ui/Field.tsx";
import { pairsKey, sidesOf, type ArrangeSeats } from "../arrange.ts";
import type { SeatFace } from "../seats.ts";

/** Why the server did not change the seats, in the words of this sheet. */
function refusalKey(failure: unknown): MessageKey {
  const code = failureCode(failure);
  return code === "forbidden"
    ? "sd_errHost"
    : code === "game_in_progress"
      ? "sd_errPlay"
      : errorKey(code);
}

/**
 * Who sits in each seat, in the words of the page, with the people at
 * the table: the two sides of the match in one text, or `null` where
 * the table has no sides or fewer than two people sit at it.
 *
 * The side of `mySeat` comes first, and I am "You" in it.
 */
export function useSidesLine(): (
  table: TableInfo,
  faceOf: (tableSeat: number) => SeatFace,
) => string | null {
  const { t } = useI18n();
  return (table, faceOf) => {
    const sides = sidesOf(table);
    const taken = table.seats.filter((seat) => seat.kind !== "empty").length;
    if (sides === null || taken < 2) return null;
    const mine = table.you.seat;
    const names = (side: number[]) => {
      // My own name first, then the names in the order of the seats.
      const order =
        mine !== null && side.includes(mine)
          ? [mine, ...side.filter((seat) => seat !== mine)]
          : side;
      const who = order.flatMap((seat) => {
        const face = faceOf(seat);
        return face.kind === "empty"
          ? []
          : [seat === mine ? t("you") : face.name];
      });
      return who.length === 0
        ? t("sd_free2")
        : t("and", who[0]!, who[1] ?? t("sd_free"));
    };
    const first = sides.findIndex(
      (side) => mine !== null && side.includes(mine),
    );
    const [a, b] =
      first === 1 ? [sides[1]!, sides[0]!] : [sides[0]!, sides[1]!];
    return t("sd_line", names(a), names(b));
  };
}

/**
 * The host arranges the seats, before a match: the seats as large
 * buttons, one column for each side, so it is plain who plays with
 * whom. A tap chooses a seat, and a tap on a second seat makes the two
 * change places. With a free seat as one of them, a person moves
 * there. "Mix seats" mixes them all at random.
 *
 * The sheet says what was done. After a mix that left the same people
 * together it says that too: the seats did change, the pairs did not.
 */
export function ArrangeSeatsSheet(props: {
  table: TableInfo;
  /** Who is in a table seat. */
  faceOf: (tableSeat: number) => SeatFace;
  arrange: ArrangeSeats;
}) {
  const { t, num } = useI18n();
  const { table, faceOf } = props;
  const [picked, setPicked] = useState<number | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const sides = sidesOf(table);
  const columns = sides ?? [table.seats.map((_, seat) => seat)];

  /** One change at a time. A refusal shows in the place of the news. */
  const run = async (work: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setSaid(null);
    try {
      setSaid(await work());
    } catch (failure) {
      setError(refusalKey(failure));
    } finally {
      setBusy(false);
      setPicked(null);
    }
  };
  const tap = (seat: number) => {
    if (busy) return;
    if (picked === null) return setPicked(seat);
    if (picked === seat) return setPicked(null);
    const [from, to] = [faceOf(picked), faceOf(seat)];
    // Two free seats: nothing would change. The second is chosen now.
    if (from.kind === "empty" && to.kind === "empty") return setPicked(seat);
    void run(async () => {
      await props.arrange.swap(picked, seat);
      return from.kind === "empty"
        ? t("sd_moved", to.name)
        : to.kind === "empty"
          ? t("sd_moved", from.name)
          : t("sd_swapped", from.name, to.name);
    });
  };
  const mix = () =>
    run(async () => {
      const before = pairsKey(table);
      const after = await props.arrange.mix();
      return sides !== null && pairsKey(after) === before
        ? `${t("sd_mixed")} ${t("sd_samePairs")}`
        : t("sd_mixed");
    });

  return (
    <div className="arrange">
      <p className="panel__text">{t(sides ? "sd_how" : "sd_howPlain")}</p>
      <div className={cx("arrange__sides", !sides && "arrange__sides--one")}>
        {columns.map((side, index) => (
          <div
            key={index}
            className="arrange__side"
            role="group"
            aria-label={sides ? t("wt_team", index + 1) : t("sd_btn")}
          >
            {sides && <span className="label">{t("wt_team", index + 1)}</span>}
            {side.map((seat) => {
              const face = faceOf(seat);
              const info = table.seats[seat];
              const tags = [
                seat === table.you.seat && t("you"),
                info?.kind === "person" &&
                  info.user.id === table.host.id &&
                  t("hostTag"),
                face.kind === "empty" && table.botsAllowed && t("sd_orBot"),
              ].filter((tag) => tag !== false);
              return (
                <button
                  key={seat}
                  type="button"
                  className={cx(
                    "cut arrange__seat",
                    face.kind === "empty" && "is-free",
                  )}
                  aria-pressed={picked === seat}
                  aria-disabled={busy || undefined}
                  onClick={() => tap(seat)}
                >
                  <small>{t("sd_seat", num(seat + 1))}</small>
                  <b>{face.name}</b>
                  {tags.length > 0 && <i>{tags.join(" · ")}</i>}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <FormResult bad={error !== null}>{error ? t(error) : said}</FormResult>
      <Button kind="dark" busy={busy} onClick={() => void mix()}>
        {t("sd_mix")}
      </Button>
    </div>
  );
}
