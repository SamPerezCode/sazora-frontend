import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  canEditPreorder,
  customerErrors,
  customerFields,
} from "../utils/preorders";

import {
  addSalesOrderItems,
  deliverPrintOnlyOrder,
} from "../services/sales.service";

import { useOperationsSync } from "../../../hooks/useOperationsSync";

import { operationKeys as keys } from "../../../lib/operations-sync";

import { hasPermission } from "../../auth/utils/permissions";
import { cents } from "../schemas/sales.schema";
import { readPreorderPayment } from "../services/preorder-payments.service";

import { createKitchenPrintStore } from "../../kitchen-flow/kitchen-print.store";

import { getOrderKitchenTickets } from "../../kitchen-flow/kitchen-flow.service";

import { kitchenErrorMessage } from "../../kitchen-flow/kitchen-flow.schema";

import { useKitchenSettings } from "../../kitchen-flow/useKitchenSettings";
import { subscribeInventoryInvalidation } from "../../../lib/inventory-invalidation";

import { ApiError } from "../../../lib/http/client";
import { isOperationalOrder } from "../utils/sales-board";
import { getInventoryItems } from "../../inventory/services/inventory.service";
import { hasQuickSaleDraftContent } from "../utils/quick-sale-draft";
import { readQuickSaleAvailability } from "../services/quick-sale-catalog.service";
import { preorderStockIssue } from "../utils/preorder-stock";

import { confirmWithInitialKitchenPrint } from "../../printing/services/kitchen-initial-print.service";
import { addItemsWithKitchenPrint } from "../../printing/services/kitchen-addition-print.service";
import {
  assertQuickSalePaymentGate,
  quickSaleHasPayableTotal,
} from "../services/quick-sale-payment-gate";

import {
  cancelWholeOrderWithPrint,
  cancelWholeItemWithPrint,
  cancelQuantityWithPrint,
} from "../../printing/services/kitchen-cancellation-print.service";

import {
  createOrder,
  getOrder,
  getSales,
  writeOrder,
} from "../services/sales.service";

import { locationErrorCodes } from "../services/sales.service";

import type {
  SalesData,
  SalesScope,
} from "../services/sales.service";

import { useTimedMessage } from "../../../hooks/useTimedMessage";

import type {
  Draft,
  LocalOrderDraft,
  Order,
  OrderInput,
} from "../schemas/sales.schema";

import { useAppShell } from "../../../app/layout/shell-context";
import { useAuth } from "../../auth/hooks/useAuth";

import { acquireSessionSocket } from "../../../lib/realtime/session-socket";
import type { ConnectionStatus } from "../../../lib/realtime/session-socket";

import {
  cancelQuantityInputSchema,
  quantityCancelledEventSchema,
  quantityChangeKey,
  quantityRecovery,
} from "../../../lib/orders/quantity-cancellation";

import type {
  QuantityCancellationResult,
  QuantityCancelledEvent,
} from "../../../lib/orders/quantity-cancellation";

class RecoveryError extends Error {}

export type CancellationResult = {
  ok: boolean;
  message?: string;
  reason?: string;
};

const messageOf = (cause: unknown) => {
  if (
    cause instanceof ApiError &&
    [
      "ORDER_REQUIRES_KITCHEN_SCREEN",
      "KITCHEN_SCREEN_WORKFLOW_DISABLED",
      "ORDER_NOT_CONFIRMED",
      "KITCHEN_TICKET_PRINT_REASON_REQUIRED",
    ].includes(cause.code)
  ) {
    return kitchenErrorMessage(cause);
  }

  if (cause instanceof ApiError && cause.errors.length) {
    return [
      cause.message,
      ...new Set(cause.errors.map((error) => error.message)),
    ].join(" ");
  }

  return cause instanceof Error
    ? cause.message
    : "No fue posible completar la operación.";
};

const isUnknown = (cause: unknown) =>
  !(cause instanceof ApiError) ||
  cause.status === 0 ||
  cause.status >= 500;

const confirmationMessages: Record<string, string> = {
  ORDER_HAS_NO_ITEMS:
    "La orden no contiene productos y no puede confirmarse.",
  PREPARATION_AREA_INACTIVE:
    "Uno de los productos pertenece a un área de preparación desactivada. Revisa la configuración antes de reintentar.",
  INVENTORY_ITEM_NOT_AVAILABLE:
    "Uno de los artículos de inventario asociado al pedido no existe o está desactivado.",
};

