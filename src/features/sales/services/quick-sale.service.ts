import type { AuthSession } from "../../auth/types/auth.types";
import { hasPermission } from "../../auth/utils/permissions";

import { request } from "../../../lib/http/client";
import { invalidateRelated } from "../../../lib/operations-sync";

import {
  ordersResponseSchema,
  type Order,
  type OrderSummary,
} from "../schemas/sales.schema";

import {
  assertOrderScope,
  confirmSalesOrder,
  deliverPrintOnlyOrder,
  getOrder,
  type SalesScope,
} from "./sales.service";

import { readPreorderPayment } from "./preorder-payments.service";
import { confirmWithInitialKitchenPrint } from "../../printing/services/kitchen-initial-print.service";

import {
  cachedPrepaidSale,
  readPrepaidSale,
  submitPrepaidCheckout,
} from "./checkout.service";

import {
  prepareSaleAutoPrint,
  completeSaleAutoPrint,
} from "../../printing/services/sale-auto-print.service";

export function isQuickSale(order: {
  serviceType: string;
  sourceChannel?: string;
}) {
  return (
    order.serviceType === "TAKEAWAY" &&
    order.sourceChannel === "IN_PERSON"
  );
}

export async function getQuickSales(
  token: string,
  scope: SalesScope,
  page: number,
  signal: AbortSignal
) {
  const pageSize = 12;

  const activeStatuses = ["OPEN", "CONFIRMED", "DELIVERED"] as const;

  // El backend admite un estado por consulta.
  // Reunimos solo las órdenes activas antes de paginar.
  const groups = await Promise.all(
    activeStatuses.map(async (status) => {
      const rows: OrderSummary[] = [];

      let currentPage = 1;
      let totalPages: number;
      do {
        signal.throwIfAborted();

        const query = new URLSearchParams({
          locationId: scope.location.id,
          serviceType: "TAKEAWAY",
          sourceChannel: "IN_PERSON",
          status,
          page: String(currentPage),
          pageSize: "100",
        });

        const response = await request(
          "/orders?" + query,
          ordersResponseSchema,
          {
            accessToken: token,
            signal,
            cache: "no-store",
          }
        );

        for (const order of response.data.orders) {
          assertOrderScope(order, scope);

          if (!isQuickSale(order)) {
            throw new Error("El listado contiene otra modalidad.");
          }

          if (
            order.status === status &&
            order.paymentStatus !== "CONSUMED"
          ) {
            rows.push(order);
          }
        }

        totalPages = response.data.pagination.totalPages;
        currentPage++;
      } while (currentPage <= totalPages);

      return rows;
    })
  );

  const activeOrders = [
    ...new Map(
      groups.flat().map((order) => [order.id, order])
    ).values(),
  ].sort((a, b) => {
    const dateDifference =
      Date.parse(b.createdAt) - Date.parse(a.createdAt);

    if (dateDifference !== 0) return dateDifference;

    return BigInt(a.id) > BigInt(b.id)
      ? -1
      : BigInt(a.id) < BigInt(b.id)
        ? 1
        : 0;
  });

  const total = activeOrders.length;
  const totalPages = Math.ceil(total / pageSize);

  const requestedPage =
    Number.isSafeInteger(page) && page > 0 ? page : 1;

  // Si desaparece la última orden de una página, regresar
  // a una página válida en lugar de mostrar una vacía.
  const currentPage = Math.min(
    requestedPage,
    Math.max(1, totalPages)
  );

  const start = (currentPage - 1) * pageSize;
  const selected = activeOrders.slice(start, start + pageSize);

  // Consultar los importes únicamente de la página visible.
  const details = await Promise.all(
    selected.map(async (row) => {
      const detail = await getOrder(token, row.id, scope, signal);

      return {
        ...row,
        ...detail,
        fulfillmentSummary: row.fulfillmentSummary,
      };
    })
  );

  return {
    orders: details.filter(
      (order) =>
        ["OPEN", "CONFIRMED", "DELIVERED"].includes(order.status) &&
        order.paymentStatus !== "CONSUMED"
    ),
    pagination: {
      page: currentPage,
      pageSize,
      total,
      totalPages,
    },
  };
}

export async function recoverQuickSale(
  session: AuthSession,
  scope: SalesScope,
  orderId: string,
  signal: AbortSignal
) {
  const order = await getOrder(
    session.accessToken,
    orderId,
    scope,
    signal
  );

  if (!isQuickSale(order)) {
    throw new Error("Esta orden no es de Caja rápida.");
  }

  const batch =
    hasPermission(session, "orders.payments.read") &&
    order.paymentStatus !== "PENDING"
      ? await readPreorderPayment(session, orderId, signal)
      : null;

  let sale = cachedPrepaidSale(session, orderId);

  if (order.status === "CLOSED" && batch?.saleId) {
    sale = await readPrepaidSale(
      session,
      scope.location.id,
      orderId,
      batch.saleId,
      signal
    );
  }

  return {
    order,
    batch,
    sale,
  };
}

