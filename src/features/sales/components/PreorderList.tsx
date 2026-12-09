import { useCallback, useState } from "react";
import { useRouteState } from "../../../hooks/useRouteState";
import { useAppShell } from "../../../app/layout/shell-context";
import { Button } from "../../../components/ui/Button";

import { cashDate } from "../../cash/utils/cash-format";

import { useRemote } from "../hooks/usePublicOrders";

import { operationKeys } from "../../../lib/operations-sync";
import {
  Bike,
  CircleCheck,
  CircleHelp,
  Clock3,
  ShoppingBag,
  Undo2,
  Zap,
  ChevronDown,
} from "lucide-react";

import {
  cents,
  money,
  type Order,
  type OrderSummary,
} from "../schemas/sales.schema";

import type { SalesScope } from "../services/sales.service";

import {
  getQuickSales,
  isQuickSale,
  quickSaleLabel,
} from "../services/quick-sale.service";

import {
  CHANNELS,
  PAYMENT_LABELS,
  PREORDER_FILTERS,
  preorderRows,
  type PreorderFilter,
} from "../utils/preorders";

export function PaymentBadge({
  status,
  showIcon = false,
}: {
  status: Order["paymentStatus"];
  showIcon?: boolean;
}) {
  const Icon =
    status === "PENDING"
      ? Clock3
      : status === "REFUNDED"
        ? Undo2
        : status === "VERIFIED" || status === "CONSUMED"
          ? CircleCheck
          : CircleHelp;

  return (
    <span
      className="preorder-payment"
      data-status={status ?? "UNKNOWN"}
    >
      {showIcon && <Icon size={13} aria-hidden="true" />}
      {status ? PAYMENT_LABELS[status] : "Pago por consultar"}
    </span>
  );
}

