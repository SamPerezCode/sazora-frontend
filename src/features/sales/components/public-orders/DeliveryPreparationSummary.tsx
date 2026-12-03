import { ChevronDown, CircleCheck } from "lucide-react";
import type { OrderKitchenHistory } from "../../services/sales-history.service";

const labels: Record<string, string> = {
  PENDING: "Pendiente",
  PREPARING: "En preparación",
  IN_PREPARATION: "En preparación",
  READY: "Listo",
  DELIVERED: "Entregado",
  CANCELLED: "Cancelado",
};

export function DeliveryPreparationSummary({
  history,
  error,
}: {
  history: OrderKitchenHistory | null;
  error: string;
}) {
  return (
    <details className="por-delivery-preparation">
      <summary>
        <CircleCheck size={18} aria-hidden="true" />

        <span>
          <strong>Confirmado</strong>
          <span>
            {error
              ? "Seguimiento no disponible"
              : "Seguimiento de cocina"}
          </span>
        </span>

        <ChevronDown
          className="por-preparation-chevron"
          size={18}
          aria-hidden="true"
        />
      </summary>

      <div className="por-preparation-details">
        {error ? (
          <p role="alert">{error}</p>
        ) : !history?.tickets.length ? (
          <p>No hay comandas disponibles para consultar.</p>
        ) : (
          history.tickets.map((ticket) => (
            <section className="por-order-ticket" key={ticket.id}>
              <strong>
                {ticket.preparationAreaName} · Comanda #{ticket.id}
              </strong>

              <small>{labels[ticket.status] ?? ticket.status}</small>

              {ticket.items.map((item) => (
                <div key={item.id}>
                  <div className="por-toolbar">
                    <span>
                      {item.quantity} × {item.productName}
                    </span>

                    <span>
                      {labels[item.preparationStatus] ??
                        item.preparationStatus}
                    </span>
                  </div>

                  {item.notes && <small>{item.notes}</small>}
                </div>
              ))}
            </section>
          ))
        )}
      </div>
    </details>
  );
}
