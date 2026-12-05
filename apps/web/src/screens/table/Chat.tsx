import { CHAT_MAX_LENGTH, type ChatMessage } from "@charbarg/protocol";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Icon } from "../../ui/Icon.tsx";

/**
 * One line of the chat: a message of a person, or a note of the table
 * such as "Pari is watching now".
 */
export type ChatLine =
  | { kind: "message"; message: ChatMessage }
  | { kind: "note"; id: string; text: string };

/**
 * The text chat of a table. Voice is the main way to talk. This is the
 * smaller, second way.
 *
 * `inSheet` is the chat of the phone: its head says who watches.
 * Without `onSend` a line says that only players can write. People who
 * watch only read.
 */
export function Chat(props: {
  lines: readonly ChatLine[];
  /** My id. My own lines say "You". */
  meId: string;
  /** The names of the people who watch. */
  watchers: readonly string[];
  inSheet?: boolean;
  /** A line about voice, for the chat of the phone. */
  voiceNote?: string;
  onSend?: (text: string) => void;
}) {
  const { t } = useI18n();
  const { lines, onSend } = props;
  const [text, setText] = useState("");
  const list = useRef<HTMLDivElement>(null);

  // Keep the newest line in view.
  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const clean = text.trim();
    if (!clean || !onSend) return;
    onSend(clean);
    setText("");
  };

  return (
    <>
      <div className="chat__head">
        {props.inSheet ? (
          <>
            {props.watchers.length > 0 && (
              <p>
                <Icon name="eye" />
                <span>{t("watchers", props.watchers.join(t("sep")))}</span>
              </p>
            )}
            {props.voiceNote && <p role="status">{props.voiceNote}</p>}
          </>
        ) : (
          <span className="label">{t("chat")}</span>
        )}
      </div>
      <div className="chat__lines" ref={list}>
        {lines.map((line) =>
          line.kind === "note" ? (
            <p className="chat__line chat__line--note" key={line.id}>
              {line.text}
            </p>
          ) : (
            <p
              className={cx(
                "chat__line",
                line.message.from.id === props.meId && "chat__line--me",
              )}
              key={line.message.id}
            >
              <b>
                {line.message.from.id === props.meId
                  ? t("you")
                  : line.message.from.name}
              </b>
              {line.message.text}
            </p>
          ),
        )}
      </div>
      {onSend ? (
        <form className="chat__form" onSubmit={submit} noValidate>
          <input
            className="textbox"
            name="message"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={t("msgPh")}
            aria-label={t("msgPh")}
            maxLength={CHAT_MAX_LENGTH}
            autoComplete="off"
          />
          <Button kind="dark" type="submit">
            {t("sendMsg")}
          </Button>
        </form>
      ) : (
        <p className="chat__read-only">{t("wt_chat")}</p>
      )}
    </>
  );
}
