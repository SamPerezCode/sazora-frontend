import { useId, useState, type ReactNode } from "react";
import { useMediaQuery } from "../../../hooks/useMediaQuery";
import { useQuickSaleCatalog } from "../hooks/useQuickSaleCatalog";
import {
  Check,
  Minus,
  Pencil,
  Plus,
  ReceiptText,
  Search,
  Send,
  ShoppingBag,
  Trash2,
  MapPin,
  Monitor,
  Printer,
} from "lucide-react";
import { OrderStatusBadge } from "./OrderStatusBadge";
import { useAppShell } from "../../../app/layout/shell-context";
import { hasPermission } from "../../auth/utils/permissions";
import { OrderCustomerForm } from "./OrderCustomerForm";
import { preciseOrderMoney } from "../schemas/sales.schema";

import { QuickSaleCustomerFields } from "./QuickSaleCustomerFields";

import {
  hasQuickSaleDraftContent,
  quickSaleCustomerErrors,
} from "../utils/quick-sale-draft";

import {
  canEditPreorder,
  customerErrors,
  customerFields,
  CHANNELS,
} from "../utils/preorders";

import { OrderPrintPanel } from "../../kitchen-flow/OrderPrintPanel";

import {
  resolveKitchenMode,
  WORKFLOW_LABELS,
} from "../../kitchen-flow/kitchen-flow.schema";

import { Button } from "../../../components/ui/Button";
import { Avatar } from "../../../components/ui/Avatar";

import { BottomSheet } from "../../../components/layout/BottomSheet";

import { resolveFileUrl } from "../../../lib/files";

import { OrderDetailsForm } from "./OrderDetailsForm";

import { cents, money } from "../schemas/sales.schema";
import type { Order, OrderItem } from "../schemas/sales.schema";

import type { SalesData } from "../services/sales.service";
import type { SalesResource } from "../hooks/useSales";

import { OrderCancellationActions } from "./OrderCancellationActions";
import { CancelUnitsDialog } from "./CancelUnitsDialog";

const PREPARATION_LABELS = {
  PENDING: "Pendiente",
  IN_PREPARATION: "En preparación",
  PREPARING: "En preparación",
  READY: "Listo para entregar",
  DELIVERED: "Entregado",
  CANCELLED: "Cancelado",
};

