import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { createKitchenPrintStore } from "../../kitchen-flow/kitchen-print.store";
import { useAppShell } from "../../../app/layout/shell-context";
import { hasPermission } from "../../auth/utils/permissions";

import type { Order } from "../schemas/sales.schema";
import type { RequestAction } from "../schemas/public-orders.schema";
import { orderResponse } from "../schemas/public-orders.schema";

import {
  readRequest,
  changeRequest,
} from "../services/public-orders.service";

import {
  assertOrderScope,
  getOrder,
  deliverPrintOnlyOrder,
  type SalesScope,
} from "../services/sales.service";
import { confirmPublicOrderWithPrint } from "../../printing/services/public-order-print.service";
import { cancelWholeOrderWithPrint } from "../../printing/services/kitchen-cancellation-print.service";

import {
  readPreorderPayment,
  type PreorderPaymentBatch,
} from "../services/preorder-payments.service";

import {
  getOrderKitchenHistory,
  type OrderKitchenHistory,
} from "../services/sales-history.service";

import { useOperationsSync } from "../../../hooks/useOperationsSync";

import { operationKeys as keys } from "../../../lib/operations-sync";

type Snapshot = Awaited<ReturnType<typeof readRequest>> & {
  payment: PreorderPaymentBatch | null;
  paymentError: string;
  history: OrderKitchenHistory | null;
  historyError: string;
};

const message = (cause: unknown) =>
  cause instanceof Error
    ? cause.message
    : "No se pudo completar la operación.";

function scopeOf(order: Order, businessId: string): SalesScope {
  const scope = {
    businessId,
    location: order.location,
  };

  assertOrderScope(order, scope);

  if (
    order.location.id !== order.locationId ||
    order.location.locationType !== "POINT_OF_SALE" ||
    order.serviceType === "TABLE"
  ) {
    throw new Error("La orden no corresponde a esta solicitud.");
  }

  return scope;
}

