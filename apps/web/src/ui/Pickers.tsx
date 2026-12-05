import type { GameId } from "@charbarg/protocol";
import { useEffect, useRef, type ReactNode } from "react";
import { cx } from "./cx.ts";
import { Emblem } from "./Icon.tsx";

/** One choice of a picker. */
export interface Option<T extends string> {
  value: T;
  label: ReactNode;
}

interface PickerProps<T extends string> {
  options: readonly Option<T>[];
  /** The chosen value. */
  value: T;
  onChange: (value: T) => void;
}

/*
 * All pickers work the same way. Each choice is a button. The chosen one
 * has aria-pressed="true" and a solid lapis fill. The others have an ivory
 * face and a hairline edge.
 */

/** A row of equal choices, such as "On" and "Off". */
export function Segmented<T extends string>(props: PickerProps<T>) {
  return (
    <div className="seg">
      {props.options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="cut seg__opt"
          aria-pressed={option.value === props.value}
          onClick={() => props.onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/**
 * A grid of tiles. With `emblem` each tile shows the emblem of a game
 * above its label. `small` is for plain text tiles, such as poker variants.
 */
export function Tiles<T extends string>(
  props: PickerProps<T> & {
    emblem?: (value: T) => GameId;
    small?: boolean;
  },
) {
  return (
    <div className={cx("tiles", props.small && "tiles--small")}>
      {props.options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="cut tile"
          aria-pressed={option.value === props.value}
          onClick={() => props.onChange(option.value)}
        >
          {props.emblem && <Emblem game={props.emblem(option.value)} />}
          {props.emblem ? <span>{option.label}</span> : option.label}
        </button>
      ))}
    </div>
  );
}

/** One choice of a `Chips` row: it may have an emblem and a small count. */
export interface ChipOption<T extends string> extends Option<T> {
  emblem?: GameId;
  count?: ReactNode;
}

/**
 * A row of filter chips, such as "All" and the games.
 * On the phone the row scrolls sideways. A chosen chip that is partly
 * hidden moves into view.
 */
export function Chips<T extends string>(props: {
  /** What the row filters, for screen readers. */
  label: string;
  options: readonly ChipOption<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const { value } = props;
  useEffect(() => {
    // Only the row moves, sideways. The page itself must not jump.
    const box = row.current;
    const chosen = box?.querySelector('[aria-pressed="true"]');
    if (!box || !chosen) return;
    const view = box.getBoundingClientRect();
    const chip = chosen.getBoundingClientRect();
    if (chip.left < view.left) box.scrollLeft -= view.left - chip.left;
    else if (chip.right > view.right) box.scrollLeft += chip.right - view.right;
  }, [value]);

  return (
    <div className="chips" role="group" aria-label={props.label} ref={row}>
      {props.options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="cut chip"
          aria-pressed={option.value === value}
          onClick={() => props.onChange(option.value)}
        >
          {option.emblem && <Emblem game={option.emblem} />}
          {option.label}
          {option.count !== undefined && (
            <>
              {/* The space keeps the name and the count apart when read aloud. */}{" "}
              <sup className="chip__count">{option.count}</sup>
            </>
          )}
        </button>
      ))}
    </div>
  );
}
