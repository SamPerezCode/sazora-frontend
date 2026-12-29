import { useId } from "react";
import { Printer } from "lucide-react";
import "../kitchen-print-choice.css";
export function KitchenPrintChoice({
  checked,
  onChange,
  disabled = false,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <label className="kitchen-print-choice">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-describedby={id}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        <strong>
          <Printer size={16} aria-hidden="true" />
          Imprimir comanda
        </strong>
        <small id={id}>Desmarca si no necesitas imprimirla.</small>
      </span>
    </label>
  );
}
