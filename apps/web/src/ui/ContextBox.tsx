import type { ReactNode } from "react";

/**
 * A person or a table in a few lines: a mark, one bold line and grey
 * lines under it, in a quiet panel. It says who invited you, which table
 * an invite is for, or whose account this is.
 * Put each grey line in a `<span>`.
 */
export function ContextBox(props: {
  mark: ReactNode;
  title: ReactNode;
  /** `status` for news that a screen reader should say. */
  role?: "status";
  children?: ReactNode;
}) {
  return (
    <div className="panel context-box" role={props.role}>
      {props.mark}
      <div>
        <b>{props.title}</b>
        {props.children}
      </div>
    </div>
  );
}

/** A piece of text that stays left to right in Persian, such as an email. */
export function Ltr(props: { children: ReactNode }) {
  return <bdi dir="ltr">{props.children}</bdi>;
}
