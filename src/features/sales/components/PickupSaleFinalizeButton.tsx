import { useRef, useState } from "react";
import { Receipt } from "lucide-react";

import { useAppShell } from "../../../app/layout/shell-context";
import { Button } from "../../../components/ui/Button";
import { hasEveryPermission } from "../../auth/utils/permissions";
import { submitPrepaidCheckout } from "../services/checkout.service";
import { getOrder, type SalesScope } from "../services/sales.service";
import type { Order } from "../schemas/sales.schema";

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
  const [error, setError] = useState("");
  const [checkOnly, setCheckOnly] = useState(false);

  const allowed = hasEveryPermission(session, [
    "orders.read",
    "orders.close",
  ]);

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
          new AbortController().signal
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
        onFinalized();
        return;
      }

      if (
        current.status !== "DELIVERED" ||
        current.paymentStatus !== "VERIFIED"
      ) {
        throw new Error(
          "El pedido debe estar entregado y tener el pago verificado."
        );
      }

      if (checkOnly) {
        setCheckOnly(false);
        setError(
          "El pedido continúa pendiente de cierre. Puedes volver a pulsar Finalizar venta."
        );
        return;
      }

      try {
        await submitPrepaidCheckout(
          session,
          scope.location.id,
          order.id,
          new AbortController().signal
        );
      } catch (cause) {
        const recovered = await readCurrent();

        if (recovered.status !== "CLOSED") throw cause;
      }

      onFinalized();
    } catch (cause) {
      setCheckOnly(true);
      setError(
        cause instanceof Error
          ? cause.message
          : "No se pudo verificar el cierre de la venta."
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
        loadingText={
          checkOnly ? "Consultando cierre…" : "Finalizando venta…"
        }
        onClick={() => void execute()}
      >
        <Receipt size={17} aria-hidden="true" />

        {checkOnly ? "Consultar cierre" : "Finalizar venta"}
      </Button>
    </div>
  );
}