export function useSales(
  token: string,
  scope: SalesScope,
  onLocationLost: (message: string) => void,
  initialOrderId: string | null = null
) {
  const { session } = useAppShell();
  const { logout } = useAuth();

  const businessId = session.business.id;
  const membershipId = session.membership.id;
  const userId = session.user.id;
  const canReadInventory =
    session.authorization.roles.includes("ADMIN");

  const inventoryRefreshRequired = useRef(false);

  const ownQuantityChanges = useRef(new Set<string>());
  const knownOrders = useRef(new Set<string>());
  const [data, setData] = useState<SalesData | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(
    initialOrderId
  );

  const selected = useRef<string | null>(initialOrderId);

  const [drafts, setDrafts] = useState<Record<string, Draft>>({});

  const [localDrafts, setLocalDrafts] = useState<
    Record<string, LocalOrderDraft>
  >({});

  const [localKey, setLocalKey] = useState<string | null>(null);
  const currentLocal = useRef<string | null>(null);

  const [confirmationIds, setConfirmationIds] = useState<
    Record<string, true>
  >({});

  const [cancellationIds, setCancellationIds] = useState<
    Record<string, true>
  >({});

  const [deliveredIds, setDeliveredIds] = useState<
    Record<string, true>
  >({});

  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useTimedMessage(5000);
  const [accessLost, setAccessLost] = useState(false);
  const [uncertainAdditions, setUncertainAdditions] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [needsWriteVerification, setNeedsWriteVerification] =
    useState(false);

  const locked = useRef(false);
  const uncertainBatch = useRef<string | null>(null);
  const [creationUncertain, setCreationUncertain] = useState(false);
  const pendingRecovery = useRef<(() => Promise<string>) | null>(
    null
  );
  const alive = useRef(false);
  const reader = useRef<AbortController | null>(null);

  const forgetOrder = useCallback(
    (id: string, keepDetail = false) => {
      if (
        !keepDetail &&
        selected.current === id &&
        id !== initialOrderId
      ) {
        selected.current = null;
        setSelectedId(null);
      }

      setDrafts((previous) => {
        const next = { ...previous };
        delete next[id];
        return next;
      });

      setConfirmationIds((previous) => {
        const next = { ...previous };
        delete next[id];
        return next;
      });

      setCancellationIds((previous) => {
        const next = { ...previous };
        delete next[id];
        return next;
      });

      setData((previous) =>
        previous
          ? {
              ...previous,
              order:
                !keepDetail &&
                previous.order?.id === id &&
                id !== initialOrderId
                  ? null
                  : previous.order,
              orders: previous.orders.filter(
                (order) => order.id !== id
              ),
              tickets: previous.tickets.filter(
                (ticket) => ticket.orderId !== id
              ),
            }
          : previous
      );
    },
    [initialOrderId]
  );
  function clearConfirmation(id: string) {
    setConfirmationIds((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
  }

  function clearCancellation(id: string) {
    setCancellationIds((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
  }

  function acceptOrder(order: Order) {
    if (!isOperationalOrder(order)) {
      const keepDetail =
        order.serviceType !== "TABLE" &&
        selected.current === order.id;

      forgetOrder(order.id, keepDetail);

      if (keepDetail) {
        setData((previous) =>
          previous ? { ...previous, order } : previous
        );
      }

      return;
    }

    if (order.status !== "OPEN") {
      clearConfirmation(order.id);
    }

    setData((previous) =>
      previous
        ? {
            ...previous,
            order:
              selected.current === order.id ? order : previous.order,
            orders: previous.orders.map((entry) =>
              entry.id === order.id ? { ...entry, ...order } : entry
            ),
          }
        : previous
    );
  }

  const reportAccessError = useCallback(
    (cause: unknown) => {
      if (!(cause instanceof ApiError)) return false;

      if (
        cause.status === 401 ||
        cause.code === "AUTHENTICATION_REQUIRED"
      ) {
        logout();
        return true;
      }

      if (locationErrorCodes.has(cause.code)) {
        setAccessLost(true);
        onLocationLost(cause.message);
        return true;
      }

      return false;
    },
    [logout, onLocationLost]
  );

  const kitchenSettings = useKitchenSettings(
    token,
    scope,
    onLocationLost
  );

  const printing = useMemo(
    () => createKitchenPrintStore(token, scope, reportAccessError),
    [token, scope, reportAccessError]
  );

  const refresh = useCallback(async () => {
    if (accessLost) return false;

    setLoading(true);
    reader.current?.abort();

    const controller = new AbortController();
    reader.current = controller;

    try {
      const [next] = await Promise.all([
        getSales(token, selected.current, controller.signal, scope),

        inventoryRefreshRequired.current && canReadInventory
          ? getInventoryItems(token, controller.signal)
          : Promise.resolve(null),
      ]);

      if (!alive.current || controller.signal.aborted) {
        return false;
      }

      inventoryRefreshRequired.current = false;

      knownOrders.current = new Set(
        next.orders.map((order) => order.id)
      );

      const detail = next.order;
      printing.remember(next.tickets);

      if (detail && detail.status !== "OPEN") {
        setConfirmationIds((previous) => {
          const remaining = { ...previous };
          delete remaining[detail.id];
          return remaining;
        });
      }

      if (
        detail &&
        !isOperationalOrder(detail) &&
        detail.serviceType === "TABLE" &&
        detail.id !== initialOrderId
      ) {
        forgetOrder(detail.id);

        setData({
          ...next,
          order: null,
          orders: next.orders.filter(
            (order) => order.id !== detail.id
          ),
          tickets: next.tickets.filter(
            (ticket) => ticket.orderId !== detail.id
          ),
        });

        setNotice(
          detail.status === "CANCELLED"
            ? "Orden cancelada correctamente."
            : "La cuenta ya no está activa."
        );
      } else {
        setData(next);
      }

      setError("");

      return true;
    } catch (cause) {
      if (!alive.current || controller.signal.aborted) {
        return false;
      }

      if (
        cause instanceof ApiError &&
        cause.code === "ORDER_NOT_FOUND" &&
        selected.current
      ) {
        forgetOrder(selected.current);
      }

      reportAccessError(cause);
      setError(messageOf(cause));

      return false;
    } finally {
      if (alive.current && !controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [
    token,
    scope,
    forgetOrder,
    canReadInventory,
    accessLost,
    reportAccessError,
    setNotice,
    printing,
    initialOrderId,
  ]);

  useEffect(() => {
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const unsubscribe = subscribeInventoryInvalidation(
      businessId,
      () => {
        inventoryRefreshRequired.current = true;

        clearTimeout(retryTimer);

        const update = () => {
          if (!alive.current) return;

          if (
            locked.current ||
            document.visibilityState !== "visible"
          ) {
            retryTimer = setTimeout(update, 500);
            return;
          }

          void refresh();
        };

        retryTimer = setTimeout(update, 0);
      }
    );

    return () => {
      clearTimeout(retryTimer);
      unsubscribe();
    };
  }, [businessId, refresh]);

  useEffect(() => {
    alive.current = true;

    const update = () => {
      if (!locked.current && document.visibilityState === "visible") {
        void refresh();
      }
    };

    const initial = window.setTimeout(update, 0);
    const timer = window.setInterval(update, 15000);

    return () => {
      alive.current = false;
      reader.current?.abort();

      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, [refresh]);

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const queue = new Map<string, QuantityCancelledEvent>();
    const seen = new Set<string>();

    const lease = acquireSessionSocket({
      accessToken: token,
      businessId,
      membershipId,
      userId,
    });

    function flush() {
      timer = undefined;

      if (!live) return;

      if (locked.current) {
        timer = setTimeout(flush, 300);
        return;
      }

      const external = [...queue.entries()].filter(
        ([key]) => !ownQuantityChanges.current.has(key)
      );

      queue.clear();

      if (external.length) {
        setNotice(
          external.length === 1
            ? `Cantidad modificada · Orden #${external[0][1].orderId}.`
            : `Se modificaron cantidades en ${external.length} productos.`
        );
      }
    }

    function receive(raw: unknown) {
      if (!live || lease.getStatus() !== "connected") return;

      const parsed = quantityCancelledEventSchema.safeParse(raw);

      if (
        !parsed.success ||
        parsed.data.businessId !== businessId ||
        !knownOrders.current.has(parsed.data.orderId)
      ) {
        return;
      }

      const key = quantityChangeKey(parsed.data);

      if (seen.has(key)) return;

      seen.add(key);

      if (seen.size > 500) {
        seen.delete(seen.values().next().value!);
      }

      if (ownQuantityChanges.current.has(key)) return;

      queue.set(key, parsed.data);

      if (timer === undefined) {
        timer = setTimeout(flush, 300);
      }
    }

    function connectionChanged(status: ConnectionStatus) {
      if (status === "rejected") {
        logout();
      }
    }

    // La consulta se actualiza desde useOperationsSync.
    // Este listener conserva únicamente los avisos de cantidades.
    lease.socket.on("order:item-quantity-cancelled", receive);

    const unsubscribe = lease.subscribe(connectionChanged);

    connectionChanged(lease.getStatus());

    return () => {
      live = false;

      clearTimeout(timer);
      queue.clear();

      lease.socket.off("order:item-quantity-cancelled", receive);

      unsubscribe();
      lease.release();
    };
  }, [token, businessId, membershipId, userId, logout, setNotice]);

  useOperationsSync(
    token,
    [keys.orders],
    refresh,
    busy || accessLost
  );

  function closeLocal() {
    const key = currentLocal.current;

    if (key) {
      setLocalDrafts((previous) => {
        if (
          previous[key] &&
          hasQuickSaleDraftContent(previous[key])
        ) {
          return previous;
        }

        const next = { ...previous };
        delete next[key];
        return next;
      });
    }

    currentLocal.current = null;
    setLocalKey(null);
  }

  function discardLocal() {
    const key = currentLocal.current;

    if (locked.current || uncertain || !key) return;

    reader.current?.abort();

    setLocalDrafts((previous) => {
      const next = { ...previous };
      delete next[key];
      return next;
    });

    currentLocal.current = null;
    setLocalKey(null);

    selected.current = null;
    setSelectedId(null);

    setNotice("Borrador descartado. No se creó ninguna orden.");
  }

  function discardAdditions(id: string) {
    if (
      locked.current ||
      uncertain ||
      cancellationIds[id] ||
      selected.current !== id
    ) {
      return;
    }

    setDrafts((previous) => ({
      ...previous,
      [id]: {},
    }));

    setNotice(
      "Adiciones descartadas. Los productos confirmados no cambiaron."
    );
  }

  function select(id: string | null) {
    if (
      locked.current ||
      accessLost ||
      (id && !data?.orders.some((order) => order.id === id))
    ) {
      return;
    }

    reader.current?.abort();
    closeLocal();

    selected.current = id;
    setSelectedId(id);
    setNotice("");

    if (id) {
      void refresh();
    }
  }

  function start(input: OrderInput) {
    if (!hasPermission(session, "orders.manage")) {
      return;
    }

    if (
      locked.current ||
      uncertain ||
      error ||
      !data ||
      accessLost ||
      input.serviceType === "DELIVERY"
    ) {
      return;
    }

    if (input.serviceType === "TABLE") {
      const existing = data.orders.find(
        (order) =>
          order.serviceType === "TABLE" &&
          order.restaurantTableId === input.restaurantTableId
      );

      if (existing) {
        return select(existing.id);
      }

      const available = data.tables.some(
        (table) =>
          table.id === input.restaurantTableId && table.isActive
      );

      if (!available) {
        setNotice("Esta mesa ya no está disponible.");
        return;
      }
    }

    reader.current?.abort();
    closeLocal();

    const key =
      input.serviceType === "TABLE"
        ? `table:${input.restaurantTableId}`
        : "takeaway";

    setLocalDrafts((previous) => ({
      ...previous,
      [key]: previous[key] ?? {
        ...input,
        locationId: scope.location.id,
        restaurantTableId:
          input.serviceType === "TABLE"
            ? input.restaurantTableId
            : null,
        customerCount:
          input.serviceType === "TABLE" ? input.customerCount : null,
        items: {},
      },
    }));

    currentLocal.current = key;
    setLocalKey(key);

    selected.current = null;
    setSelectedId(null);

    setNotice("");
  }

  function updateLocal(input: OrderInput) {
    const key = currentLocal.current;
    const draft = key ? localDrafts[key] : null;

    if (
      draft?.serviceType === "TABLE" &&
      !hasPermission(session, "orders.manage")
    ) {
      return false;
    }

    if (locked.current || uncertain || !key || !draft) {
      return false;
    }

    if (
      input.serviceType !== draft.serviceType ||
      input.restaurantTableId !== draft.restaurantTableId
    ) {
      return false;
    }

    setLocalDrafts((previous) => ({
      ...previous,
      [key]: {
        ...previous[key],
        ...input,
      },
    }));

    return true;
  }

  function setDraft(id: string | null, draft: Draft) {
    if (locked.current || uncertain) return;

    const table = id
      ? data?.order?.serviceType === "TABLE"
      : !!currentLocal.current &&
        localDrafts[currentLocal.current]?.serviceType === "TABLE";

    if (table && !hasPermission(session, "orders.manage")) return;

    const key = currentLocal.current;

    if (!id && key) {
      setLocalDrafts((previous) => ({
        ...previous,
        [key]: {
          ...previous[key],
          items: draft,
        },
      }));
    } else if (
      id &&
      !confirmationIds[id] &&
      !cancellationIds[id] &&
      data?.order?.id === id &&
      ["OPEN", "CONFIRMED"].includes(data.order.status) &&
      (data.order.serviceType === "TABLE" ||
        canEditPreorder(data.order))
    ) {
      setDrafts((previous) => ({
        ...previous,
        [id]: draft,
      }));
    }
  }

  async function recoverWrite(recovery: () => Promise<string>) {
    pendingRecovery.current = recovery;
    setNeedsWriteVerification(true);

    try {
      const message = await recovery();

      pendingRecovery.current = null;
      setNeedsWriteVerification(false);
      setUncertain(false);

      return { ok: true, message };
    } catch (cause) {
      // RecoveryError significa que el detalle sí permitió decidir.
      if (cause instanceof RecoveryError) {
        pendingRecovery.current = null;
        setNeedsWriteVerification(false);
        setUncertain(false);
      } else {
        setUncertain(true);
      }

      return {
        ok: false,
        message:
          messageOf(cause) +
          (cause instanceof RecoveryError
            ? ""
            : " No pudimos verificar la operación. Usa Verificar operación antes de volver a intentarla."),
      };
    }
  }

  async function run(
    work: () => Promise<string | void>,
    success: string,
    sendOperation = false,
    recovery?: () => Promise<string>
  ) {
    if (locked.current || uncertain || accessLost) {
      return false;
    }

    locked.current = true;
    reader.current?.abort();

    setBusy(true);
    setSending(sendOperation);
    setNotice("");

    let ok = false;
    let message: string;

    try {
      message = (await work()) ?? success;
      ok = true;
    } catch (cause) {
      reportAccessError(cause);

      if (
        recovery &&
        !(cause instanceof RecoveryError) &&
        isUnknown(cause)
      ) {
        const recovered = await recoverWrite(recovery);

        ok = recovered.ok;
        message = recovered.message;
      } else {
        if (!(cause instanceof RecoveryError) && isUnknown(cause)) {
          setUncertain(true);
        }

        message = messageOf(cause);
      }
    }

    const updated = alive.current ? await refresh() : false;

    if (alive.current) {
      setNotice(
        [
          message,
          ok && !updated ? "Falta actualizar la pantalla." : "",
        ]
          .filter(Boolean)
          .join(" ")
      );

      setBusy(false);
      setSending(false);
    }

    locked.current = false;

    return ok;
  }

  async function readOrder(id: string) {
    try {
      const order = await getOrder(token, id, scope);

      acceptOrder(order);

      return order;
    } catch (cause) {
      reportAccessError(cause);

      if (
        cause instanceof ApiError &&
        cause.code === "ORDER_NOT_FOUND"
      ) {
        forgetOrder(id);

        throw new RecoveryError(
          "La orden ya no existe o no pertenece a este negocio."
        );
      }

      throw cause;
    }
  }

  async function recoverPrints(
    orderId: string,
    addedItemIds?: string[]
  ) {
    try {
      const tickets = await getOrderKitchenTickets(
        token,
        scope,
        orderId
      );

      printing.remember(tickets);

      const affected = addedItemIds
        ? tickets.filter((ticket) =>
            ticket.items.some((item) =>
              addedItemIds.includes(item.orderItemId)
            )
          )
        : tickets;

      await printing.sendAll(affected);
    } catch (cause) {
      reportAccessError(cause);

      if (alive.current) {
        setNotice(
          "El pedido está guardado. No pudimos recuperar sus comandas para enviarlas a impresión. Actualiza la cuenta; no vuelvas a enviar el pedido. " +
            kitchenErrorMessage(cause)
        );
      }
    }
  }

  async function confirm(id: string) {
    const current = await readOrder(id);

    if (!hasPermission(session, "orders.manage")) {
      throw new RecoveryError(
        "No tienes permiso para confirmar pedidos."
      );
    }

    if (
      current.serviceType !== "TABLE" &&
      (current.status !== "OPEN" ||
        current.paymentStatus !== "VERIFIED")
    ) {
      throw new RecoveryError(
        "El pedido debe estar abierto y tener el pago verificado antes de enviarse a cocina."
      );
    }
    if (
      current.serviceType !== "TABLE" &&
      hasPermission(session, "orders.payments.read")
    ) {
      const batch = await readPreorderPayment(
        session,
        id,
        new AbortController().signal
      );

      if (
        !current.total ||
        !batch ||
        batch.status !== "VERIFIED" ||
        cents(batch.paidTotal) !== cents(current.total)
      ) {
        throw new RecoveryError(
          "El pago verificado no coincide con el total actual. Actualiza la orden."
        );
      }
    }

    setConfirmationIds((previous) => ({
      ...previous,
      [id]: true,
    }));

    let result;

    try {
      result = await confirmWithInitialKitchenPrint(
        session,
        scope,
        id
      );
    } catch (cause) {
      reportAccessError(cause);

      let order;

      try {
        order = await readOrder(id);
      } catch (checkError) {
        if (checkError instanceof RecoveryError) {
          throw checkError;
        }

        throw new RecoveryError(
          "No fue posible verificar el estado de la orden. No la crees nuevamente. Actualiza la información o intenta verificarla otra vez."
        );
      }

      if (order.status === "CANCELLED") {
        return "Orden cancelada correctamente.";
      }

      if (order.status !== "OPEN") {
        clearConfirmation(id);

        // Recuperación de una confirmación cuya respuesta se perdió.
        // Nunca repetimos /confirm para resolver una impresión.
        void recoverPrints(id);

        return "El pedido ya había sido confirmado correctamente.";
      }

      const detail =
        cause instanceof ApiError
          ? (confirmationMessages[cause.code] ?? cause.message)
          : messageOf(cause);

      if (
        cause instanceof ApiError &&
        cause.status === 409 &&
        cause.code === "INSUFFICIENT_INVENTORY_STOCK"
      ) {
        // La consulta anterior ya verificó que la orden sigue OPEN.
        clearConfirmation(id);

        throw new RecoveryError(
          "La orden está guardada y sigue sin enviar. " +
            detail +
            " Puedes quitar el producto o ajustar su cantidad y después reintentar la confirmación."
        );
      }

      throw new RecoveryError(
        "La orden fue guardada, pero no pudo confirmarse. Puedes intentar enviarla nuevamente o cancelar la orden pendiente. " +
          detail
      );
    }

    // Se acepta la orden del servidor antes de iniciar impresiones.
    acceptOrder(result.order);
    clearConfirmation(id);

    const tickets = result.kitchenTickets.map((ticket) => ({
      id: ticket.id,
      orderId: result.order.id,
      preparationAreaId: ticket.preparationAreaId,
      preparationAreaName: "Área de preparación",
      currentVersion: ticket.currentVersion,
    }));

    printing.remember(tickets);

    // Recuperar documentos para el panel no solicita trabajos.
    void Promise.allSettled(
      tickets.map((ticket) => printing.restore(ticket))
    );

    return (
      "Pedido confirmado correctamente. " + result.printingNotice
    );
  }

  function retryConfirmation() {
    const id = selected.current;

    if (!id || cancellationIds[id]) {
      return Promise.resolve(false);
    }

    return run(
      async () => {
        let order;

        try {
          order = await readOrder(id);
        } catch (cause) {
          if (!(cause instanceof RecoveryError)) {
            setConfirmationIds((previous) => ({
              ...previous,
              [id]: true,
            }));
          }

          throw new RecoveryError(
            cause instanceof RecoveryError
              ? cause.message
              : "No fue posible verificar el estado de la orden. No la crees nuevamente; vuelve a verificar."
          );
        }

        if (order.status === "OPEN") {
          return confirm(id);
        }

        if (order.status !== "CANCELLED") {
          void recoverPrints(id);
        }

        return order.status === "CANCELLED"
          ? "Orden cancelada correctamente."
          : "El pedido ya había sido confirmado correctamente.";
      },
      "Estado actualizado.",
      true
    );
  }

  async function checkCancellation(id: string) {
    try {
      const order = await readOrder(id);

      clearCancellation(id);

      return order;
    } catch (cause) {
      if (cause instanceof RecoveryError) {
        throw cause;
      }

      setCancellationIds((previous) => ({
        ...previous,
        [id]: true,
      }));

      throw new RecoveryError(
        "No fue posible verificar la cancelación. Consulta nuevamente la orden antes de repetir la operación."
      );
    }
  }

  function verifyCancellation() {
    const id = selected.current;

    if (!id) return Promise.resolve(false);

    return run(async () => {
      const order = await checkCancellation(id);

      return order.status === "CANCELLED"
        ? "Orden cancelada correctamente."
        : "Estado actualizado. Revisa la orden antes de volver a cancelar.";
    }, "Estado actualizado.");
  }

  async function cancelOrder(
    id: string,
    reason: string,
    expectedStatus: "OPEN" | "CONFIRMED"
  ): Promise<CancellationResult> {
    const clean = reason.trim();

    if (clean.length < 3 || clean.length > 500) {
      return {
        ok: false,
        reason: "El motivo debe contener entre 3 y 500 caracteres.",
      };
    }

    if (locked.current || uncertain || selected.current !== id) {
      return { ok: false };
    }

    let result: CancellationResult = { ok: false };

    await run(async () => {
      const current = await checkCancellation(id);

      if (!hasPermission(session, "orders.cancel")) {
        throw new RecoveryError(
          "No tienes permiso para cancelar pedidos."
        );
      }

      if (current.status === "CANCELLED") {
        result = { ok: true };
        return "Orden cancelada correctamente.";
      }

      if (
        current.serviceType !== "TABLE" &&
        !["PENDING", "REFUNDED"].includes(current.paymentStatus ?? "")
      ) {
        throw new RecoveryError(
          "Para cancelar esta orden debes devolver primero el pago."
        );
      }

      if (current.status !== expectedStatus) {
        result = {
          ok: false,
          message:
            "La orden cambió de estado. Revisa la información antes de cancelar.",
        };

        throw new RecoveryError(result.message);
      }

      try {
        const { value: response, printingMessage } =
          await cancelWholeOrderWithPrint(session, scope, id, clean);
        await readOrder(response.order.id);

        result = { ok: true };

        return ["Orden cancelada correctamente.", printingMessage]
          .filter(Boolean)
          .join(" ");
      } catch (cause) {
        if (
          cause instanceof ApiError &&
          cause.code === "VALIDATION_ERROR"
        ) {
          const reasonError = cause.errors.find(
            (entry) => entry.field === "reason"
          )?.message;

          result = {
            ok: false,
            reason: reasonError ?? cause.message,
          };

          throw new RecoveryError(cause.message);
        }

        if (
          cause instanceof ApiError &&
          cause.code === "ORDER_NOT_FOUND"
        ) {
          forgetOrder(id);

          throw new RecoveryError(
            "La orden ya no existe o no pertenece a este negocio."
          );
        }

        if (
          cause instanceof ApiError &&
          cause.code === "ORDER_HAS_DELIVERED_ITEMS"
        ) {
          setDeliveredIds((previous) => ({
            ...previous,
            [id]: true,
          }));

          throw new RecoveryError(
            "No se puede cancelar toda la orden porque ya tiene productos entregados. Cancela individualmente los productos que todavía estén pendientes."
          );
        }

        if (cause instanceof ApiError && cause.status === 401) {
          throw cause;
        }

        if (
          isUnknown(cause) ||
          (cause instanceof ApiError &&
            cause.code === "ORDER_NOT_CANCELLABLE")
        ) {
          const order = await checkCancellation(id);

          if (order.status === "CANCELLED") {
            result = { ok: true };
            return "Orden cancelada correctamente.";
          }

          throw new RecoveryError(
            ["OPEN", "CONFIRMED"].includes(order.status)
              ? "La orden continúa activa. Puedes revisar el motivo y volver a intentar la cancelación."
              : "La orden cambió de estado y ya no puede cancelarse."
          );
        }

        throw cause;
      }
    }, "Orden cancelada correctamente.");

    return result;
  }

  function action(
    path: string,
    method: "POST" | "PATCH" | "DELETE",
    body?: unknown
  ) {
    const id = selected.current;

    if (!id || confirmationIds[id] || cancellationIds[id] || error) {
      return Promise.resolve(false);
    }

    const order = data?.order;

    if (
      !order ||
      order.id !== id ||
      order.locationId !== scope.location.id
    ) {
      return Promise.resolve(false);
    }

    if (
      path.startsWith("/orders/") &&
      path !== `/orders/${id}` &&
      !path.startsWith(`/orders/${id}/`)
    ) {
      return Promise.resolve(false);
    }

    if (
      (method === "PATCH" || method === "DELETE") &&
      path.startsWith("/orders/") &&
      order.status !== "OPEN"
    ) {
      return Promise.resolve(false);
    }

    if (
      order.serviceType !== "TABLE" &&
      path.startsWith("/orders/") &&
      (!canEditPreorder(order) ||
        !hasPermission(session, "orders.manage"))
    ) {
      return Promise.resolve(false);
    }

    if (order.serviceType === "TABLE") {
      if (path === `/orders/${id}/close`) {
        setNotice(
          "Cobra la cuenta mediante la creación de la venta."
        );
        return Promise.resolve(false);
      }

      const permission = path.startsWith("/kitchen-tickets/")
        ? "kitchen.tickets.update"
        : path.endsWith("/cancel")
          ? "orders.cancel"
          : "orders.manage";

      if (!hasPermission(session, permission)) {
        setNotice("No tienes permiso para realizar esta operación.");
        return Promise.resolve(false);
      }
    }

    if (body && typeof body === "object" && "locationId" in body) {
      return Promise.resolve(false);
    }

    if (
      path === `/orders/${id}` &&
      body &&
      typeof body === "object" &&
      "restaurantTableId" in body
    ) {
      const tableId = body.restaurantTableId;

      const allowedTable = data.tables.some(
        (table) =>
          table.id === tableId &&
          table.isActive &&
          !data.orders.some(
            (other) =>
              other.id !== id && other.restaurantTableId === tableId
          )
      );

      if (tableId !== order.restaurantTableId && !allowedTable) {
        return Promise.resolve(false);
      }
    }

    const closing =
      method === "POST" && path === `/orders/${id}/close`;

    if (closing && order.status !== "DELIVERED") {
      return Promise.resolve(false);
    }

    if (closing && Object.keys(drafts[id] ?? {}).length > 0) {
      setNotice(
        "Hay adiciones locales sin enviar. Revísalas y descártalas antes de cerrar la cuenta."
      );

      return Promise.resolve(false);
    }

    const itemCancellation =
      method === "POST"
        ? path.match(
            /^\/orders\/([1-9]\d*)\/items\/([1-9]\d*)\/cancel$/
          )
        : null;

    if (itemCancellation && itemCancellation[1] !== id) {
      return Promise.resolve(false);
    }

    const recovery =
      closing || itemCancellation
        ? async (): Promise<string> => {
            const current = await readOrder(id);

            if (closing) {
              if (current.status === "CLOSED") {
                return "Cuenta cerrada.";
              }

              if (current.status === "CANCELLED") {
                return "La orden ya está cancelada.";
              }

              throw new RecoveryError(
                "La cuenta todavía no está cerrada. Revisa su estado antes de volver a intentar el cierre."
              );
            }

            if (current.status === "CANCELLED") {
              return "Orden cancelada correctamente.";
            }

            const item = current.items.find(
              (entry) => entry.id === itemCancellation![2]
            );

            if (item?.status === "CANCELLED") {
              return current.status === "DELIVERED" ||
                current.status === "CLOSED"
                ? ""
                : "Producto cancelado correctamente.";
            }

            if (current.status === "CLOSED") {
              throw new RecoveryError(
                "La cuenta ya está cerrada y no puede modificarse."
              );
            }

            throw new RecoveryError(
              item
                ? "El producto sigue activo. Revisa su estado antes de volver a intentar la cancelación."
                : "El producto no aparece en el detalle actualizado. Revisa la cuenta antes de continuar."
            );
          }
        : undefined;

    return run(
      async () => {
        if (itemCancellation) {
          const reason =
            body && typeof body === "object" && "reason" in body
              ? body.reason
              : null;

          if (typeof reason !== "string") {
            throw new RecoveryError(
              "Escribe el motivo de cancelación."
            );
          }

          const { value: cancellation, printingMessage } =
            await cancelWholeItemWithPrint(
              session,
              scope,
              id,
              itemCancellation[2],
              reason
            );
          if (cancellation.orderStatus === "CANCELLED") {
            forgetOrder(id);

            return ["Orden cancelada correctamente.", printingMessage]
              .filter(Boolean)
              .join(" ");
          }

          acceptOrder({
            ...order,
            status: cancellation.orderStatus,
            items: order.items.map((item) =>
              item.id === cancellation.orderItemId
                ? {
                    ...item,
                    status: "CANCELLED",
                    cancellationReason:
                      cancellation.cancellationReason,
                  }
                : item
            ),
          });

          return [
            cancellation.orderStatus === "DELIVERED"
              ? ""
              : "Producto cancelado correctamente.",
            printingMessage,
          ]
            .filter(Boolean)
            .join(" ");
        }

        await writeOrder(token, path, method, body);

        if (closing) {
          forgetOrder(id);
        }
      },
      closing ? "Cuenta cerrada." : "Cambios guardados.",
      false,
      recovery
    );
  }

  async function cancelUnits(
    itemId: string,
    quantity: number,
    reason: string
  ): Promise<QuantityCancellationResult> {
    const order = data?.order;
    const id = selected.current;

    const item = order?.items.find((entry) => entry.id === itemId);

    const preparation = data?.tickets
      .filter((ticket) => ticket.orderId === id)
      .flatMap((ticket) => ticket.items)
      .find((entry) => entry.orderItemId === itemId);

    if (
      locked.current ||
      uncertain ||
      error ||
      !id ||
      confirmationIds[id] ||
      cancellationIds[id]
    ) {
      return {
        ok: false,
        message: "Espera a que la cuenta esté actualizada.",
      };
    }

    if (
      !order ||
      order.id !== id ||
      order.status !== "CONFIRMED" ||
      order.serviceType !== "TABLE" ||
      !hasPermission(session, "orders.cancel") ||
      item?.status !== "ACTIVE" ||
      !preparation ||
      !["PENDING", "PREPARING", "IN_PREPARATION", "READY"].includes(
        preparation.preparationStatus
      )
    ) {
      await refresh();

      return {
        ok: false,
        close: true,
        message: "Este producto ya no puede cancelarse.",
      };
    }

    const parsed = cancelQuantityInputSchema.safeParse({
      quantity,
      reason,
    });

    if (!parsed.success) {
      const fields: QuantityCancellationResult["fields"] = {};

      for (const issue of parsed.error.issues) {
        const field = issue.path[0];

        if (field === "quantity" || field === "reason") {
          fields[field] = issue.message;
        }
      }

      return { ok: false, fields };
    }

    if (quantity >= item.quantity) {
      return {
        ok: false,
        offerFull: quantity === item.quantity,
        fields: {
          quantity:
            "Para retirar todas las unidades, confirma la cancelación completa.",
        },
      };
    }

    const previousQuantity = item.quantity;

    const success = `Se cancel${
      quantity === 1 ? "ó 1 unidad" : `aron ${quantity} unidades`
    } de ${item.productName}.`;

    const result: QuantityCancellationResult = {
      ok: false,
    };

    const recovery = async (): Promise<string> => {
      const current = await readOrder(id);

      const currentItem = current.items.find(
        (entry) => entry.id === itemId
      );

      const outcome = quantityRecovery(
        currentItem,
        previousQuantity,
        quantity
      );

      if (outcome === "applied") {
        return success;
      }

      if (outcome === "cancelled") {
        result.close = true;

        return "El producto fue cancelado completamente. La cuenta se actualizó.";
      }

      result.close =
        outcome === "missing" || current.status !== "CONFIRMED";

      result.message =
        outcome === "unchanged"
          ? "La cantidad continúa igual. Revisa la cuenta antes de volver a intentarlo."
          : "La cantidad cambió en otro dispositivo. Revisa la cantidad actual antes de continuar.";

      throw new RecoveryError(result.message);
    };

    const ok = await run(
      async () => {
        try {
          const { value: adjustment, printingMessage } =
            await cancelQuantityWithPrint(
              session,
              scope,
              id,
              itemId,
              quantity,
              parsed.data.reason
            );

          if (
            adjustment.orderItemId !== itemId ||
            adjustment.cancelledQuantity !== quantity
          ) {
            throw new ApiError(
              502,
              "INVALID_RESPONSE",
              "No pudimos verificar la cancelación."
            );
          }

          ownQuantityChanges.current.add(
            quantityChangeKey({
              ...adjustment,
              orderId: id,
            })
          );

          if (ownQuantityChanges.current.size > 500) {
            ownQuantityChanges.current.delete(
              ownQuantityChanges.current.values().next().value!
            );
          }

          return [success, printingMessage].filter(Boolean).join(" ");
        } catch (cause) {
          result.message = messageOf(cause);

          if (cause instanceof ApiError) {
            result.fields = {};

            for (const fieldError of cause.errors) {
              const field = fieldError.field.split(".").at(-1);

              if (field === "quantity" || field === "reason") {
                result.fields[field] = fieldError.message;
              }
            }

            result.offerFull =
              cause.code === "FULL_CANCELLATION_REQUIRED";

            result.close = [
              "ORDER_NOT_FOUND",
              "ORDER_NOT_CONFIRMED",
              "ORDER_ITEM_NOT_FOUND",
              "ORDER_ITEM_NOT_CANCELLABLE",
            ].includes(cause.code);

            if (cause.code === "ORDER_NOT_FOUND") {
              forgetOrder(id);
            }
          }

          throw cause;
        }
      },
      success,
      false,
      recovery
    );

    return {
      ...result,
      ok,
      close: ok || result.close || !!pendingRecovery.current,
    };
  }

  async function send(cashSessionId = "") {
    if (locked.current || uncertain || error || !data || accessLost) {
      setNotice(
        locked.current
          ? "Hay una operación en curso. Espera antes de enviar."
          : uncertain
            ? "Consulta el resultado de la operación pendiente antes de enviar."
            : accessLost
              ? "El acceso al punto de venta cambió. Actualiza la cuenta."
              : error ||
                "No se pudo consultar la cuenta. Actualiza antes de enviar."
      );

      return false;
    }

    const key = currentLocal.current;
    const local = key ? localDrafts[key] : null;

    const order =
      data.order?.id === selected.current ? data.order : null;

    const target = local ?? order;

    const quick =
      target?.serviceType === "TAKEAWAY" &&
      target.sourceChannel === "IN_PERSON";

    if (!hasPermission(session, "orders.manage")) {
      setNotice("No tienes permiso para enviar productos.");
      return false;
    }

    if (
      !local &&
      (!order || !["OPEN", "CONFIRMED"].includes(order.status))
    ) {
      setNotice(
        "No se pudo verificar una orden abierta o confirmada para enviar. Actualiza su detalle."
      );

      return false;
    }

    if (
      local &&
      (local.sourceChannel === "PUBLIC_MENU" ||
        Object.keys(customerErrors(local)).length)
    ) {
      setNotice(
        "Completa los datos del cliente antes de guardar el pedido."
      );

      return false;
    }

    if (
      order &&
      !local &&
      order.serviceType !== "TABLE" &&
      !canEditPreorder(order)
    ) {
      setNotice("La orden ya no permite editar productos.");

      return false;
    }

    if (order && !local && cancellationIds[order.id]) {
      return false;
    }

    if (order && !local && confirmationIds[order.id]) {
      return retryConfirmation();
    }

    const draft =
      local?.items ?? (order ? (drafts[order.id] ?? {}) : {});

    const items = Object.entries(draft).map(([productId, item]) => ({
      productId,
      quantity: item.quantity,
      notes: item.notes.trim() || null,
    }));

    if (
      !items.length &&
      (local ||
        order?.status !== "OPEN" ||
        !order.items.some((item) => item.status === "ACTIVE"))
    ) {
      setNotice("Agrega al menos un producto antes de enviar.");
      return false;
    }

    if (
      items.length > 50 ||
      items.some(
        (item) =>
          !Number.isSafeInteger(item.quantity) ||
          item.quantity < 1 ||
          !data.products.some(
            (product) => product.id === item.productId
          )
      )
    ) {
      setNotice(
        "Revisa los productos y cantidades. Máximo 50 productos diferentes por envío."
      );

      return false;
    }

    return run(
      async () => {
        if (!quick && target?.serviceType !== "TABLE" && items.length > 0) {
          const quantities = new Map<string, number>();
          for (const row of order?.items ?? []) {
            if (row.status === "ACTIVE") quantities.set(row.productId,
              (quantities.get(row.productId) ?? 0) + row.quantity);
          }
          for (const row of items) quantities.set(row.productId,
            (quantities.get(row.productId) ?? 0) + row.quantity);
          let stock;
          try {
            stock = await readQuickSaleAvailability(token, scope.location.id, new AbortController().signal);
          } catch (cause) {
            reportAccessError(cause);
            throw new RecoveryError("No se pudo comprobar la disponibilidad. No se creó ni modificó el pedido. " + messageOf(cause));
          }
          const issue = preorderStockIssue(stock, quantities);
          if (issue) throw new RecoveryError(issue + " No se creó ni modificó el pedido.");
        }
        if (quick) {
          try {
            await assertQuickSalePaymentGate(
              session,
              scope,
              cashSessionId,
              new AbortController().signal
            );
          } catch (cause) {
            reportAccessError(cause);

            throw new RecoveryError(
              messageOf(cause) + " No se creó ni modificó la orden."
            );
          }
        }

        if (local && key) {
          let id: string;

          try {
            id = await createOrder(token, {
              locationId: local.locationId,
              serviceType: local.serviceType,
              restaurantTableId: local.restaurantTableId,
              customerCount: local.customerCount,
              ...customerFields(local),
              sourceChannel: local.sourceChannel ?? "IN_PERSON",
              items,
            });
          } catch (cause) {
            reportAccessError(cause);

            if (
              cause instanceof ApiError &&
              cause.code === "RESTAURANT_TABLE_OCCUPIED" &&
              local.restaurantTableId
            ) {
              const snapshot = await getSales(
                token,
                null,
                new AbortController().signal,
                scope
              );

              if (!alive.current) return;

              setData(snapshot);

              const existing = snapshot.orders.find(
                (entry) =>
                  entry.restaurantTableId === local.restaurantTableId
              );

              if (existing) {
                setDrafts((previous) => ({
                  ...previous,
                  [existing.id]: draft,
                }));

                setLocalDrafts((previous) => {
                  const next = { ...previous };
                  delete next[key];
                  return next;
                });

                currentLocal.current = null;
                setLocalKey(null);

                selected.current = existing.id;
                setSelectedId(existing.id);

                throw new RecoveryError(
                  "La mesa ya tiene una cuenta. La abrimos y conservamos tus productos como adiciones por revisar."
                );
              }
            }

            if (isUnknown(cause)) {
              if (quick) {
                setCreationUncertain(true);
                setNeedsWriteVerification(true);
              }

              setUncertain(true);

              throw new RecoveryError(
                "No pudimos verificar si la orden fue creada. No vuelvas a enviarla todavía. Actualiza las cuentas para comprobar que no se haya creado una orden duplicada."
              );
            }

            throw new RecoveryError(
              messageOf(cause) +
                " El borrador continúa guardado en esta pantalla. Revisa la información e inténtalo nuevamente."
            );
          }

          if (!alive.current) return;

          selected.current = id;
          currentLocal.current = null;

          setSelectedId(id);
          setLocalKey(null);

          setLocalDrafts((previous) => {
            const next = { ...previous };
            delete next[key];
            return next;
          });

          if (quick) {
            try {
              const saved = await getOrder(token, id, scope);

              if (!quickSaleHasPayableTotal(saved)) {
                throw new Error(
                  "Falta verificar el estado o los importes definitivos de la API."
                );
              }
            } catch (cause) {
              throw new RecoveryError(
                `La orden #${id} ya fue creada. ${messageOf(cause)} ` +
                  "Actualiza su detalle; no vuelvas a crearla."
              );
            }
          }

          if (local.serviceType !== "TABLE") {
            return "Pedido guardado. Puedes registrar y verificar el pago.";
          }

          return confirm(id);
        }

        if (!order) return;

        let additionPrintMessage = "";

        if (items.length) {
          try {
            if (order.status === "CONFIRMED") {
              const result = await addItemsWithKitchenPrint(
                session,
                scope,
                order.id,
                items
              );

              additionPrintMessage = result.printingMessage;
            } else {
              await addSalesOrderItems(token, order.id, items);
            }
          } catch (cause) {
            if (
              cause instanceof ApiError &&
              cause.status === 409 &&
              cause.code === "INVENTORY_ITEM_NOT_AVAILABLE"
            ) {
              inventoryRefreshRequired.current = true;

              throw new RecoveryError(
                cause.message +
                  " Las adiciones no se guardaron y continúan pendientes. " +
                  "Debes actualizar los datos antes de reintentar."
              );
            }

            if (isUnknown(cause)) {
              uncertainBatch.current = order.id;
              setUncertainAdditions(true);
            }

            throw cause;
          }

          setDrafts((previous) => ({
            ...previous,
            [order.id]: {},
          }));
        }

        if (order.serviceType !== "TABLE") {
          return "Pedido guardado.";
        }

        if (order.status === "OPEN") {
          return confirm(order.id);
        }

        return [
          "Adiciones enviadas correctamente.",
          additionPrintMessage,
        ]
          .filter(Boolean)
          .join(" ");
      },
      "Pedido enviado.",
      true
    );
  }

  async function reconcile(additions?: "applied" | "not-applied") {
    if (locked.current) return;

    locked.current = true;
    reader.current?.abort();
    setBusy(true);

    try {
      if (creationUncertain) {
        const updated = await refresh();

        if (alive.current) {
          setNotice(
            (updated
              ? "Consulta actualizada. "
              : "No pudimos actualizar. ") +
              "La creación sigue sin verificar. Abre las cuentas activas " +
              "sin reenviar y recupera la orden desde Caja rápida. " +
              "No se habilitará otro envío desde este borrador."
          );
        }

        return;
      }
      const recovery = pendingRecovery.current;

      if (recovery) {
        const result = await recoverWrite(recovery);
        const updated = alive.current ? await refresh() : false;

        if (alive.current) {
          setNotice(
            [
              result.message,
              !updated ? "Falta actualizar la pantalla." : "",
            ]
              .filter(Boolean)
              .join(" ")
          );
        }

        return;
      }

      const ok = await refresh();

      if (alive.current && ok) {
        const id = uncertainBatch.current;

        if (id && !additions) {
          setNotice(
            "Revisa los productos guardados y decide si las adiciones ya aparecen. No se enviará nada automáticamente."
          );
          return;
        }

        if (id && additions === "applied") {
          setDrafts((previous) => ({
            ...previous,
            [id]: {},
          }));

          void recoverPrints(id);
        }

        uncertainBatch.current = null;
        setUncertainAdditions(false);
        setUncertain(false);

        setNotice(
          "Cuentas actualizadas. Antes de reenviar, comprueba que el pedido o los productos no estén ya guardados."
        );
      }
    } finally {
      if (alive.current) {
        setBusy(false);
      }

      locked.current = false;
    }
  }

  function deliver(onFailure?: (message: string) => void) {
    const order = data?.order;
    const id = selected.current;

    if (
      !order ||
      !id ||
      order.id !== id ||
      order.serviceType === "DELIVERY" ||
      order.status !== "CONFIRMED" ||
      order.kitchenWorkflowMode !== "PRINT_ONLY" ||
      (order.serviceType === "TABLE" &&
        !hasPermission(session, "orders.manage")) ||
      (order.serviceType !== "TABLE" &&
        order.paymentStatus !== "VERIFIED") ||
      confirmationIds[id] ||
      cancellationIds[id] ||
      Object.keys(drafts[id] ?? {}).length > 0 ||
      error
    ) {
      return Promise.resolve(false);
    }

    return run(
      async () => {
        try {
          const updated = await deliverPrintOnlyOrder(
            token,
            id,
            scope
          );
          acceptOrder(updated);
        } catch (cause) {
          onFailure?.(messageOf(cause));
          throw cause;
        }
      },
      "Pedido entregado. La cuenta está por cerrar.",
      false,
      async () => {
        const current = await readOrder(id);

        if (current.status === "DELIVERED") {
          return "Pedido entregado. La cuenta está por cerrar.";
        }

        if (current.status === "CLOSED") {
          return "La cuenta ya está cerrada.";
        }

        throw new RecoveryError(
          "La entrega todavía no está confirmada. Revisa el estado de la cuenta antes de volver a marcarla como entregada."
        );
      }
    );
  }

  return {
    data,
    accessLost,
    uncertainAdditions,
    creationUncertain,
    hasPending:
      Object.values(localDrafts).some(hasQuickSaleDraftContent) ||
      Object.values(drafts).some(
        (draft) => Object.keys(draft).length > 0
      ),
    selectedId,
    drafts,
    localDraft: localKey ? localDrafts[localKey] : null,
    confirmationIds,
    cancellationIds,
    deliveredIds,
    busy,
    sending,
    loading,
    error,
    notice,
    uncertain,
    needsWriteVerification,
    kitchenSettings,
    printing,
    deliver,
    paymentOperation: (work: () => Promise<string>) =>
      run(work, "Pago actualizado."),
    clearNotice: () => setNotice(""),
    select,
    start,
    updateLocal,
    setDraft,
    discardLocal,
    discardAdditions,
    action,
    send,
    retryConfirmation,
    cancelOrder,
    verifyCancellation,
    reconcile,
    cancelUnits,
    retry: () => {
      if (!locked.current) {
        void refresh();
      }
    },
  };
}

export type SalesResource = ReturnType<typeof useSales>;
