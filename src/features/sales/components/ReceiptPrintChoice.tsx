import "../receipt-print-choice.css";
import { useId } from "react";
export function ReceiptPrintChoice({
  checked,
  onChange,
  disabled = false,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <label className="receipt-print-choice">
      <input
        type="checkbox"
        className="mt-1 size-4 shrink-0 accent-primary"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        aria-describedby={id}
      />
      <span>
        <strong className="block">Imprimir recibo de pago</strong>
        <span id={id} className="mt-1 block text-xs text-muted">
          El comprobante seguirá disponible para consultarlo o imprimirlo
          después.
        </span>
      </span>
    </label>
  );
}
