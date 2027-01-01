// A window over the office: the browser's own modal dialog. It keeps focus
// inside, gives it back when it closes, and while it's open the office's
// shortcuts don't fire. Loaded with the windows that use it, never up front.
import { type MouseEvent, type ReactNode, type RefObject, useLayoutEffect, useRef } from "react";

/** Every open window, the newest last: only that one answers Escape. */
const open: HTMLDialogElement[] = [];

/** Is this point outside the window, so on the backdrop around it? */
export function outside(box: Pick<DOMRect, "left" | "right" | "top" | "bottom">, x: number, y: number): boolean {
  return x < box.left || x > box.right || y < box.top || y > box.bottom;
}

export function Modal({
  className = "",
  labelledBy,
  onClose,
  focus,
  returnTo,
  children,
}: {
  className?: string;
  labelledBy: string;
  /** Escape or a click on the backdrop. The window stays until its owner takes it away, so the owner may ask first. */
  onClose: () => void;
  /** What has focus when it opens. */
  focus: RefObject<HTMLElement | null>;
  /** The id of what gets focus on closing when the button that opened it is gone by then. */
  returnTo?: string;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeLatest = useRef(onClose);
  closeLatest.current = onClose;
  // Where the press began: a drag that selects text and ends on the backdrop isn't a backdrop click.
  const pressedOutside = useRef(false);

  // Before the browser paints, so the window never shows out of place first.
  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const el = dialog.current!;
    el.showModal();
    focus.current?.focus({ preventScroll: true });
    open.push(el);
    // On the window, before anything else: after a click on plain text, keys no longer go through the dialog.
    const onKey = (e: KeyboardEvent) => {
      if (open.at(-1) !== el) return;
      e.stopPropagation();
      if (e.key !== "Escape" || e.isComposing) return;
      e.preventDefault();
      closeLatest.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      open.splice(open.indexOf(el), 1);
      el.close();
      if (opener?.isConnected) opener.focus();
      else if (returnTo) document.getElementById(returnTo)?.focus();
    };
  }, [focus, returnTo]);

  const onBackdrop = (e: MouseEvent<HTMLDialogElement>) =>
    e.target === e.currentTarget && outside(e.currentTarget.getBoundingClientRect(), e.clientX, e.clientY);

  return (
    <dialog
      ref={dialog}
      className={`modal ${className}`.trim()}
      aria-labelledby={labelledBy}
      // The back gesture on a phone asks to close this way.
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => (pressedOutside.current = onBackdrop(e))}
      onClick={(e) => pressedOutside.current && onBackdrop(e) && onClose()}
    >
      {children}
    </dialog>
  );
}
