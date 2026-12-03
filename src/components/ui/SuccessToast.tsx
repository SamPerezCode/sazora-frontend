import { useEffect, useRef } from "react";
import { CircleCheck } from "lucide-react";

interface Props {
  message: string;
  onClose: () => void;
}

export function SuccessToast({ message, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    element.showPopover();

    const timer = window.setTimeout(onClose, 5000);

    return () => {
      window.clearTimeout(timer);
      element.hidePopover();
    };
  }, [message, onClose]);

  return (
    <div
      ref={ref}
      popover="manual"
      className="por-success-toast"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <CircleCheck size={20} aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}