export function usePublicRequestOrder(
  id: string,
  paused: boolean,
  saved: (message: string, succeeded: boolean) => void
) {
  const { session } = useAppShell();

  const [data, setData] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [createdId, setCreatedId] = useState<string | null>(null);

  const printLocationId = data?.order?.location.id;
  const printLocationName = data?.order?.location.name;
  const printLocationCode = data?.order?.location.code;
  const token = session.accessToken;
  const businessId = session.business.id;

  const printing = useMemo(
    () =>
      printLocationId !== undefined &&
      printLocationName !== undefined &&
      printLocationCode !== undefined
        ? createKitchenPrintStore(
            token,
            {
              businessId,
              location: {
                id: printLocationId,
                name: printLocationName,
                code: printLocationCode,
              },
            },
            () => {
              // El panel conserva y muestra los errores de impresión.
            }
          )
        : null,
    [
      token,
      businessId,
      printLocationId,
      printLocationName,
      printLocationCode,
    ]
  );

  const printOrderId = data?.order?.id;
  const printServiceType = data?.order?.serviceType;
  const printHistory = data?.history;

  useEffect(() => {
    if (
      !printing ||
      !printOrderId ||
      (printServiceType !== "TAKEAWAY" &&
        printServiceType !== "DELIVERY") ||
      !printHistory ||
      printHistory.orderId !== printOrderId
    ) {
      return;
    }

    // Recuperar el panel no genera una nueva impresión.
    printing.remember(
      printHistory.tickets.map((ticket) => ({
        id: ticket.id,
        orderId: printOrderId,
        preparationAreaId: ticket.preparationAreaId,
        preparationAreaName: ticket.preparationAreaName,
        currentVersion: ticket.currentVersion,
      }))
    );
  }, [printing, printOrderId, printServiceType, printHistory]);

  const alive = useRef(false);
  const writing = useRef(false);
  const reader = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    reader.current?.abort();

    const controller = new AbortController();
    reader.current = controller;
    setLoading(true);

    try {
      if (!hasPermission(session, "public_orders.read")) {
        throw new Error(
          "No tienes permiso para consultar solicitudes."
        );
      }

      const related = await readRequest(
        id,
        session.accessToken,
        controller.signal,
        hasPermission(session, "orders.read")
      );

      const order = related.order;
      const scope = order
        ? scopeOf(order, session.business.id)
        : null;

      if (
        order &&
        (order.locationId !== related.request.locationId ||
          order.serviceType !== related.request.serviceType)
      ) {
        throw new Error("El pedido no corresponde a la solicitud.");
      }

      const [payment, history] = await Promise.allSettled([
        order && hasPermission(session, "orders.payments.read")
          ? readPreorderPayment(session, order.id, controller.signal)
          : Promise.resolve(null),

        order &&
        scope &&
        hasPermission(session, "orders.read") &&
        ["CONFIRMED", "DELIVERED", "CLOSED", "CANCELLED"].includes(order.status)
          ? getOrderKitchenHistory(
              session.accessToken,
              scope,
              order.id,
              controller.signal
            )
          : Promise.resolve(null),
      ]);

      if (!alive.current || controller.signal.aborted) {
        return false;
      }

      setData({
        ...related,

        payment:
          payment.status === "fulfilled" ? payment.value : null,

        paymentError:
          payment.status === "rejected"
            ? message(payment.reason)
            : "",

        history:
          history.status === "fulfilled" ? history.value : null,

        historyError:
          history.status === "rejected"
            ? message(history.reason)
            : "",
      });

      setError("");
      return true;
    } catch (cause) {
      if (alive.current && !controller.signal.aborted) {
        setError(message(cause));
      }

      return false;
    } finally {
      if (alive.current && !controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [id, session]);

  useEffect(() => {
    alive.current = true;

    const timer = window.setTimeout(() => void reload(), 0);

    return () => {
      window.clearTimeout(timer);
      alive.current = false;
      reader.current?.abort();
    };
  }, [reload]);

  const refreshIfIdle = useCallback(() => {
    if (
      !writing.current &&
      !paused &&
      document.visibilityState === "visible"
    ) {
      void reload();
    }
  }, [paused, reload]);

  useOperationsSync(
    session.accessToken,
    [
      keys.request(id),
      ...(data?.order
        ? [
            keys.order(data.order.id),
            keys.payment(data.order.id),
            keys.preparation(data.order.id),
          ]
        : []),
    ],
    refreshIfIdle,
    paused || busy
  );

  useEffect(() => {
    const timer = window.setInterval(refreshIfIdle, 15000);

    return () => {
      window.clearInterval(timer);
    };
  }, [refreshIfIdle]);

  async function run(work: () => Promise<string>): Promise<boolean> {
    if (writing.current) return false;

    writing.current = true;
    reader.current?.abort();

    setBusy(true);
    setError("");
    setNotice("");

    let ok = false;
    let feedback: string;

    try {
      feedback = await work();
      ok = true;
    } catch (cause) {
      feedback = message(cause);
    }

    const refreshed = alive.current ? await reload() : false;

    if (alive.current) {
      setNotice(feedback);

      if (!ok) {
        setError(feedback);
      }

      setBusy(false);
      saved(feedback, ok);
    }

    writing.current = false;
    return ok && refreshed;
  }

  async function act(action: RequestAction, reason?: string) {
    if (
      !data ||
      loading ||
      error ||
      createdId ||
      data.request.orderId ||
      !["NEW", "CONTACTED"].includes(data.request.status) ||
      !hasPermission(session, "public_orders.manage")
    ) {
      return false;
    }

    return run(async () => {
      if (action === "accept") {
        const current = await readRequest(
          id,
          session.accessToken,
          new AbortController().signal,
          hasPermission(session, "orders.read")
        );

        const existingOrderId =
          current.order?.id ?? current.request.orderId;

        if (
          current.request.status === "ACCEPTED" ||
          existingOrderId
        ) {
          if (alive.current && existingOrderId) {
            setCreatedId(existingOrderId);
          }

          return "La solicitud ya tenía un pedido. Se recuperó el vínculo existente.";
        }

        if (!["NEW", "CONTACTED"].includes(current.request.status)) {
          throw new Error(
            "La solicitud cambió de estado. Consulta su información antes de continuar."
          );
        }
      }

      const result = await changeRequest(
        id,
        action,
        session.accessToken,
        new AbortController().signal,
        reason
      );

      if (result.data.request.id !== id) {
        throw new Error("Solicitud incorrecta.");
      }

      if (action === "accept") {
        const accepted = orderResponse.parse(result).data;

        scopeOf(accepted.order, session.business.id);

        if (
          accepted.request.status !== "ACCEPTED" ||
          accepted.request.locationId !== data.request.locationId ||
          accepted.request.serviceType !== data.request.serviceType ||
          accepted.order.locationId !== data.request.locationId ||
          accepted.order.serviceType !== data.request.serviceType ||
          accepted.order.sourceChannel !== "PUBLIC_MENU" ||
          (accepted.request.orderId !== null &&
            accepted.request.orderId !== accepted.order.id)
        ) {
          throw new Error(
            "La respuesta no corresponde a la solicitud y al pedido esperados. Consulta su estado antes de volver a aceptar."
          );
        }

        if (alive.current) {
          setCreatedId(accepted.order.id);
        }

        return accepted.order.status === "OPEN" &&
          accepted.order.paymentStatus === "PENDING"
          ? "Pedido creado · Pendiente de pago."
          : "Se recuperó el pedido vinculado y su estado actual.";
      }

      return action === "contact"
        ? "Solicitud contactada."
        : "Solicitud rechazada.";
    });
  }

  async function deliver(physicalDelivery: boolean) {
    const order = data?.order;

    if (
      !order ||
      order.serviceType !== "TAKEAWAY" ||
      loading ||
      error ||
      !hasPermission(session, "orders.manage") ||
      !hasPermission(session, "orders.read")
    ) {
      return false;
    }

    if (!physicalDelivery) return false;

    const scope = scopeOf(order, session.business.id);

    return run(async () => {
      const current = await getOrder(
        session.accessToken,
        order.id,
        scope
      );

      if (current.serviceType !== "TAKEAWAY") {
        throw new Error("El pedido no corresponde a una recogida.");
      }

      if (["DELIVERED", "CLOSED"].includes(current.status)) {
        return "La entrega ya estaba registrada.";
      }

      if (
        current.status !== "CONFIRMED" ||
        current.paymentStatus !== "VERIFIED"
      ) {
        throw new Error(
          "El pedido debe estar confirmado y con pago verificado."
        );
      }

      if (current.kitchenWorkflowMode !== "PRINT_ONLY") {
        throw new Error(
          "La entrega de este pedido debe registrarse desde Cocina."
        );
      }

      await deliverPrintOnlyOrder(
        session.accessToken,
        current.id,
        scope
      );

      return "Pedido entregado. Pendiente de finalizar la venta.";
    });
  }

  async function operate(action: "confirm" | "cancel", reason = "") {
    const order = data?.order;

    if (!order || loading || error) return false;

    const permission =
      action === "confirm" ? "orders.manage" : "orders.cancel";

    if (!hasPermission(session, permission)) {
      return false;
    }

    const scope = scopeOf(order, session.business.id);

    return run(async () => {
      const current = await getOrder(
        session.accessToken,
        order.id,
        scope
      );

      if (current.id !== order.id) {
        throw new Error("Pedido incorrecto.");
      }

      if (action === "confirm") {
        if (
          ["CONFIRMED", "DELIVERED", "CLOSED"].includes(
            current.status
          )
        ) {
          await confirmPublicOrderWithPrint(session, scope, current.id);
          return "El pedido ya estaba confirmado.";
        }

        if (
          current.status !== "OPEN" ||
          current.paymentStatus !== "VERIFIED"
        ) {
          throw new Error(
            "El pedido debe estar abierto y con pago verificado."
          );
        }

        const result = await confirmPublicOrderWithPrint(session, scope, order.id);

        if (printing && result) {
          const tickets = result.kitchenTickets.map((ticket) => ({
            id: ticket.id,
            orderId: result.order.id,
            preparationAreaId: ticket.preparationAreaId,
            preparationAreaName: "Área de preparación",
            currentVersion: ticket.currentVersion,
          }));

          printing.remember(tickets);

          // Un fallo de impresión no revierte la confirmación.
          void Promise.allSettled(tickets.map((ticket) => printing.restore(ticket)));
        }
      } else {
        if (current.status === "CANCELLED") {
          return "El pedido ya estaba cancelado.";
        }

        const clean = reason.trim();

        if (clean.length < 3 || clean.length > 500) {
          throw new Error(
            "El motivo debe contener entre 3 y 500 caracteres."
          );
        }

        if (
          !(
            (current.status === "OPEN" &&
              current.paymentStatus === "PENDING") ||
            (["OPEN", "CONFIRMED"].includes(current.status) &&
              current.paymentStatus === "REFUNDED")
          )
        ) {
          throw new Error(
            "Primero debes devolver el pago y verificar que el pedido todavía pueda cancelarse."
          );
        }

        if (current.status === "CONFIRMED") {
          const history = await getOrderKitchenHistory(
            session.accessToken,
            scope,
            order.id,
            new AbortController().signal
          );

          if (
            history.tickets.some((ticket) =>
              ticket.items.some(
                (item) => item.preparationStatus === "DELIVERED"
              )
            )
          ) {
            throw new Error(
              "La orden tiene productos entregados y no puede cancelarse completamente."
            );
          }
        }

        await cancelWholeOrderWithPrint(session, scope, order.id, clean);
      }

      const updated = await getOrder(
        session.accessToken,
        order.id,
        scope
      );

      if (
        action === "cancel"
          ? updated.status !== "CANCELLED"
          : !["CONFIRMED", "DELIVERED", "CLOSED"].includes(
              updated.status
            )
      ) {
        throw new Error(
          "La operación fue recibida. Consulta el estado antes de repetirla."
        );
      }

      return action === "confirm"
        ? updated.serviceType === "TAKEAWAY" &&
          updated.kitchenWorkflowMode === "PRINT_ONLY"
          ? "Enviado a preparación · Pendiente de entrega."
          : "Pedido confirmado y enviado a cocina."
        : "Pedido cancelado.";
    });
  }
  return {
    data,
    loading,
    busy,
    error,
    notice,
    createdId,
    printing,
    reload,
    act,
    operate,
    deliver,
    paymentOperation: (work: () => Promise<string>) => run(work),
  };
}
