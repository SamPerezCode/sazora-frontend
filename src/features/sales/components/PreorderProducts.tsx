import { LockKeyhole, Minus, Plus, Trash2 } from "lucide-react";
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
  const locked = blocked || !editable;

  function change(item: OrderItem, quantity: number) {
    if (locked || quantity < 1 || quantity > 65_535) return;

    void resource.action(
      "/orders/" + order.id + "/items/" + item.id,
      "PATCH",
      {
        quantity,
        notes: item.notes,
      }
    );
  }

  function remove(item: OrderItem) {
    if (locked) return;

    void resource.action(
      "/orders/" + order.id + "/items/" + item.id,
      "DELETE"
    );
  }

  return (
    <>
      <div className="mp-card-line preorder-products-heading">
        <h3>Productos</h3>

        {(editable || compact) && (
          <Button
            size="sm"
            variant="soft"
            disabled={locked}
            onClick={onEdit}
          >
            {compact &&
              (editable ? (
                <Plus size={16} aria-hidden="true" />
              ) : (
                <LockKeyhole size={16} aria-hidden="true" />
              ))}
            Agregar producto
          </Button>
        )}
      </div>

      <div className="preorder-products">
        {items.map((item) => {
          const removeButton = (
            <Button
              size={compact ? "icon" : "sm"}
              variant="soft"
              className={
                compact ? "pending-product-remove" : undefined
              }
              aria-label={"Retirar " + item.productName}
              disabled={locked}
              onClick={() => remove(item)}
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
                disabled={locked || item.quantity <= 1}
                onClick={() => change(item, item.quantity - 1)}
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
                disabled={locked || item.quantity >= 65_535}
                onClick={() => change(item, item.quantity + 1)}
              >
                {compact ? (
                  <Plus size={13} aria-hidden="true" />
                ) : (
                  "+"
                )}
              </Button>

              {!compact && removeButton}
            </div>
          );

          return (
            <article
              key={item.id}
              data-editable={editable}
              data-controls={compact}
            >
              {compact && quantities}

              <span className="preorder-product-name">
                {!compact && item.quantity + " × "}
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
              {compact && removeButton}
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
