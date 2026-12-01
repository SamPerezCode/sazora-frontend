import { Minus, Plus, Trash2 } from "lucide-react";
import { Button } from "../../../components/ui/Button";
import {
  cents,
  money,
  type Order,
  type OrderItem,
} from "../schemas/sales.schema";
import type { SalesResource } from "../hooks/useSales";

export function PreorderProducts({
  order,
  items,
  resource,
  editable,
  blocked,
  compact,
  onEdit,
}: {
  order: Order;
  items: OrderItem[];
  resource: SalesResource;
  editable: boolean;
  blocked: boolean;
  compact: boolean;
  onEdit: () => void;
}) {
  return (
    <>
      <div className="mp-card-line preorder-products-heading">
        <h3>Productos</h3>

        {editable && (
          <Button
            size="sm"
            variant="soft"
            disabled={blocked}
            onClick={onEdit}
          >
            {compact && <Plus size={16} aria-hidden="true" />}
            Agregar producto
          </Button>
        )}
      </div>

      <div className="preorder-products">
        {items.map((item) => {
          const remove = (
            <Button
              size={compact ? "icon" : "sm"}
              variant="soft"
              className={
                compact ? "pending-product-remove" : undefined
              }
              aria-label={"Retirar " + item.productName}
              disabled={blocked}
              onClick={() =>
                void resource.action(
                  "/orders/" + order.id + "/items/" + item.id,
                  "DELETE"
                )
              }
            >
              {compact ? (
                <Trash2 size={17} aria-hidden="true" />
              ) : (
                "Quitar"
              )}
            </Button>
          );

          const quantities = (
            <div className="preorder-quantity">
              <Button
                size="icon"
                variant="soft"
                aria-label={
                  "Quitar una unidad de " + item.productName
                }
                disabled={blocked || item.quantity <= 1}
                onClick={() =>
                  void resource.action(
                    "/orders/" + order.id + "/items/" + item.id,
                    "PATCH",
                    {
                      quantity: item.quantity - 1,
                      notes: item.notes,
                    }
                  )
                }
              >
                {compact ? (
                  <Minus size={13} aria-hidden="true" />
                ) : (
                  "−"
                )}
              </Button>

              {compact && <span>{item.quantity}</span>}

              <Button
                size="icon"
                variant="soft"
                aria-label={
                  "Agregar una unidad de " + item.productName
                }
                disabled={
                  blocked || (compact && item.quantity >= 65_535)
                }
                onClick={() =>
                  void resource.action(
                    "/orders/" + order.id + "/items/" + item.id,
                    "PATCH",
                    {
                      quantity: item.quantity + 1,
                      notes: item.notes,
                    }
                  )
                }
              >
                {compact ? (
                  <Plus size={13} aria-hidden="true" />
                ) : (
                  "+"
                )}
              </Button>

              {!compact && remove}
            </div>
          );

          return (
            <article key={item.id} data-editable={editable}>
              {compact && editable && quantities}

              <span className="preorder-product-name">
                {!compact && item.quantity + " × "}
                {compact && !editable && item.quantity + " × "}
                {item.productName}

                {item.notes && <small>{item.notes}</small>}

                {item.status === "CANCELLED" && (
                  <small>
                    Cancelado
                    {item.cancellationReason
                      ? ": " + item.cancellationReason
                      : ""}
                  </small>
                )}
              </span>

              <strong>{money(cents(item.lineTotal))}</strong>

              {!compact && editable && quantities}
              {compact && editable && remove}
            </article>
          );
        })}

        {!items.length && (
          <p className="mp-empty">
            La orden no tiene productos activos.
          </p>
        )}
      </div>
    </>
  );
}