export async function advanceQuickSale(
  session: AuthSession,
  scope: SalesScope,
  orderId: string,
  goal: "prepare" | "finish",
  physicalDelivery: boolean,
  confirmed: (
    result: Awaited<ReturnType<typeof confirmSalesOrder>>
  ) => void,
  signal: AbortSignal
) {
  if (import.meta.env.DEV) {
    console.debug("[Caja rápida] Consultando orden y pago");
  }

  let { order, sale } = await recoverQuickSale(
    session,
    scope,
    orderId,
    signal
  );

  if (import.meta.env.DEV) {
    console.debug("[Caja rápida] Consulta validada", {
      status: order.status,
      paymentStatus: order.paymentStatus,
      hasFulfillmentSummary: !!order.fulfillmentSummary,
      canManage: hasPermission(session, "orders.manage"),
      goal,
    });
  }

  if (order.status === "CLOSED") {
    return { order, sale };
  }

  if (order.paymentStatus !== "VERIFIED") {
    throw new Error("La operación exige un pago verificado.");
  }

  if (order.status === "CANCELLED") {
    throw new Error("La orden está cancelada.");
  }

  if (!order.fulfillmentSummary) {
    throw new Error(
      "La API no devolvió la clasificación de preparación."
    );
  }

  if (goal === "finish" && !hasPermission(session, "orders.close")) {
    throw new Error("No tienes permiso para finalizar la venta.");
  }

  if (
    order.status !== "DELIVERED" &&
    !hasPermission(session, "orders.manage")
  ) {
    throw new Error(
      "No tienes permiso para confirmar o entregar órdenes."
    );
  }

  const needsPreparation =
    order.fulfillmentSummary.requiresPreparation;

  if (
    goal === "finish" &&
    order.status === "OPEN" &&
    needsPreparation
  ) {
    throw new Error(
      "Confirma primero la orden y espera su preparación."
    );
  }

  if (order.status === "OPEN") {
    if (import.meta.env.DEV) {
      console.debug("[Caja rápida] Enviando confirmación");
    }

    const result = await confirmWithInitialKitchenPrint(
      session,
      scope,
      orderId
    );
    confirmed(result);
    order = result.order;
  }

  if (goal === "prepare") {
    return { order, sale };
  }

  if (order.status === "CONFIRMED") {
    if (order.kitchenWorkflowMode !== "PRINT_ONLY") {
      throw new Error(
        "Completa la entrega desde la pantalla de cocina."
      );
    }

    if (
      order.fulfillmentSummary?.requiresPreparation &&
      !physicalDelivery
    ) {
      throw new Error(
        "Confirma que cocina entregó físicamente todos los productos."
      );
    }

    order = await deliverPrintOnlyOrder(
      session.accessToken,
      orderId,
      scope
    );
  }

  if (order.status === "DELIVERED") {
    // Otro puesto puede haber finalizado o devuelto la orden.
    order = await getOrder(
      session.accessToken,
      orderId,
      scope,
      signal
    );

    if (order.status === "CLOSED") {
      return recoverQuickSale(session, scope, orderId, signal);
    }

    if (
      order.status !== "DELIVERED" ||
      order.paymentStatus !== "VERIFIED"
    ) {
      throw new Error(
        "La orden cambió. Revisa su estado antes de continuar."
      );
    }

    await prepareSaleAutoPrint(
      session,
      scope.location.id,
      orderId,
      signal
    );

    signal.throwIfAborted();

    try {
      sale = await submitPrepaidCheckout(
        session,
        scope.location.id,
        orderId,
        signal
      );

      void completeSaleAutoPrint(
        session,
        scope.location.id,
        orderId,
        sale
      );
    } finally {
      invalidateRelated(session.accessToken, {
        orderId,
      });
    }

    order = await getOrder(
      session.accessToken,
      orderId,
      scope,
      signal
    );
  }

  return { order, sale };
}

export function quickSaleLabel(order: Pick<Order, "status">) {
  return {
    OPEN: "Abierta",
    CONFIRMED: "Confirmada",
    DELIVERED: "Entregada, pendiente de finalizar venta",
    CLOSED: "Venta finalizada",
    CANCELLED: "Cancelada",
  }[order.status];
}
