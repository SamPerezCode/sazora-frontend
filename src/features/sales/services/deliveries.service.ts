import { z } from "zod";

import { ApiError, request } from "../../../lib/http/client";

import {
  deliveryResponse,
  deliverySchema,
  id,
  type Assignment,
  type Delivery,
  type DeliveryAction,
} from "../schemas/public-orders.schema";

import {
  orderResponseSchema,
  type Order,
} from "../schemas/sales.schema";

import {
  getOrderKitchenHistory,
  type OrderKitchenHistory,
} from "./sales-history.service";
import { invalidateRelated } from "../../../lib/operations-sync";

import { deliveryError, deliveryFailure } from "../utils/deliveries";

const listResponse = z.object({
  status: z.literal("success"),
  data: z.object({
    deliveries: z.array(deliverySchema),
  }),
});

export async function listDeliveries(
  accessToken: string,
  signal: AbortSignal
): Promise<Delivery[]> {
  const result = await request("/deliveries", listResponse, {
    accessToken,
    signal,
    cache: "no-store",
  });

  return result.data.deliveries.map((row) => ({
    ...row,
    tracking: null,
  }));
}

export async function readDelivery(
  value: string,
  accessToken: string,
  signal: AbortSignal
): Promise<Delivery> {
  try {
    const result = await request(
      "/deliveries/" + id.parse(value),
      deliveryResponse,
      {
        accessToken,
        signal,
        cache: "no-store",
      }
    );

    if (result.data.delivery.id !== value) {
      throw new Error("El domicilio recibido no corresponde.");
    }

    return {
      ...result.data.delivery,
      tracking: null,
    };
  } catch (cause) {
    throw deliveryFailure(cause);
  }
}

export type DeliveryContext = {
  delivery: Delivery;
  order: Order | null;
  history: OrderKitchenHistory | null;
  orderError: string;
  historyError: string;
};

export async function readDeliveryContext(
  value: string,
  accessToken: string,
  businessId: string,
  canReadOrder: boolean,
  canReadKitchen: boolean,
  signal: AbortSignal
): Promise<DeliveryContext> {
  const delivery = await readDelivery(value, accessToken, signal);

  const context: DeliveryContext = {
    delivery,
    order: null,
    history: null,
    orderError: "",
    historyError: "",
  };

  if (!canReadOrder) return context;

  try {
    const response = await request(
      "/orders/" + id.parse(delivery.orderId),
      orderResponseSchema,
      {
        accessToken,
        signal,
        cache: "no-store",
      }
    );

    const order = response.data.order;

    if (
      order.id !== delivery.orderId ||
      order.businessId !== businessId ||
      order.location.id !== order.locationId ||
      order.serviceType !== "DELIVERY"
    ) {
      throw new Error(
        "La orden recibida no corresponde a este domicilio."
      );
    }

    context.order = order;
  } catch (cause) {
    signal.throwIfAborted();
    context.orderError = deliveryError(cause);
    return context;
  }

  if (context.order.status === "CONFIRMED" && !canReadKitchen) {
    context.historyError =
      "No tienes permiso para consultar el seguimiento de cocina.";

    return context;
  }

  if (context.order.status === "CONFIRMED") {
    try {
      context.history = await getOrderKitchenHistory(
        accessToken,
        {
          businessId,
          location: context.order.location,
        },
        context.order.id,
        signal
      );
    } catch (cause) {
      signal.throwIfAborted();
      context.historyError = deliveryError(cause);
    }
  }

  return context;
}

export function assignDelivery(
  value: string,
  body: Assignment,
  accessToken: string,
  signal: AbortSignal
) {
  const input =
    body.deliveryMode === "INTERNAL"
      ? {
          deliveryMode: body.deliveryMode,
          driverMembershipId: id.parse(body.driverMembershipId),
          externalProviderName: null,
        }
      : {
          deliveryMode: body.deliveryMode,
          driverMembershipId: null,
          externalProviderName: z
            .string()
            .trim()
            .min(1)
            .max(150)
            .parse(body.externalProviderName),
        };

  return request(
    "/deliveries/public-order-requests/" +
      id.parse(value) +
      "/configure",
    deliveryResponse,
    {
      method: "POST",
      body: input,
      accessToken,
      signal,
    }
  );
}

