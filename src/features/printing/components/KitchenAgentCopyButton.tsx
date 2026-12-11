import { useRef, useState } from "react";
import { useAppShell } from "../../../app/layout/shell-context";
import { BottomSheet } from "../../../components/layout/BottomSheet";
import { Button } from "../../../components/ui/Button";
import { hasEveryPermission } from "../../auth/utils/permissions";
import type { SalesScope } from "../../sales/services/sales.service";

import { readKitchenCopy, requestKitchenCopy } from "../services/kitchen-copy.service";
import type { AdvancePrintSource } from "../../sales/services/advance-payment.service";

// Una copia física se solicita sobre el trabajo original. No emitir otro
// documento REPRINT y presentarlo como si ya hubiera llegado a la impresora.
export function KitchenAgentCopyButton({ scope, ticketId, printId, disabled = false, advanceSource }: {
  scope: SalesScope; ticketId: string; printId: string; disabled?: boolean; advanceSource?: AdvancePrintSource;
}) {
  const { session } = useAppShell();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [recovering, setRecovering] = useState(false);
  const lock = useRef(false);
  const context = { session, scope, ticketId, printId, advanceSource };
  if (!hasEveryPermission(session, ["print.jobs.read", "print.jobs.reprint", "orders.read"])) return null;

  function start() {
    setError("");
    try {
      const pending = readKitchenCopy(context);
      setRecovering(!!pending);
      setReason(pending?.reason ?? "");
      setOpen(true);
    } catch {
      setError("No se pudo recuperar la solicitud de copia. Requiere revisión.");
    }
  }

  async function execute() {
    if (lock.current || disabled) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await requestKitchenCopy(context, reason);
      setRecovering(false);
      setNotice("Copia solicitada. Comprueba la salida del papel.");
      setOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo confirmar la copia.");
      try { setRecovering(!!readKitchenCopy(context)); } catch { /* Conservar el error original. */ }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return <>
    <Button size="compact" variant="soft" disabled={disabled || busy} onClick={start}>{advanceSource ? "Reimprimir comprobante" : "Reimprimir comanda"}</Button>
    {notice && <p role="status">{notice}</p>}
    {!open && error && <p role="alert">{error}</p>}
    {open && <BottomSheet id={`kitchen-agent-copy-${ticketId}-${printId}`} open variant="modal"
      title={advanceSource ? "Reimprimir comprobante" : "Reimprimir comanda"} busy={busy} onClose={() => setOpen(false)}>
      <div className="mp-dialog-content">
        <p>Se solicitará una copia de esta versión. No modifica el pedido.</p>
        <label className="sales-label">Motivo
          <textarea value={reason} minLength={3} maxLength={500} disabled={busy || recovering}
            onChange={(event) => setReason(event.target.value)} />
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="sales-form-actions">
          <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>Volver</Button>
          <Button loading={busy} disabled={disabled || reason.trim().length < 3} onClick={() => void execute()}>
            {recovering ? "Recuperar solicitud" : "Confirmar reimpresión"}
          </Button>
        </div>
      </div>
    </BottomSheet>}
  </>;
}
