import { useCallback } from "react";

import { useAppShell } from "../../../app/layout/shell-context";
import { Button } from "../../../components/ui/Button";

import { hasPermission } from "../../auth/utils/permissions";
import { useCashResource } from "../../cash/hooks/useCashResource";

import { readCheckoutOrder } from "../services/checkout.service";
import { isQuickSale } from "../services/quick-sale.service";

import type { ReceiptSaleStatus } from "../services/sale-receipt.service";
import { SaleReceiptButton } from "./SaleReceiptButton";
import { AdvancePaymentStatus } from "./AdvancePaymentStatus";

interface Props {
  saleId: string;
  orderId: string;
  locationId: string;
  status: ReceiptSaleStatus;
}

export function HistoricalSaleReceiptButton({
  saleId,
  orderId,
  locationId,
  status,
}: Props) {
  const { session } = useAppShell();
  const canRead = hasPermission(session, "orders.read");

  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!canRead) return null;

      return readCheckoutOrder(session, orderId, locationId, signal);
    },
    [session, orderId, locationId, canRead]
  );

  const resource = useCashResource(load, {
    keepPreviousData: true,
    scopeKey: JSON.stringify([
      session.business.id,
      session.membership.id,
      session.accessToken,
      saleId,
      orderId,
      locationId,
      canRead,
    ]),
  });

  if (!canRead) return null;

  if (!resource.data) {
    return resource.error ? (
      <div className="flex flex-wrap items-center gap-2">
        <span role="alert" className="text-sm text-muted">
          No pudimos verificar la orden del comprobante.
        </span>

        <Button
          size="sm"
          variant="secondary"
          disabled={resource.loading}
          onClick={resource.reload}
        >
          Reintentar consulta
        </Button>
      </div>
    ) : null;
  }

  const order = resource.data;

  if (order.status === "CLOSED" && order.serviceType !== "TABLE" && !isQuickSale(order)) {
    return <AdvancePaymentStatus order={order}
      scope={{ businessId: session.business.id, location: order.location }}
      onChanged={resource.reload}
      legacyConfirm={<SaleReceiptButton key={saleId} saleId={saleId} status={status} />} />;
  }

  if (
    order.status !== "CLOSED" ||
    (order.serviceType !== "TABLE" && !isQuickSale(order))
  ) {
    return null;
  }

  return (
    <SaleReceiptButton key={saleId} saleId={saleId} status={status} />
  );
}