export function advanceDelivery(
  value: string,
  action: DeliveryAction,
  accessToken: string,
  signal: AbortSignal
) {
  return request(
    "/deliveries/" + id.parse(value) + "/" + action,
    deliveryResponse,
    {
      method: "POST",
      accessToken,
      signal,
    }
  );
}

export function staleDelivery(): never {
  throw new ApiError(
    409,
    "INVALID_DELIVERY_TRANSITION",
    "El domicilio cambió. Actualiza antes de continuar."
  );
}

const preparationResponse = z.object({
  status: z.literal("success"),
  data: z.object({
    preparation: z.object({
      deliveryId: id,
      deliveryStatus: z.enum(["PENDING_ASSIGNMENT", "ASSIGNED"]),
      orderId: id,
      orderStatus: z.literal("CONFIRMED"),
      kitchenWorkflowMode: z.literal("PRINT_ONLY"),
      preparationStatus: z.literal("READY"),
      alreadyReady: z.boolean(),
      readyAt: z.iso.datetime({ offset: true }),
      updatedItemCount: z.number().int().nonnegative(),
      items: z
        .array(
          z.object({
            kitchenTicketId: id,
            kitchenTicketItemId: id,
            orderItemId: id,
            preparationStatus: z.literal("READY"),
            readyAt: z.iso.datetime({ offset: true }),
          })
        )
        .min(1),
    }),
  }),
});

export async function confirmDeliveryPreparation(
  deliveryId: string,
  orderId: string,
  accessToken: string,
  signal: AbortSignal
) {
  const result = await request(
    "/deliveries/" + id.parse(deliveryId) + "/confirm-preparation",
    preparationResponse,
    {
      method: "POST",
      accessToken,
      signal,
      body: { confirmed: true },
    }
  );

  const preparation = result.data.preparation;

  if (
    preparation.deliveryId !== deliveryId ||
    preparation.orderId !== orderId
  ) {
    throw new Error(
      "La respuesta no corresponde al domicilio. Consulta su estado antes de repetir."
    );
  }

  invalidateRelated(accessToken, { deliveryId, orderId });

  return preparation;
}

export function manualPreparationState(context: DeliveryContext) {
  const { delivery, order, history } = context;

  const applicable =
    !!order &&
    order.id === delivery.orderId &&
    order.serviceType === "DELIVERY" &&
    order.kitchenWorkflowMode === "PRINT_ONLY" &&
    order.status === "CONFIRMED" &&
    order.paymentStatus === "VERIFIED" &&
    ["PENDING_ASSIGNMENT", "ASSIGNED"].includes(delivery.status);

  if (
    !applicable ||
    !order ||
    !history ||
    context.orderError ||
    context.historyError ||
    history.orderId !== order.id
  ) {
    return { applicable, valid: false, ready: false };
  }

  const active = order.items.filter(
    (item) => item.status === "ACTIVE"
  );

  const entries = history.tickets.flatMap((ticket) =>
    ticket.items.map((item) => ({
      ...item,
      ticketStatus: ticket.status,
    }))
  );

  const valid =
    active.length > 0 &&
    active.every((item) => {
      const matches = entries.filter(
        (entry) => entry.orderItemId === item.id
      );

      return (
        matches.length === 1 &&
        matches[0].ticketStatus !== "CANCELLED" &&
        matches[0].quantity === item.quantity &&
        ["PENDING", "IN_PREPARATION", "READY"].includes(
          matches[0].preparationStatus
        )
      );
    });

  const ready =
    valid &&
    active.every((item) =>
      entries.some(
        (entry) =>
          entry.orderItemId === item.id &&
          entry.preparationStatus === "READY"
      )
    );

  return { applicable, valid, ready };
}