export function PreorderList({
  orders,
  disabled,
  onOpen,
  scope,
}: {
  orders: OrderSummary[];
  disabled: boolean;
  onOpen: (id: string) => void;
  scope: SalesScope;
}) {
  const { session, settings } = useAppShell();
  const [expanded, setExpanded] = useState(true);

  const [filter, setFilter] = useRouteState<PreorderFilter>(
    "preorderFilter",
    "ALL"
  );

  const [source, setSource] = useRouteState<"ALL" | "QUICK">(
    "preorderSource",
    "ALL"
  );

  const [storedPage, setPage] = useRouteState<number>("quickPage", 1);

  const page =
    Number.isSafeInteger(storedPage) && storedPage > 0
      ? storedPage
      : 1;

  const quick = source === "QUICK";

  const load = useCallback(
    (signal: AbortSignal) =>
      quick
        ? getQuickSales(session.accessToken, scope, page, signal)
        : Promise.resolve(null),
    [quick, session.accessToken, scope, page]
  );

  const remote = useRemote(load, {
    token: session.accessToken,
    keys: quick ? [operationKeys.orders] : [],
    paused: disabled,
    pollMs: quick ? 15000 : 0,
  });

  const rows = quick
    ? (remote.data?.orders ?? []).filter(
        (order) =>
          ["OPEN", "CONFIRMED", "DELIVERED"].includes(order.status) &&
          order.paymentStatus !== "CONSUMED"
      )
    : preorderRows(orders, filter).filter(
        (order) => order.paymentStatus !== "CONSUMED"
      );

  const displayedPage = quick
    ? (remote.data?.pagination.page ?? page)
    : page;

  const count = quick
    ? (remote.data?.pagination.total ?? 0)
    : preorderRows(orders, "ALL").filter(
        (order) => order.paymentStatus !== "CONSUMED"
      ).length;

  const zone = settings.data?.timezone ?? "America/Bogota";

  return (
    <details
      className="preorders"
      aria-label="Pedidos y caja rápida"
      open={expanded}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary className="mp-section-heading preorder-collapse-heading">
        <h3>
          <ShoppingBag size={17} aria-hidden="true" />

          <span>Pedidos para recoger, caja rápida y domicilio</span>

          <span className="preorder-collapse-meta">
            <span className="mp-neutral">{count}</span>

            <ChevronDown
              size={18}
              className="preorder-collapse-arrow"
              aria-hidden="true"
            />
          </span>
        </h3>
      </summary>

      <div className="preorder-section-description">
        <p>Se pagan antes de entregarse o enviarse a preparación.</p>

        <small>
          {quick
            ? "Caja rápida muestra únicamente órdenes activas pendientes de finalizar. Las ventas finalizadas se consultan en el historial de ventas."
            : "Los filtros muestran únicamente órdenes activas pendientes de finalizar."}
        </small>
      </div>

      <div
        className="preorder-filters"
        role="group"
        aria-label="Filtrar pedidos"
      >
        {PREORDER_FILTERS.map(([value, label]) => (
          <Button
            key={value}
            size="compact"
            variant={!quick && filter === value ? "primary" : "soft"}
            aria-pressed={!quick && filter === value}
            onClick={() => {
              setSource("ALL");
              setFilter(value);
            }}
          >
            {label}
          </Button>
        ))}

        <Button
          size="compact"
          variant={quick ? "primary" : "soft"}
          aria-pressed={quick}
          onClick={() => {
            setSource("QUICK");
            setPage(1);
          }}
        >
          Caja rápida
        </Button>
      </div>

      {quick && remote.error && (
        <div role="alert">
          <p>{remote.error}</p>

          <Button onClick={remote.reload} disabled={disabled}>
            Reintentar
          </Button>
        </div>
      )}

      {quick && remote.loading ? (
        <p role="status">Consultando caja rápida…</p>
      ) : rows.length ? (
        <div
          className="preorder-track"
          role="region"
          aria-label="Pedidos del más reciente al más antiguo"
          tabIndex={0}
        >
          {rows.map((order) => {
            const quickOrder = isQuickSale(order);

            const ServiceIcon = quickOrder
              ? Zap
              : order.serviceType === "DELIVERY"
                ? Bike
                : ShoppingBag;

            const activeOrder = ["OPEN", "CONFIRMED"].includes(
              order.status
            );

            const stateLabel =
              order.paymentStatus === "REFUNDED" && activeOrder
                ? "Pendiente de cancelar"
                : order.status === "OPEN"
                  ? "Abierta · sin enviar"
                  : order.status === "CONFIRMED" &&
                      order.kitchenWorkflowMode === "PRINT_ONLY"
                    ? "Enviada · Pendiente de entrega"
                    : quickSaleLabel(order);

            return (
              <article key={order.id} className="preorder-card">
                <div className="preorder-card-heading">
                  <strong>Pedido #{order.id}</strong>

                  <strong>
                    {order.total
                      ? money(cents(order.total))
                      : "Total por consultar"}
                  </strong>
                </div>

                <small
                  className="preorder-card-meta"
                  title={
                    order.sourceChannel
                      ? CHANNELS[order.sourceChannel]
                      : "Origen no informado"
                  }
                >
                  <ServiceIcon size={13} aria-hidden="true" />

                  {quickOrder
                    ? "Caja rápida"
                    : order.serviceType === "DELIVERY"
                      ? "A domicilio"
                      : "Para recoger en sitio"}
                </small>

                <div className="preorder-card-badges">
                  <PaymentBadge
                    status={order.paymentStatus}
                    showIcon
                  />

                  <span className="preorder-card-state">
                    {stateLabel}
                  </span>

                  {quickOrder && order.fulfillmentSummary && (
                    <span
                      className="preorder-card-fulfillment"
                      data-kind={
                        order.fulfillmentSummary.requiresPreparation
                          ? "prepare"
                          : "ready"
                      }
                    >
                      {order.fulfillmentSummary.requiresPreparation
                        ? "Requiere preparación"
                        : "Entrega inmediata"}
                    </span>
                  )}

                  {quickOrder && !order.fulfillmentSummary && (
                    <span className="preorder-card-state">
                      Preparación por consultar
                    </span>
                  )}
                </div>

                <small className="preorder-card-meta">
                  <Clock3 size={13} aria-hidden="true" />

                  <time dateTime={order.createdAt}>
                    {cashDate(order.createdAt, zone)}
                  </time>
                </small>

                <p className="preorder-card-customer">
                  {order.customerName?.trim() || "Cliente ocasional"}
                </p>

                <Button
                  variant="soft"
                  size="compact"
                  disabled={disabled}
                  onClick={() => onOpen(order.id)}
                >
                  {order.status === "OPEN"
                    ? "Continuar"
                    : "Ver orden"}
                </Button>
              </article>
            );
          })}
        </div>
      ) : (
        !remote.error && (
          <div className="mp-empty">
            No hay pedidos con este filtro.
          </div>
        )
      )}

      {quick && (remote.data?.pagination.totalPages ?? 0) > 1 && (
        <div className="sales-form-actions">
          <Button
            variant="soft"
            disabled={
              disabled || remote.loading || displayedPage <= 1
            }
            onClick={() => setPage(displayedPage - 1)}
          >
            Anterior
          </Button>

          <span>
            Página {displayedPage} de{" "}
            {Math.max(1, remote.data?.pagination.totalPages ?? 1)}
          </span>

          <Button
            variant="soft"
            disabled={
              disabled ||
              remote.loading ||
              displayedPage >=
                (remote.data?.pagination.totalPages ?? 1)
            }
            onClick={() => setPage(displayedPage + 1)}
          >
            Siguiente
          </Button>
        </div>
      )}
    </details>
  );
}
