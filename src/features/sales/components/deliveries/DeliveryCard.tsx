import { useCallback, useState } from "react";
import {
  Bike,
  ChefHat,
  Copy,
  ExternalLink,
  MapPin,
  Phone,
} from "lucide-react";

import { Button } from "../../../../components/ui/Button";
import { useOperationsSync } from "../../../../hooks/useOperationsSync";
import { hasPermission } from "../../../auth/utils/permissions";
import { useCashResource } from "../../../cash/hooks/useCashResource";

import { usePresentation } from "../../hooks/usePublicOrdersPresentation";
import { readDeliveryContext } from "../../services/deliveries.service";
import type { Delivery } from "../../schemas/public-orders.schema";

import {
  deliveryPolicy,
  deliveryResponsible,
  orderLabels,
} from "../../utils/deliveries";

import { PaymentBadge } from "../PreorderList";
import { DeliveryLinks } from "./DeliveryLinks";

const states: Record<Delivery["status"], string> = {
  PENDING_ASSIGNMENT: "Pendiente de asignación",
  ASSIGNED: "Asignado",
  PICKED_UP: "Recogido",
  OUT_FOR_DELIVERY: "En camino",
  DELIVERED: "Entregado",
  CANCELLED: "Cancelado",
};

export function DeliveryCard({
  row,
  onOpen,
}: {
  row: Delivery;
  onOpen: (panel: "detail" | "assign") => void;
}) {
  const { session, date, price } = usePresentation();

  const token = session.accessToken;
  const businessId = session.business.id;
  const canReadOrder = hasPermission(session, "orders.read");

  const [copyStatus, setCopyStatus] = useState("");

  const load = useCallback(
    (signal: AbortSignal) =>
      readDeliveryContext(
        row.id,
        token,
        businessId,
        canReadOrder,
        canReadOrder,
        signal
      ),
    [row.id, token, businessId, canReadOrder]
  );

  const resource = useCashResource(load, {
    keepPreviousData: true,
    scopeKey: JSON.stringify([
      businessId,
      session.membership.id,
      [...session.authorization.permissions].sort(),
      session.authorization.locationAccess,
      row.id,
    ]),
  });

  useOperationsSync(
    token,
    [
      "deliveries:" + row.id,
      "orders:" + row.orderId,
      "kitchen:" + row.orderId,
    ],
    resource.reload
  );

  const context = resource.data;
  const order = context?.order;
  const status = order?.status ?? row.orderStatus;

  const policy =
    context &&
    deliveryPolicy(
      context.delivery,
      {
        manage: hasPermission(session, "deliveries.manage"),
        execute: hasPermission(session, "deliveries.execute"),
        membershipId: session.membership.id,
      },
      order ?? null,
      context.history,
      context.orderError
    );

  const canAssign =
    !!policy?.assign && row.status === "PENDING_ASSIGNMENT";

  const activeIds = new Set(
    order?.items
      .filter((item) => item.status === "ACTIVE")
      .map((item) => item.id)
  );

  const items =
    context?.history?.tickets.flatMap((ticket) =>
      ticket.items.filter((item) => activeIds.has(item.orderItemId))
    ) ?? [];

  const preparation =
    status === "OPEN"
      ? "Sin confirmar"
      : status === "CANCELLED"
        ? "Cancelado"
        : status === "DELIVERED" || status === "CLOSED"
          ? "Entrega registrada"
          : context?.historyError || !items.length
            ? "Por consultar"
            : items.some(
                  (item) => item.preparationStatus === "PENDING"
                )
              ? "Pendiente"
              : items.some((item) =>
                    ["IN_PREPARATION", "PREPARING"].includes(
                      item.preparationStatus
                    )
                  )
                ? "En preparación"
                : items.every((item) =>
                      ["READY", "DELIVERED"].includes(
                        item.preparationStatus
                      )
                    )
                  ? "Listo"
                  : "Por consultar";

  return (
    <article className="por-card delivery-card">
      <div className="delivery-card-heading">
        <strong title={row.publicCode}>
          <Bike size={19} aria-hidden="true" />
          <span>Pedido #{row.orderId}</span>
        </strong>

        <span className="por-badge" data-status={row.status}>
          {states[row.status]}
        </span>
      </div>

      <div className="delivery-card-customer">
        <strong>{row.customerName}</strong>
        <span>{row.customerPhone}</span>
      </div>

      <p className="delivery-card-address">
        <MapPin size={16} aria-hidden="true" />
        <span>{row.deliveryAddress}</span>
      </p>

      <div className="delivery-card-shortcuts">
        <button
          type="button"
          aria-label="Copiar dirección"
          title="Copiar dirección"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(
                row.deliveryAddress
              );
              setCopyStatus("Dirección copiada.");
            } catch {
              setCopyStatus("No se pudo copiar la dirección.");
            }
          }}
        >
          <Copy size={16} />
        </button>

        <a
          href={
            "https://www.google.com/maps/search/?api=1&query=" +
            encodeURIComponent(row.deliveryAddress)
          }
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Abrir dirección en mapas"
          title="Abrir en mapas"
        >
          <ExternalLink size={16} />
        </a>

        <a
          href={"tel:" + row.customerPhone.replace(/[^\d+]/g, "")}
          aria-label="Llamar al cliente"
          title="Llamar al cliente"
        >
          <Phone size={16} />
        </a>

        <span role="status">{copyStatus}</span>
      </div>

      <p className="delivery-card-meta">
        {order?.location.name ?? "Punto de venta por consultar"}
        {" · "}
        {date(row.createdAt)}
      </p>

      <div className="delivery-card-status">
        <p>
          Pedido: <span>{orderLabels[status]}</span>
        </p>

        <p>
          <ChefHat size={16} aria-hidden="true" />
          Preparación: <span>{preparation}</span>
        </p>

        <p>
          Reparto: <span>{states[row.status]}</span>
        </p>

        <p>
          Repartidor:{" "}
          <span>{deliveryResponsible(context?.delivery ?? row)}</span>
        </p>

        <div className="delivery-card-payment">
          <span>Pago:</span>

          <PaymentBadge status={order?.paymentStatus} showIcon />

          <strong>
            {order?.total ? price(order.total) : "Por consultar"}
          </strong>
        </div>
      </div>

      {(resource.error ||
        context?.orderError ||
        context?.historyError) && (
        <div className="delivery-card-error" role="status">
          <span>No se pudo actualizar toda la información.</span>

          <button
            type="button"
            disabled={resource.loading}
            onClick={resource.reload}
          >
            Reintentar
          </button>
        </div>
      )}

      <div className="delivery-card-actions">
        <DeliveryLinks row={row} />

        <Button
          size="sm"
          disabled={
            canAssign && (resource.loading || !!resource.error)
          }
          onClick={() => onOpen(canAssign ? "assign" : "detail")}
        >
          {canAssign ? "Asignar domiciliario" : "Ver domicilio"}
        </Button>
      </div>
    </article>
  );
}
