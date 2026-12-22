import { useEffect, useId, useRef } from "react";
import type { ReactNode } from "react";
import { ArrowLeft, X } from "lucide-react";

interface BottomSheetProps {
  id: string;
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  headingContent?: ReactNode;
  titleIcon?: ReactNode;
  variant?: "sheet" | "modal";
  busy?: boolean;
  onBack?: () => void;
  className?: string;
}

export function BottomSheet({
  id,
  open,
  title,
  onClose,
  children,
  headingContent,
  titleIcon,
  variant = "sheet",
  busy = false,
  onBack,
  className = "",
}: BottomSheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const backdropPress = useRef(false);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;

    if (!dialog || !open) return;

    const previousFocus = document.activeElement;
    backdropPress.current = false;

    dialog.showModal();

    dialog
      .querySelector<HTMLElement>("[data-dialog-initial-focus]")
      ?.focus({ preventScroll: true });

    return () => {
      dialog.close();

      if (
        previousFocus instanceof HTMLElement &&
        previousFocus.isConnected
      ) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, [open]);

  function requestClose(): void {
    if (!busy) {
      onClose();
    }
  }

  return (
    <dialog
      id={id}
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-busy={busy || undefined}
      className={`bottom-sheet ${
        variant === "modal" ? "bottom-sheet-modal" : ""
      } ${className}`}
      onCancel={(event) => {
        event.preventDefault();

        if (!busy) {
          (onBack ?? onClose)();
        }
      }}
      onPointerDownCapture={(event) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        backdropPress.current =
          event.button === 0 &&
          event.target === event.currentTarget &&
          (event.clientX < bounds.left ||
            event.clientX > bounds.right ||
            event.clientY < bounds.top ||
            event.clientY > bounds.bottom);
      }}
      onPointerCancel={() => {
        backdropPress.current = false;
      }}
      onClick={(event) => {
        const startedOutside = backdropPress.current;
        backdropPress.current = false;
        if (!startedOutside) return;
        if (event.target !== event.currentTarget) return;

        const bounds = event.currentTarget.getBoundingClientRect();

        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        ) {
          requestClose();
        }
      }}
    >
      <div className="bottom-sheet-heading">
        <div className="flex min-w-0 items-center gap-0.5">
          {" "}
          {onBack && (
            <button
              type="button"
              className="bottom-sheet-back"
              aria-label="Volver al menú principal"
              title="Volver al menú principal"
              disabled={busy}
              onClick={() => {
                if (!busy) onBack();
              }}
            >
              <ArrowLeft
                aria-hidden="true"
                size={20}
                strokeWidth={1.75}
              />
            </button>
          )}
          {titleIcon}
          <h2 id={titleId} className="min-w-0 break-words">
            {title}
          </h2>
        </div>

        {headingContent}

        <button
          type="button"
          aria-label={`Cerrar ${title.toLowerCase()}`}
          className="bottom-sheet-close"
          disabled={busy}
          onClick={requestClose}
        >
          <X aria-hidden="true" size={18} strokeWidth={1.75} />
        </button>
      </div>

      {children}
    </dialog>
  );
}
