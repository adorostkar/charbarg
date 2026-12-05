import { useEffect, useId, useRef, type ReactNode } from "react";
import { useI18n } from "../i18n/I18n.tsx";
import { BarButton } from "./Button.tsx";

/**
 * A sheet: a box over the page for a form or a list.
 * On the phone it rises from the bottom. On desktop it is a centred box.
 *
 * It closes with its Close button, with Escape, and with a click on the
 * dark area around it. All three call `onClose`.
 * The content is built again each time the sheet opens.
 */
export function Sheet(props: {
  open: boolean;
  onClose: () => void;
  /** The title, in ROYALE capitals. */
  title: ReactNode;
  children: ReactNode;
}) {
  const { open, onClose } = props;
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="sheet"
      aria-labelledby={titleId}
      // Escape closes the dialog by itself. This tells the owner.
      onClose={() => {
        if (open) onClose();
      }}
      // A click on the dark area lands on the dialog element itself.
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {open && (
        <>
          <div className="sheet__head">
            <h2 className="heading" id={titleId}>
              {props.title}
            </h2>
            <BarButton kind="close" onClick={onClose}>
              {t("close")}
            </BarButton>
          </div>
          <div className="sheet__body">{props.children}</div>
        </>
      )}
    </dialog>
  );
}