export function OrderWorkspace({
  resource,
  order,
  data,
  onCheckout,
  onSaved,
  quickSale = false,
  summary,
  onBeforeSave,
  quickPayment,
}: {
  resource: SalesResource;
  onCheckout?: () => void;
  onSaved?: () => void;
  onBeforeSave?: () => void;
  quickPayment?: {
    cashSessionId: string;
    ready: boolean;
    message: string;
  };
  quickSale?: boolean;
  summary?: ReactNode;
  order: Pick<
    Order,
    | "serviceType"
    | "restaurantTableId"
    | "customerCount"
    | "notes"
    | "status"
    | "subtotal"
    | "netSubtotal"
    | "taxTotal"
    | "total"
    | "fulfillmentSummary"
    | "items"
    | "kitchenWorkflowMode"
    | "sourceChannel"
    | "customerName"
    | "customerPhone"
    | "customerEmail"
    | "paymentStatus"
  > & {
    id: string | null;
  };
  data: SalesData;
}) {
  const { session } = useAppShell();

  const tableOrder = order.serviceType === "TABLE";
  const pickupOrder = !quickSale && order.serviceType === "TAKEAWAY";
  const tabletLayout = useMediaQuery(
    "(min-width: 48rem) and (max-width: 63.999rem)"
  );
  const quickTabletFooter = quickSale && tabletLayout && !summary;

  const canManage = quickSale
    ? hasPermission(session, "orders.manage")
    : !tableOrder || hasPermission(session, "orders.manage");

  const canCancel = hasPermission(session, "orders.cancel");

  const canDeliverItem =
    !tableOrder || hasPermission(session, "kitchen.tickets.update");

  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [showAccount, setShowAccount] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [confirmDelivery, setConfirmDelivery] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [partialItemId, setPartialItemId] = useState<string | null>(
    null
  );

  const accountId = useId();
  const searchId = useId();

  const needsConfirmation =
    !!order.id && !!resource.confirmationIds[order.id];

  const cancellationPending =
    !!order.id && !!resource.cancellationIds[order.id];

  const awaitingConfirmation =
    !!order.id &&
    order.serviceType === "TABLE" &&
    order.status === "OPEN";

  const hasDelivered = data.tickets.some(
    (ticket) =>
      ticket.orderId === order.id &&
      ticket.items.some(
        (item) => item.preparationStatus === "DELIVERED"
      )
  );

  const blocked =
    resource.busy ||
    (quickSale && resource.loading) ||
    resource.accessLost ||
    resource.uncertain ||
    !!resource.error ||
    needsConfirmation ||
    cancellationPending;

  const prepaid = order.serviceType !== "TABLE";

  const editable =
    !summary &&
    canManage &&
    (prepaid
      ? !order.id || canEditPreorder(order)
      : order.status === "OPEN");

  const canAdd =
    editable ||
    (!prepaid && canManage && order.status === "CONFIRMED");
  const availability = useQuickSaleCatalog(
    canAdd || tableOrder,
    data.location.id,
    blocked,
    tableOrder || quickSale || pickupOrder
  );
  const workflowMode = resolveKitchenMode(
    order,
    resource.kitchenSettings.data?.workflowMode ?? null
  );

  const screenWorkflow = workflowMode === "PRINT_AND_SCREEN";

  const directDelivery =
    canManage &&
    order.status === "CONFIRMED" &&
    order.kitchenWorkflowMode === "PRINT_ONLY";

  const storedDraft = order.id
    ? (resource.drafts[order.id] ?? {})
    : (resource.localDraft?.items ?? {});

  const draft = canAdd ? storedDraft : {};

  const unsentAdditions =
    order.status === "DELIVERED" ? Object.entries(storedDraft) : [];

  const possibleCreatedOrder =
    resource.uncertain && !order.id && order.serviceType === "TABLE"
      ? data.orders.find(
          (entry) =>
            entry.serviceType === "TABLE" &&
            entry.restaurantTableId === order.restaurantTableId
        )
      : undefined;

  const items = order.items.filter(
    (item) => item.status === "ACTIVE"
  );

  const cancelledItems = order.items.filter(
    (item) => item.status === "CANCELLED"
  );

  const catalog = quickSale ? data.catalogProducts : data.products;

  const categories = [
    ...new Map(
      catalog.map((product) => [
        product.categoryId,
        product.categoryName,
      ])
    ).entries(),
  ];

  const normalized = (value: string) =>
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();

  const products = catalog.filter(
    (product) =>
      (!category || category === product.categoryId) &&
      normalized(
        [product.name, product.sku, product.description].join(" ")
      ).includes(normalized(query.trim()))
  );

  const draftEntries = Object.entries(draft);

  const pendingCount = draftEntries.reduce(
    (sum, [, item]) => sum + item.quantity,
    0
  );

  const total =
    cents(order.subtotal) +
    draftEntries.reduce(
      (sum, [, item]) =>
        sum + cents(item.price) * BigInt(item.quantity),
      0n
    );

  const quickQuantities = new Map<string, number>();

  if (quickSale && canAdd) {
    for (const item of items) {
      quickQuantities.set(
        item.productId,
        (quickQuantities.get(item.productId) ?? 0) + item.quantity
      );
    }

    for (const [id, item] of draftEntries) {
      quickQuantities.set(
        id,
        (quickQuantities.get(id) ?? 0) + item.quantity
      );
    }
  }

  function quickQuantityIssue(
    productId: string,
    quantity: number,
    displayCached = false
  ) {
    if (!quickSale || !canAdd) return "";

    if (availability.error) return availability.error;

    if (
      (availability.loading && !displayCached) ||
      !availability.data
    ) {
      return "Consultando disponibilidad.";
    }

    const product = data.products.find((row) => row.id === productId);
    const row = availability.data.find(
      (entry) => entry.productId === productId
    );

    if (!product)
      return "El producto ya no está disponible en el catálogo.";
    if (!row) return "No se pudo verificar este producto.";

    if (!row.isAvailable) {
      return row.unavailableReason === "OUT_OF_STOCK"
        ? "Sin existencias en este punto de venta."
        : "El producto no está disponible.";
    }

    if (row.isInventoryTracked && row.maxOrderQuantity === null) {
      return "No se pudo verificar la cantidad disponible.";
    }

    const maximum = Math.min(65_535, row.maxOrderQuantity ?? 65_535);

    if (!Number.isSafeInteger(quantity) || quantity < 1) {
      return "La cantidad debe ser un entero mayor que cero.";
    }

    return quantity > maximum
      ? `Máximo disponible para esta cuenta: ${maximum} unidades.`
      : "";
  }

  function tableStock(productId: string) {
    const product = data.products.find(
      (entry) => entry.id === productId
    );

    if (product?.isAvailable === false) {
      return {
        available: false,
        label: "No disponible",
        maximum: 0,
      };
    }

    if (availability.error) {
      return {
        available: false,
        label: "Sin verificar",
        maximum: 0,
      };
    }

    if (!availability.data) {
      return {
        available: false,
        label: availability.loading
          ? "Consultando…"
          : "Sin verificar",
        maximum: 0,
      };
    }

    const row = availability.data.find(
      (entry) => entry.productId === productId
    );

    if (!row) {
      return {
        available: false,
        label: "Sin verificar",
        maximum: 0,
      };
    }

    if (
      row.unavailableReason === "OUT_OF_STOCK" ||
      row.maxOrderQuantity === 0
    ) {
      return {
        available: false,
        label: "Agotado",
        maximum: 0,
      };
    }

    if (!row.isAvailable) {
      return {
        available: false,
        label: "No disponible",
        maximum: 0,
      };
    }

    if (row.isInventoryTracked && row.maxOrderQuantity === null) {
      return {
        available: false,
        label: "Sin verificar",
        maximum: 0,
      };
    }

    return {
      available: true,
      label: "Disponible",
      maximum: Math.min(65_535, row.maxOrderQuantity ?? 65_535),
    };
  }

  function canIncrease(productId: string) {
    if (!quickSale) {
      const stock = tableStock(productId);
      const savedQuantity = prepaid
        ? items
            .filter((item) => item.productId === productId)
            .reduce((sum, item) => sum + item.quantity, 0)
        : 0;
      const nextQuantity =
        savedQuantity + (draft[productId]?.quantity ?? 0) + 1;

      return stock.available && nextQuantity <= stock.maximum;
    }

    if (!draft[productId] && draftEntries.length >= 50) {
      return false;
    }

    return !quickQuantityIssue(
      productId,
      (quickQuantities.get(productId) ?? 0) + 1
    );
  }

  const quickDraftIssues =
    quickSale &&
    canAdd &&
    !availability.loading &&
    !availability.error &&
    availability.data
      ? [...quickQuantities].flatMap(([id, quantity]) => {
          const issue = quickQuantityIssue(id, quantity);
          const name =
            catalog.find((product) => product.id === id)?.name ??
            items.find((item) => item.productId === id)
              ?.productName ??
            draft[id]?.name ??
            "Producto";

          return issue ? [`${name}: ${issue}`] : [];
        })
      : [];

  const quickCustomerErrors = quickSale
    ? quickSaleCustomerErrors(order)
    : {};

  const quickNotesInvalid =
    quickSale &&
    draftEntries.some(([, item]) => item.notes.trim().length > 500);

  const invalidDraft = quickSale
    ? canAdd &&
      (availability.loading ||
        !!availability.error ||
        !availability.data ||
        quickDraftIssues.length > 0 ||
        Object.keys(quickCustomerErrors).length > 0 ||
        quickNotesInvalid)
    : draftEntries.some(([id, item]) => {
        if (!data.products.some((product) => product.id === id))
          return true;
        if (!prepaid) return false;
        const stock = tableStock(id);
        const savedQuantity = items
          .filter((row) => row.productId === id)
          .reduce((sum, row) => sum + row.quantity, 0);
        return (
          availability.loading ||
          !!availability.error ||
          !stock.available ||
          savedQuantity + item.quantity > stock.maximum
        );
      });

  const ticketItems = new Map(
    data.tickets
      .filter((ticket) => ticket.orderId === order.id)
      .flatMap((ticket) =>
        ticket.items.map(
          (item) =>
            [
              item.orderItemId,
              { ...item, ticketId: ticket.id },
            ] as const
        )
      )
  );

  const freeTables = data.tables.filter(
    (table) =>
      table.id === order.restaurantTableId ||
      (table.isActive &&
        !data.orders.some(
          (other) => other.restaurantTableId === table.id
        ))
  );

  function removeDraftItem(productId: string) {
    if (blocked || !canAdd) return;

    const next = { ...draft };

    delete next[productId];

    resource.setDraft(order.id, next);
  }

  function changeQuantity(productId: string, delta: number) {
    if (blocked || !canAdd) return;
    if (delta > 0 && !canIncrease(productId)) {
      return;
    }
    const next = { ...draft };

    const product = data.products.find(
      (entry) => entry.id === productId
    );

    const previous = next[productId];
    const quantity = (previous?.quantity ?? 0) + delta;

    if (quantity <= 0) {
      delete next[productId];
    } else if (previous || product) {
      next[productId] = {
        quantity,
        notes: previous?.notes ?? "",
        name: previous?.name ?? product!.name,
        price: previous?.price ?? product!.currentPrice,
      };
    }

    resource.setDraft(order.id, next);
  }

  const orderFooter = !summary ? (
    <footer className="sales-order-footer">
      {quickSale && (
        <details className="quick-payment-total">
          <summary>
            <span className="quick-payment-total-label">
              {pendingCount || !order.id ? "Total estimado" : "Total"}

              <span className="quick-payment-total-hint">
                {" · "}
                <span className="quick-payment-show">
                  ver desglose
                </span>
                <span className="quick-payment-hide">
                  ocultar desglose
                </span>
              </span>
            </span>

            <strong>
              {order.total && !pendingCount
                ? money(cents(order.total))
                : money(total)}
            </strong>
          </summary>

          <div className="quick-payment-breakdown">
            <dl>
              <div>
                <dt>Subtotal neto</dt>
                <dd>
                  {order.id && !pendingCount && order.netSubtotal
                    ? preciseOrderMoney(order.netSubtotal)
                    : "Al guardar la orden"}
                </dd>
              </div>

              <div>
                <dt>Impuestos</dt>
                <dd>
                  {order.id && !pendingCount && order.taxTotal
                    ? preciseOrderMoney(order.taxTotal)
                    : "Al guardar la orden"}
                </dd>
              </div>
            </dl>

            {(!order.id || pendingCount > 0) && (
              <p>
                Los importes definitivos se confirman al guardar la
                orden.
              </p>
            )}
          </div>
        </details>
      )}

      {!quickSale && (
        <div className="sales-total">
          <div>
            <span>
              {tableOrder
                ? pendingCount || !order.id
                  ? "Total estimado"
                  : "Total"
                : pendingCount
                  ? "Subtotal estimado"
                  : "Subtotal"}
              {" · "}
              {items.reduce((sum, item) => sum + item.quantity, 0) +
                pendingCount}
              {" unidades"}
            </span>

            <strong>
              {tableOrder && order.total && !pendingCount
                ? money(cents(order.total))
                : money(total)}
            </strong>
          </div>

          {!tableOrder && canAdd && pendingCount > 0 && (
            <small>{pendingCount} por enviar</small>
          )}
        </div>
      )}

      {invalidDraft && !quickSale && (
        <p role="alert">
          Revisa la disponibilidad y las cantidades del borrador.
          Puedes actualizar el catálogo, reducir o retirar productos
          antes de guardar.
        </p>
      )}

      {quickSale && quickDraftIssues.length > 0 && (
        <div role="alert" className="text-sm text-danger">
          <p>Revisa la cuenta antes de continuar:</p>

          <ul className="list-disc pl-5">
            {quickDraftIssues.map((issue, index) => (
              <li key={index}>{issue}</li>
            ))}
          </ul>
        </div>
      )}

      {quickSale &&
        canAdd &&
        (Object.keys(quickCustomerErrors).length > 0 ||
          quickNotesInvalid) && (
          <div role="alert" className="text-sm text-danger">
            <p>Revisa los datos antes de continuar:</p>

            <ul className="list-disc pl-5">
              {Object.entries(quickCustomerErrors).map(
                ([field, message]) => (
                  <li key={field}>{message}</li>
                )
              )}

              {quickNotesInvalid && (
                <li>
                  Las notas de cada producto admiten máximo 500
                  caracteres.
                </li>
              )}
            </ul>
          </div>
        )}

      {!quickSale && !tableOrder && pendingCount > 0 && (
        <p className="sales-price-note">
          El servidor confirma los precios al enviar.
        </p>
      )}

      {quickSale && canAdd && !quickPayment?.ready && (
        <p role="status" className="text-sm text-muted">
          {quickPayment?.message ||
            "Verifica caja y turno antes de continuar."}
        </p>
      )}

      <div className="sales-footer-actions">
        {tableOrder && (
          <OrderCancellationActions
            resource={resource}
            orderId={order.id}
            status={order.status}
            pendingCount={pendingCount}
            hasDelivered={hasDelivered}
            paymentStatus={order.paymentStatus}
          />
        )}
        {directDelivery && (
          <Button
            size="sm"
            variant="soft"
            disabled={blocked || pendingCount > 0}
            onClick={() => setConfirmDelivery(true)}
          >
            <Check size={16} aria-hidden="true" />
            Marcar pedido como entregado
          </Button>
        )}

        {canAdd ? (
          (prepaid || !order.id || pendingCount > 0) && (
            <Button
              size="sm"
              className="sales-primary"
              loading={resource.sending}
              loadingText="Enviando…"
              disabled={
                blocked ||
                invalidDraft ||
                (quickSale && !quickPayment?.ready) ||
                (!pendingCount && !items.length)
              }
              onClick={async () => {
                if (
                  blocked ||
                  invalidDraft ||
                  (quickSale && !quickPayment?.ready)
                ) {
                  return;
                }

                if (
                  prepaid &&
                  Object.keys(customerErrors(order)).length
                ) {
                  setShowDetails(true);
                  return;
                }

                onBeforeSave?.();

                if (
                  await resource.send(
                    quickSale
                      ? quickPayment?.cashSessionId
                      : undefined
                  )
                ) {
                  onSaved?.();
                }
              }}
            >
              <Send size={16} />

              {quickSale
                ? "Continuar al pago"
                : prepaid
                  ? "Guardar pedido"
                  : order.status === "CONFIRMED"
                    ? "Enviar adiciones"
                    : "Enviar pedido"}
            </Button>
          )
        ) : order.status === "DELIVERED" && onCheckout ? (
          <Button
            size="sm"
            disabled={blocked || unsentAdditions.length > 0}
            onClick={onCheckout}
          >
            <Check size={16} />
            Cobrar y cerrar cuenta
          </Button>
        ) : null}
      </div>

      {!tableOrder &&
        (!prepaid ||
          !order.id ||
          ["PENDING", "REFUNDED"].includes(
            order.paymentStatus ?? ""
          )) && (
          <OrderCancellationActions
            resource={resource}
            orderId={order.id}
            status={order.status}
            pendingCount={pendingCount}
            hasDelivered={hasDelivered}
            paymentStatus={order.paymentStatus}
          />
        )}
      {!tableOrder && order.status === "DELIVERED" && (
        <p className="sales-price-note">
          Registra el pago para cerrar la cuenta.
        </p>
      )}
    </footer>
  ) : null;

  return (
    <div
      className={`sales-order-body${tableOrder ? " sales-table-order sales-compact-order" : ""}${pickupOrder ? " sales-pickup-order sales-compact-order" : ""}`}
      data-prepaid-catalog={prepaid && !quickSale}
    >
      {confirmDelivery && directDelivery && (
        <BottomSheet
          id={accountId + "-deliver"}
          open
          variant="modal"
          title="¿Marcar esta orden como entregada?"
          busy={resource.busy}
          onClose={() => setConfirmDelivery(false)}
        >
          <div className="mp-dialog-content">
            <p>
              Se marcarán como entregados todos los productos activos
              de la orden.
            </p>

            <div className="sales-form-actions">
              <Button
                variant="secondary"
                data-dialog-initial-focus
                disabled={resource.busy}
                onClick={() => setConfirmDelivery(false)}
              >
                Volver
              </Button>

              <Button
                disabled={blocked || pendingCount > 0}
                loading={resource.busy}
                onClick={async () => {
                  const delivered = await resource.deliver();
                  if (delivered) setConfirmDelivery(false);
                }}
              >
                Marcar entregada
              </Button>
            </div>
          </div>
        </BottomSheet>
      )}

      {showDetails && editable && (
        <BottomSheet
          id={`${accountId}-details`}
          open
          variant="modal"
          title={prepaid ? "Datos del cliente" : "Datos de la cuenta"}
          className="mp-dialog mp-account-details-dialog"
          busy={resource.busy}
          onClose={() => setShowDetails(false)}
        >
          <div className="sales-details">
            <p>
              {data.location.name} · {data.location.code}
            </p>

            {prepaid ? (
              <OrderCustomerForm
                initial={order}
                existing={!!order.id}
                channels={
                  quickSale ? ["IN_PERSON"] : ["WHATSAPP", "PHONE"]
                }
                busy={blocked}
                onCancel={() => setShowDetails(false)}
                onSave={async (input) => {
                  const ok = order.id
                    ? await resource.action(
                        `/orders/${order.id}`,
                        "PATCH",
                        customerFields(input)
                      )
                    : resource.updateLocal(input);

                  if (ok) {
                    setShowDetails(false);
                  }

                  return ok;
                }}
              />
            ) : (
              <OrderDetailsForm
                initial={order}
                tables={
                  order.id
                    ? freeTables
                    : freeTables.filter(
                        (table) =>
                          table.id === order.restaurantTableId
                      )
                }
                busy={blocked}
                onCancel={() => setShowDetails(false)}
                onSave={async (input) => {
                  const ok = order.id
                    ? await resource.action(
                        `/orders/${order.id}`,
                        "PATCH",
                        input
                      )
                    : resource.updateLocal(input);

                  if (ok) {
                    setShowDetails(false);
                  }

                  return ok;
                }}
              />
            )}
          </div>
        </BottomSheet>
      )}

      {partialItemId && order.id && (
        <CancelUnitsDialog
          key={partialItemId}
          resource={resource}
          orderId={order.id}
          item={order.items.find((item) => item.id === partialItemId)}
          preparationStatus={
            ticketItems.get(partialItemId)?.preparationStatus
          }
          onClose={() => setPartialItemId(null)}
        />
      )}
      {!quickSale && (
        <div className="sales-order-meta sales-account-context">
          <div className="sales-account-context-location">
            <MapPin size={16} aria-hidden="true" />

            <span>
              Punto de venta:{" "}
              <strong>
                {data.location.name} · {data.location.code}
              </strong>
            </span>
          </div>

          <div className="sales-account-context-status">
            <strong>
              {order.id ? `Orden #${order.id}` : "Borrador"}
            </strong>

            <OrderStatusBadge status={order.status} />

            {workflowMode && (
              <span className="kf-workflow-badge">
                {screenWorkflow ? (
                  <Monitor size={15} aria-hidden="true" />
                ) : (
                  <Printer size={15} aria-hidden="true" />
                )}

                {screenWorkflow
                  ? "Seguimiento en cocina"
                  : WORKFLOW_LABELS[workflowMode]}

                {editable && <span> · al enviar</span>}
              </span>
            )}

            {!!order.customerCount && (
              <span>{order.customerCount} personas</span>
            )}
          </div>

          {editable && (
            <button
              type="button"
              className="sales-link"
              disabled={blocked}
              onClick={() => setShowDetails(!showDetails)}
            >
              <Pencil size={16} aria-hidden="true" />

              {showDetails
                ? "Volver al catálogo"
                : prepaid
                  ? "Datos del cliente"
                  : "Datos de la cuenta"}
            </button>
          )}
        </div>
      )}

      <div
        className="sales-mobile-tabs"
        role="group"
        aria-label="Vista de la cuenta"
      >
        <button
          type="button"
          aria-pressed={!showAccount}
          aria-controls={accountId + "-catalog"}
          onClick={() => setShowAccount(false)}
        >
          Catálogo
        </button>

        <button
          type="button"
          aria-pressed={showAccount}
          aria-controls={accountId}
          onClick={() => setShowAccount(true)}
        >
          Cuenta
          {pendingCount > 0
            ? " · " + pendingCount + " por enviar"
            : ""}
        </button>
      </div>

      <div className="sales-workspace-content">
        {!quickSale && order.notes && (
          <p className="sales-account-notes">{order.notes}</p>
        )}

        {data.ticketsError && (
          <div className="mp-warning" role="alert">
            {data.ticketsError}

            <Button
              size="sm"
              variant="secondary"
              disabled={resource.busy}
              onClick={resource.retry}
            >
              Actualizar cuenta
            </Button>
          </div>
        )}

        {(resource.notice ||
          resource.error ||
          resource.uncertain ||
          awaitingConfirmation ||
          needsConfirmation ||
          cancellationPending) && (
          <div className="sales-order-notice" role="status">
            <p>
              {resource.notice ||
                resource.error ||
                "La orden está guardada y pendiente de confirmación."}
            </p>

            {(awaitingConfirmation || needsConfirmation) &&
              !cancellationPending && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={
                    resource.busy ||
                    resource.uncertain ||
                    pendingCount > 0
                  }
                  onClick={() => void resource.retryConfirmation()}
                >
                  Reintentar confirmación
                </Button>
              )}

            {cancellationPending && (
              <Button
                size="sm"
                variant="secondary"
                disabled={resource.busy}
                onClick={() => void resource.verifyCancellation()}
              >
                Verificar cancelación
              </Button>
            )}

            {resource.uncertain ? (
              <>
                {!order.id && (
                  <>
                    <p>
                      Revisa las cuentas activas antes de volver a
                      enviar.
                      {possibleCreatedOrder
                        ? ` Hay una orden #${possibleCreatedOrder.id} en esta mesa; comprueba si corresponde a este pedido.`
                        : ""}
                    </p>

                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={resource.busy}
                      onClick={() => resource.select(null)}
                    >
                      Ver cuentas activas sin reenviar
                    </Button>
                  </>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={resource.busy}
                  onClick={resource.retry}
                >
                  Actualizar cuentas para revisar
                </Button>

                <Button
                  size="sm"
                  variant="secondary"
                  disabled={resource.busy}
                  onClick={() => void resource.reconcile()}
                >
                  {resource.needsWriteVerification
                    ? "Verificar operación"
                    : "Ya revisé las cuentas: habilitar acciones"}
                </Button>

                {resource.uncertainAdditions && (
                  <div className="sales-form-actions">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={resource.busy}
                      onClick={() =>
                        void resource.reconcile("applied")
                      }
                    >
                      Ya aparecen guardadas: descartar copia local
                    </Button>

                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={resource.busy}
                      onClick={() =>
                        void resource.reconcile("not-applied")
                      }
                    >
                      Verifiqué que faltan: conservar para reintentar
                    </Button>
                  </div>
                )}
              </>
            ) : (
              resource.error && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={resource.busy}
                  onClick={resource.retry}
                >
                  Actualizar cuenta
                </Button>
              )
            )}
          </div>
        )}

        <div
          className="sales-order-layout"
          data-account={showAccount}
          data-readonly={!canAdd}
        >
          <section
            id={accountId + "-catalog"}
            className="sales-catalog"
            aria-label="Catálogo"
          >
            {" "}
            <div className="sales-catalog-tools">
              <label className="sales-search" htmlFor={searchId}>
                <Search size={17} aria-hidden="true" />

                <span className="sr-only">Buscar plato o bebida</span>

                <input
                  id={searchId}
                  type="search"
                  placeholder="Buscar plato o bebida"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>

              {quickSale && query.length > 0 && (
                <Button
                  size="sm"
                  variant="soft"
                  onClick={() => setQuery("")}
                >
                  Limpiar búsqueda
                </Button>
              )}

              <div
                className="sales-chips"
                aria-label="Filtrar por categoría"
              >
                <button
                  type="button"
                  aria-pressed={!category}
                  onClick={() => setCategory("")}
                >
                  Todo
                </button>

                {categories.map(([id, name]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={category === id}
                    onClick={() => setCategory(id)}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
            {canAdd &&
              (quickSale || pickupOrder) &&
              (availability.loading || availability.error) && (
                <div className="quick-availability-feedback">
                  {availability.error ? (
                    <div role="alert">
                      <p>
                        {availability.error} Conservamos tu cuenta.
                      </p>
                      <Button
                        size="sm"
                        variant="soft"
                        disabled={blocked || availability.loading}
                        onClick={availability.reload}
                      >
                        Reintentar
                      </Button>
                    </div>
                  ) : (
                    <p role="status">Actualizando disponibilidad…</p>
                  )}
                </div>
              )}
            {canAdd && prepaid && !quickSale && !pickupOrder && (
              <div className="quick-catalog-status px-3 pb-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <p role="status">
                    {availability.loading
                      ? "Consultando disponibilidad del punto de venta…"
                      : "La disponibilidad se verifica antes de guardar."}
                  </p>

                  <Button
                    size="sm"
                    variant="soft"
                    disabled={blocked || availability.loading}
                    onClick={availability.reload}
                  >
                    Actualizar disponibilidad
                  </Button>
                </div>
                {availability.error && (
                  <p role="alert" className="mt-2 text-danger">
                    {availability.error} Conservamos tu cuenta. Puedes
                    reducir o quitar productos; actualiza para
                    continuar.
                  </p>
                )}
              </div>
            )}
            <div className="sales-product-grid">
              {!products.length &&
                (quickSale ? (
                  <div className="mp-empty">
                    <Search size={24} aria-hidden="true" />
                    <strong>No encontramos productos</strong>
                    <p>Prueba otra búsqueda o categoría.</p>

                    <div className="flex flex-wrap justify-center gap-2">
                      {query.length > 0 && (
                        <Button
                          size="sm"
                          variant="soft"
                          onClick={() => setQuery("")}
                        >
                          Limpiar búsqueda
                        </Button>
                      )}

                      {category && (
                        <Button
                          size="sm"
                          variant="soft"
                          onClick={() => setCategory("")}
                        >
                          Ver todas las categorías
                        </Button>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="sales-muted">
                    No hay productos disponibles con ese filtro.
                  </p>
                ))}

              {products.map((product) => (
                <article
                  key={product.id}
                  className="sales-product"
                  data-selected={!!draft[product.id]}
                  data-unavailable={
                    !quickSale
                      ? !tableStock(product.id).available
                      : !product.isAvailable ||
                        (quickSale &&
                          canAdd &&
                          !!quickQuantityIssue(product.id, 1, true))
                  }
                >
                  <Avatar
                    name={product.name}
                    src={resolveFileUrl(product.imageUrl)}
                    size="md"
                  />
                  <div
                    className="sales-product-content"
                    title={
                      !quickSale
                        ? product.description || undefined
                        : undefined
                    }
                  >
                    <h3>{product.name}</h3>
                    {!quickSale && <p>{product.description}</p>}
                    {(tableOrder || pickupOrder) && (
                      <small className="table-product-status">
                        {tableStock(product.id).label}
                      </small>
                    )}
                    {quickSale && (
                      <small>
                        {product.isAvailable &&
                        (!canAdd ||
                          !quickQuantityIssue(product.id, 1, true))
                          ? "Disponible"
                          : "No disponible"}
                      </small>
                    )}
                    <div className="sales-product-bottom">
                      <strong>
                        {money(cents(product.currentPrice))}

                        {!quickSale && (
                          <small className="table-product-availability">
                            {tableStock(product.id).label}
                          </small>
                        )}
                      </strong>

                      {canAdd && (
                        <div className="sales-quantity">
                          {!!draft[product.id] && (
                            <>
                              <button
                                type="button"
                                className="sales-icon"
                                disabled={blocked}
                                aria-label={`Quitar uno de ${product.name} del borrador`}
                                onClick={() =>
                                  changeQuantity(product.id, -1)
                                }
                              >
                                <Minus size={15} />
                              </button>

                              <span aria-label="Cantidad por enviar">
                                {draft[product.id].quantity}
                              </span>
                            </>
                          )}

                          <button
                            type="button"
                            className="sales-icon sales-add"
                            disabled={
                              blocked ||
                              !product.isAvailable ||
                              !canIncrease(product.id)
                            }
                            aria-label={`Agregar ${product.name}`}
                            onClick={() =>
                              changeQuantity(product.id, 1)
                            }
                          >
                            <Plus size={17} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
          <aside
            id={accountId}
            className="sales-current"
            data-summary={summary != null ? "true" : undefined}
            aria-label="Cuenta actual"
          >
            <h3>
              <ReceiptText size={18} />

              {order.status === "DELIVERED"
                ? "Resumen de la cuenta"
                : "Cuenta actual"}

              {order.status === "CONFIRMED" && (
                <small className="kf-workflow-badge">
                  {screenWorkflow
                    ? "Seguimiento en cocina"
                    : workflowMode === "PRINT_ONLY"
                      ? "Solo comandas impresas"
                      : "Modo no disponible"}
                </small>
              )}

              <span>
                {items.reduce((sum, item) => sum + item.quantity, 0) +
                  pendingCount}{" "}
                unidades
              </span>
            </h3>

            {quickSale && (
              <div className="quick-order-state">
                <strong>
                  {order.id
                    ? `Orden #${order.id}`
                    : "Armando la venta"}
                </strong>

                <OrderStatusBadge status={order.status} />

                {workflowMode && (
                  <small>{WORKFLOW_LABELS[workflowMode]}</small>
                )}
              </div>
            )}

            {summary ?? (
              <div className="sales-lines">
                {unsentAdditions.length > 0 && (
                  <div className="sales-order-notice" role="status">
                    <p>
                      Esta cuenta está por cerrar, pero conserva
                      adiciones locales sin enviar. No están incluidas
                      en el subtotal. Revísalas y descártalas antes de
                      cerrar.
                    </p>

                    <ul>
                      {unsentAdditions.map(([id, item]) => (
                        <li key={id}>
                          {item.quantity} × {item.name}
                          {item.notes ? ` · ${item.notes}` : ""}
                        </li>
                      ))}
                    </ul>

                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={blocked}
                      onClick={() => {
                        if (order.id) {
                          resource.discardAdditions(order.id);
                        }
                      }}
                    >
                      <Trash2
                        size={15}
                        aria-hidden="true"
                        className="text-[#ae483c] dark:text-[#efa38f]"
                      />
                      Descartar adiciones sin enviar
                    </Button>
                  </div>
                )}

                {!items.length && !pendingCount && (
                  <div className="mp-empty">
                    <ShoppingBag size={28} />
                    <strong>La cuenta está vacía</strong>
                    <p>Agrega productos para comenzar.</p>
                  </div>
                )}

                {order.status === "CONFIRMED" && items.length > 0 && (
                  <h4 className="sales-eyebrow">
                    Productos confirmados
                  </h4>
                )}

                {items.map((item) => {
                  const ticket = ticketItems.get(item.id);

                  return (
                    <article key={item.id} className="sales-line">
                      <strong>{item.productName}</strong>

                      <p>
                        {item.quantity} ×{" "}
                        {money(cents(item.unitPrice))}
                        {" · "}
                        {money(cents(item.lineTotal))}
                      </p>

                      {item.notes && <p>{item.notes}</p>}

                      {(order.status === "OPEN" ||
                        screenWorkflow) && (
                        <span className="sales-line-status">
                          {order.status === "OPEN"
                            ? "Sin enviar"
                            : ticket
                              ? PREPARATION_LABELS[
                                  ticket.preparationStatus
                                ]
                              : "Preparación no disponible"}
                        </span>
                      )}

                      <div className="sales-line-actions">
                        {editable && (
                          <>
                            <button
                              type="button"
                              className="sales-icon"
                              disabled={blocked}
                              aria-label={`Editar ${item.productName}`}
                              onClick={() =>
                                setEditing(
                                  editing === item.id ? null : item.id
                                )
                              }
                            >
                              <Pencil size={15} />
                            </button>

                            <button
                              type="button"
                              className="sales-link sales-remove-product"
                              disabled={blocked}
                              aria-label={`Retirar ${item.productName}`}
                              onClick={() =>
                                void resource.action(
                                  `/orders/${order.id}/items/${item.id}`,
                                  "DELETE"
                                )
                              }
                            >
                              <Trash2 size={15} aria-hidden="true" />
                              Quitar
                            </button>
                          </>
                        )}

                        {!prepaid &&
                          canCancel &&
                          order.status === "CONFIRMED" &&
                          item.status === "ACTIVE" &&
                          ticket &&
                          [
                            "PENDING",
                            "PREPARING",
                            "IN_PREPARATION",
                            "READY",
                          ].includes(ticket.preparationStatus) && (
                            <>
                              {item.quantity > 1 && (
                                <button
                                  type="button"
                                  className="sales-link sales-remove-product"
                                  disabled={blocked}
                                  onClick={() => {
                                    resource.clearNotice();
                                    setEditing(null);
                                    setPartialItemId(item.id);
                                  }}
                                >
                                  <Minus
                                    size={15}
                                    aria-hidden="true"
                                  />
                                  Cancelar unidades
                                </button>
                              )}

                              <button
                                type="button"
                                className="sales-link"
                                disabled={blocked}
                                onClick={() =>
                                  setEditing(
                                    editing === item.id
                                      ? null
                                      : item.id
                                  )
                                }
                              >
                                <Trash2
                                  size={15}
                                  aria-hidden="true"
                                />
                                Cancelar producto completo
                              </button>
                            </>
                          )}

                        {screenWorkflow &&
                          canDeliverItem &&
                          ticket?.preparationStatus === "READY" && (
                            <Button
                              size="sm"
                              disabled={blocked}
                              onClick={() =>
                                void resource.action(
                                  `/kitchen-tickets/${ticket.ticketId}/items/${ticket.id}/status`,
                                  "PATCH",
                                  { status: "DELIVERED" }
                                )
                              }
                            >
                              <Check size={15} />
                              Entregar
                            </Button>
                          )}
                      </div>

                      {editing === item.id &&
                        (canAdd ||
                          (tableOrder &&
                            canCancel &&
                            order.status === "CONFIRMED")) && (
                          <BottomSheet
                            id={accountId + "-item-" + item.id}
                            open
                            variant="modal"
                            title={
                              editable
                                ? "Editar producto"
                                : "Cancelar producto"
                            }
                            className="app-confirm-dialog"
                            busy={resource.busy}
                            onClose={() => setEditing(null)}
                          >
                            <div className="mp-dialog-content">
                              <ItemEditor
                                key={`${item.id}:${order.status}`}
                                item={item}
                                cancel={!editable}
                                busy={blocked}
                                onClose={() => setEditing(null)}
                                onSave={async (body) => {
                                  const ok = await resource.action(
                                    `/orders/${order.id}/items/${item.id}${
                                      editable ? "" : "/cancel"
                                    }`,
                                    editable ? "PATCH" : "POST",
                                    body
                                  );

                                  if (ok) {
                                    setEditing(null);
                                  }
                                }}
                              />
                            </div>
                          </BottomSheet>
                        )}
                    </article>
                  );
                })}

                {canAdd && pendingCount > 0 && (
                  <h4 className="sales-eyebrow">
                    Productos por enviar
                  </h4>
                )}

                {draftEntries.map(([id, item]) => (
                  <article
                    key={id}
                    className="sales-line sales-draft-line"
                  >
                    <div className="sales-line-heading">
                      <strong>{item.name}</strong>

                      <button
                        type="button"
                        className="sales-link sales-remove-product"
                        disabled={blocked || !canAdd}
                        aria-label={`Quitar ${item.name} del carrito`}
                        onClick={() => removeDraftItem(id)}
                      >
                        <Trash2 size={15} aria-hidden="true" />
                        Quitar
                      </button>
                    </div>

                    <p>
                      {item.quantity} × {money(cents(item.price))}
                    </p>

                    <label className="sales-label">
                      Nota del producto
                      <input
                        value={item.notes}
                        placeholder="Ej. Sin cebolla"
                        disabled={blocked}
                        onChange={(event) =>
                          resource.setDraft(order.id, {
                            ...draft,
                            [id]: {
                              ...item,
                              notes: event.target.value,
                            },
                          })
                        }
                      />
                    </label>

                    <div className="sales-quantity">
                      <button
                        type="button"
                        className="sales-icon"
                        disabled={blocked}
                        aria-label={`Quitar uno de ${item.name}`}
                        onClick={() => changeQuantity(id, -1)}
                      >
                        <Minus size={15} aria-hidden="true" />
                      </button>

                      <span>{item.quantity}</span>

                      <button
                        type="button"
                        className="sales-icon"
                        disabled={
                          blocked || !canAdd || !canIncrease(id)
                        }
                        aria-label={`Agregar uno de ${item.name}`}
                        onClick={() => changeQuantity(id, 1)}
                      >
                        <Plus size={15} aria-hidden="true" />
                      </button>
                    </div>
                  </article>
                ))}

                {cancelledItems.length > 0 && (
                  <details className="sales-cancelled">
                    <summary>
                      Productos cancelados
                      <span className="sales-cancelled-count">
                        {cancelledItems.reduce(
                          (sum, item) => sum + item.quantity,
                          0
                        )}
                      </span>
                    </summary>

                    <p className="sales-cancelled-help">
                      Estos productos no se incluyen en el subtotal.
                    </p>

                    {cancelledItems.map((item) => (
                      <article
                        key={item.id}
                        className="sales-cancelled-item"
                      >
                        <strong>
                          {item.quantity} × {item.productName}
                        </strong>

                        <p>
                          Motivo:{" "}
                          {item.cancellationReason ||
                            "Sin motivo registrado."}
                        </p>
                      </article>
                    ))}
                  </details>
                )}

                {quickSale && !order.id && editable && (
                  <QuickSaleCustomerFields
                    value={order}
                    visible={pendingCount > 0 || items.length > 0}
                    disabled={
                      resource.busy ||
                      resource.uncertain ||
                      resource.accessLost ||
                      !!resource.error
                    }
                    dirty={
                      !!resource.localDraft &&
                      hasQuickSaleDraftContent(resource.localDraft)
                    }
                    busy={resource.busy || resource.uncertain}
                    onDiscard={resource.discardLocal}
                    onChange={(patch) => {
                      if (
                        resource.busy ||
                        resource.uncertain ||
                        resource.accessLost ||
                        resource.error ||
                        !editable ||
                        order.id
                      )
                        return;

                      resource.updateLocal({
                        serviceType: order.serviceType,
                        restaurantTableId: order.restaurantTableId,
                        customerCount: order.customerCount,
                        sourceChannel:
                          order.sourceChannel ?? "IN_PERSON",
                        customerName: order.customerName ?? null,
                        customerPhone: order.customerPhone ?? null,
                        customerEmail: order.customerEmail ?? null,
                        notes: order.notes,
                        ...patch,
                      });
                    }}
                  />
                )}

                {prepaid && !(quickSale && !order.id && editable) && (
                  <details
                    className="quick-disclosure"
                    open={!quickSale}
                  >
                    <summary>
                      Cliente y notas ·{" "}
                      {order.customerName?.trim() ||
                        "Cliente ocasional"}
                    </summary>

                    <section className="preorder-customer">
                      <small>CLIENTE</small>

                      <strong>
                        {order.customerName?.trim() ||
                          "Cliente ocasional"}
                      </strong>

                      {order.customerPhone && (
                        <p>{order.customerPhone}</p>
                      )}

                      <p>
                        Origen:{" "}
                        {order.sourceChannel
                          ? CHANNELS[order.sourceChannel]
                          : "Presencial"}
                      </p>

                      {order.customerEmail && (
                        <p>{order.customerEmail}</p>
                      )}

                      {quickSale && editable && (
                        <Button
                          variant="soft"
                          size="sm"
                          disabled={blocked}
                          onClick={() => setShowDetails(true)}
                        >
                          Editar cliente y notas
                        </Button>
                      )}

                      {quickSale && order.notes && (
                        <p>{order.notes}</p>
                      )}
                    </section>
                  </details>
                )}

                {order.id && order.status !== "OPEN" && (
                  <OrderPrintPanel
                    orderId={order.id}
                    printing={resource.printing}
                    disabled={blocked}
                    pdfEnabled={
                      tableOrder ||
                      quickSale ||
                      order.sourceChannel === "PUBLIC_MENU"
                    }
                    agentCopies={
                      order.sourceChannel === "PUBLIC_MENU"
                    }
                    scope={{
                      businessId: session.business.id,
                      location: data.location,
                    }}
                  />
                )}
              </div>
            )}

            {quickSale && !quickTabletFooter && orderFooter}
          </aside>
        </div>
      </div>

      {quickSale && summary && !showAccount && (
        <div className="quick-mobile-total">
          <strong>
            Total{" "}
            {order.total
              ? money(cents(order.total))
              : "por consultar"}
          </strong>

          <Button size="sm" onClick={() => setShowAccount(true)}>
            Ver cuenta y acciones
          </Button>
        </div>
      )}

      {quickSale && !summary && !showAccount && (
        <div className="quick-mobile-total">
          <strong>
            {order.id && order.total && !pendingCount
              ? "Total " + money(cents(order.total))
              : "Estimado " + money(total)}
          </strong>

          <Button size="sm" onClick={() => setShowAccount(true)}>
            Ver cuenta y continuar
          </Button>
        </div>
      )}

      {!quickSale && orderFooter}
      {quickTabletFooter && orderFooter}
    </div>
  );
}

function ItemEditor({
  item,
  cancel,
  busy,
  onClose,
  onSave,
}: {
  item: OrderItem;
  cancel: boolean;
  busy: boolean;
  onClose: () => void;
  onSave: (body: unknown) => Promise<void>;
}) {
  const [quantity, setQuantity] = useState(item.quantity.toString());

  const [notes, setNotes] = useState(item.notes ?? "");

  const [reason, setReason] = useState("");

  return (
    <form
      className="sales-form"
      onSubmit={(event) => {
        event.preventDefault();

        if (
          busy ||
          (cancel &&
            (reason.trim().length < 3 ||
              reason.trim().length > 500)) ||
          (!cancel &&
            (!Number.isSafeInteger(Number(quantity)) ||
              Number(quantity) < 1))
        ) {
          return;
        }
        void onSave(
          cancel
            ? { reason: reason.trim() }
            : {
                quantity: Number(quantity),
                notes: notes.trim() || null,
              }
        );
      }}
    >
      {cancel ? (
        <label className="sales-label">
          Motivo de cancelación
          <textarea
            required
            minLength={3}
            maxLength={500}
            value={reason}
            disabled={busy}
            placeholder="Ej. El cliente cambió de opinión"
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
      ) : (
        <>
          <label className="sales-label">
            Cantidad
            <input
              type="number"
              required
              min={1}
              step={1}
              value={quantity}
              disabled={busy}
              onChange={(event) => setQuantity(event.target.value)}
            />
          </label>

          <label className="sales-label">
            Nota
            <textarea
              value={notes}
              disabled={busy}
              placeholder="Ej. Sin salsa"
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>
        </>
      )}

      <div className="sales-form-actions">
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={onClose}
        >
          Volver
        </Button>

        <Button
          size="sm"
          type="submit"
          variant={cancel ? "danger" : "primary"}
          disabled={busy || (cancel && reason.trim().length < 3)}
        >
          Confirmar
        </Button>
      </div>
    </form>
  );
}
