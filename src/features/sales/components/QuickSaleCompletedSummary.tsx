import { useCallback } from "react";
import { useAppShell } from "../../../app/layout/shell-context";
import { Button } from "../../../components/ui/Button";
import { cashDate, cashMoney } from "../../cash/utils/cash-format";
import { useRemote } from "../hooks/usePublicOrders";
import {
  cachedPrepaidSale,
  readPrepaidSale,
} from "../services/checkout.service";

import { readPreorderPayment } from "../services/preorder-payments.service";
import { hasPermission } from "../../auth/utils/permissions";
import { recoverQuickSale } from "../services/quick-sale.service";
import { saleLabels } from "../schemas/financial-sales.schema";
import type { Order } from "../schemas/sales.schema";
import type { SalesScope } from "../services/sales.service";

import { SaleReceiptButton } from "./SaleReceiptButton";
import { supportsSaleAutoPrint } from "../../printing/services/print-order-policy";
import { SaleAutoPrintStatus } from "../../printing/components/SaleAutoPrintStatus";

export function QuickSaleCompletedSummary({
  order,
  scope,
  pickup = false,
}: {
  order: Order;
  scope: SalesScope;
  pickup?: boolean;
}) {
  const { session, settings } = useAppShell();

  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!pickup) {
        return recoverQuickSale(session, scope, order.id, signal);
      }

      if (!hasPermission(session, "orders.payments.read")) {
        return { sale: null };
      }

      const batch = await readPreorderPayment(
        session,
        order.id,
        signal
      );

      if (!batch?.saleId) return { sale: null };

      const sale = await readPrepaidSale(
        session,
        scope.location.id,
        order.id,
        batch.saleId,
        signal
      );

      return { sale };
    },
    [session, scope, order.id, pickup]
  );

  const result = useRemote(load);

  const sale =
    result.data?.sale ?? cachedPrepaidSale(session, order.id);

  const zone = settings.data?.timezone ?? "America/Bogota";

  const methods = sale
    ? Array.from(
        new Set(
          sale.payments.map((payment) => payment.paymentMethodName)
        )
      ).join(" · ")
    : "";

  return (
    <section
      className="quick-completed-summary"
      aria-label="Resumen de venta"
    >
      <small>
        {sale && sale.status !== "COMPLETED"
          ? "VENTA · " + saleLabels[sale.status].toUpperCase()
          : "VENTA FINALIZADA"}
      </small>

      {sale ? (
        <>
          <p>
            Venta <strong>#{sale.id}</strong>
            {" · Total "}
            <strong>
              {cashMoney(sale.total, sale.currencyCode)}
            </strong>
          </p>

          <span>
            Formas de pago: {methods || "No informadas"}
            {" · Cerrada "}
            {cashDate(sale.soldAt, zone)}
            {" por "}
            {sale.soldBy.fullName}
          </span>

          {supportsSaleAutoPrint(order) && (
            <SaleAutoPrintStatus
              key={sale.id}
              locationId={sale.locationId}
              orderId={sale.orderId}
            />
          )}

          {supportsSaleAutoPrint(order) &&
            order.status === "CLOSED" && (
              <div className="mt-3 flex flex-wrap gap-2">
                <SaleReceiptButton
                  key={sale.id}
                  saleId={sale.id}
                  status={sale.status}
                />
              </div>
            )}
        </>
      ) : (
        <>
          <p>
            Orden cerrada · Total{" "}
            <strong>{cashMoney(order.total ?? null, "COP")}</strong>
          </p>

          {order.closedAt && (
            <span>Cerrada {cashDate(order.closedAt, zone)}</span>
          )}

          <span>
            {result.loading
              ? "Consultando los datos de la venta…"
              : "El detalle de la venta no está disponible con este acceso."}
          </span>
        </>
      )}

      {result.error && <p role="alert">{result.error}</p>}

      {!result.loading && (!sale || result.error) && (
        <Button size="sm" variant="soft" onClick={result.reload}>
          Reintentar consulta
        </Button>
      )}
    </section>
  );
}
