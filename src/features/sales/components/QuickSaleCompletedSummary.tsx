import { useCallback } from "react";
import { useAppShell } from "../../../app/layout/shell-context";
import { Button } from "../../../components/ui/Button";
import { cashDate, cashMoney } from "../../cash/utils/cash-format";
import { useRemote } from "../hooks/usePublicOrders";
import { cachedPrepaidSale } from "../services/checkout.service";
import { recoverQuickSale } from "../services/quick-sale.service";
import { saleLabels } from "../schemas/financial-sales.schema";
import type { Order } from "../schemas/sales.schema";
import type { SalesScope } from "../services/sales.service";

export function QuickSaleCompletedSummary({
  order,
  scope,
}: {
  order: Order;
  scope: SalesScope;
}) {
  const { session, settings } = useAppShell();

  const load = useCallback(
    (signal: AbortSignal) =>
      recoverQuickSale(session, scope, order.id, signal),
    [session, scope, order.id]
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
