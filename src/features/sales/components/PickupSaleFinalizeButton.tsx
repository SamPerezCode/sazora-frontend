import { ReceiptPrintChoice } from "./ReceiptPrintChoice";
import { BottomSheet } from "../../../components/layout/BottomSheet";
import { readSaleReceiptChoice } from "../../printing/services/sale-auto-print.service";
import { useRef, useState } from "react";
import { Receipt } from "lucide-react";

import { useAppShell } from "../../../app/layout/shell-context";
import { Button } from "../../../components/ui/Button";
import { hasEveryPermission } from "../../auth/utils/permissions";
import { submitPrepaidCheckout } from "../services/checkout.service";
import { getOrder, type SalesScope } from "../services/sales.service";
import type { Order } from "../schemas/sales.schema";
import {
  prepareSaleAutoPrint,
  completeSaleAutoPrint,
} from "../../printing/services/sale-auto-print.service";
import { supportsSaleAutoPrint } from "../../printing/services/print-order-policy";

export function PickupSaleFinalizeButton({
  order,
  scope,
  disabled,
  refresh,
  onFinalized,
}: {
  order: Order;
  scope: SalesScope;
  disabled: boolean;
  refresh: () => void;
  onFinalized: () => void;
}) {
  const { session } = useAppShell();

  const lock = useRef(false);

  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [printReceipt, setPrintReceipt] = useState(() =>
    readSaleReceiptChoice(session, scope.location.id, order.id),
  );
  const [error, setError] = useState("");
  const [checkOnly, setCheckOnly] = useState(false);

  const allowed = hasEveryPermission(session, ["orders.read", "orders.close"]);

  if (
    !allowed ||
    !["TAKEAWAY", "DELIVERY"].includes(order.serviceType) ||
    order.status !== "DELIVERED" ||
    order.paymentStatus !== "VERIFIED"
  ) {
    return null;
  }

  async function execute() {
    if (lock.current || disabled) return;

    lock.current = true;
    setBusy(true);
    setError("");

    try {
      const readCurrent = async () => {
        const current = await getOrder(
          session.accessToken,
          order.id,
          scope,
          new AbortController().signal,
        );

        if (
          current.id !== order.id ||
          current.serviceType !== order.serviceType
        ) {
          throw new Error("La respuesta no corresponde al pedido.");
        }

        return current;
      };

      const current = await readCurrent();

      if (current.status === "CLOSED") {
        void completeSaleAutoPrint(session, scope.location.id, order.id);
        onFinalized();
        return;
      }

      if (
        current.status !== "DELIVERED" ||
        current.paymentStatus !== "VERIFIED"
      ) {
        throw new Error(
          "El pedido debe estar entregado y tener el pago verificado.",
        );
      }

      if (checkOnly) {
        setCheckOnly(false);
        setError(
          "El pedido continúa pendiente de cierre. Puedes volver a pulsar Finalizar venta.",
        );
        return;
      }

      if (supportsSaleAutoPrint(current)) {
        await prepareSaleAutoPrint(
          session,
          scope.location.id,
          order.id,
          undefined,
          printReceipt,
        );
      }

      try {
        const sale = await submitPrepaidCheckout(
          session,
          scope.location.id,
          order.id,
          new AbortController().signal,
        );
        void completeSaleAutoPrint(session, scope.location.id, order.id, sale);
      } catch (cause) {
        const recovered = await readCurrent();

        if (recovered.status !== "CLOSED") throw cause;
        // Recuperar la venta existente; nunca repetir el cobro para imprimir.
        void completeSaleAutoPrint(session, scope.location.id, order.id);
      }

      onFinalized();
    } catch (cause) {
      setCheckOnly(true);
      setError(
        cause instanceof Error
          ? cause.message
          : "No se pudo verificar el cierre de la venta.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
      refresh();
    }
  }

  return (
    <div className="pickup-sale-finalize">
      {error && (
        <p className="preorder-banner" data-danger role="alert">
          {error}
        </p>
      )}

      <Button
        disabled={disabled}
        loading={busy}
        loadingText={checkOnly ? "Consultando cierre…" : "Finalizando venta…"}
        onClick={() => (checkOnly ? void execute() : setOpen(true))}
      >
        <Receipt size={17} aria-hidden="true" />

        {checkOnly ? "Consultar cierre" : "Finalizar venta"}
      </Button>
      {open && (
        <BottomSheet
          id={"finalize-sale-" + order.id}
          open
          variant="modal"
          className="app-confirm-dialog"
          title="Finalizar venta"
          busy={busy}
          onClose={() => setOpen(false)}
        >
          <div className="mp-dialog-content">
            <p>El pedido está entregado y el pago verificado.</p>
            <ReceiptPrintChoice
              checked={printReceipt}
              onChange={setPrintReceipt}
              disabled={busy || checkOnly}
            />
            <div className="sales-form-actions">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                Volver
              </Button>
              <Button loading={busy} onClick={() => void execute()}>
                {checkOnly
                  ? "Consultar cierre"
                  : printReceipt
                    ? "Finalizar venta"
                    : "Finalizar venta sin imprimir recibo"}
              </Button>
            </div>
          </div>
        </BottomSheet>
      )}
    </div>
  );
}
