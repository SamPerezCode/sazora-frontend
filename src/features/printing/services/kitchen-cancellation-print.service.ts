import { z } from "zod";

import { ApiError, request } from "../../../lib/http/client";
import type { AuthSession } from "../../auth/types/auth.types";

import {
  cancelOrder,
  cancelOrderItem,
  cancelOrderItemQuantity,
  getOrder,
  type SalesScope,
} from "../../sales/services/sales.service";

import { getOrderKitchenHistory } from "../../sales/services/sales-history.service";

import { kitchenPrintResponseSchema } from "../../kitchen-flow/kitchen-flow.schema";

import {
  getPrintTriggerSettings,
  printTriggerMessage,
  requestPrintTrigger,
} from "./print-trigger.service";

const eventName = "sazora:kitchen-cancellation-print-changed";

const targetSchema = z.object({
  id: z.string(),
  version: z.number().int().positive(),
  printId: z.string().optional(),
  jobId: z.string().optional(),
  requestKey: z.string().optional(),
  outcome: z.string().optional(),
  message: z.string().optional(),
});

const intentionSchema = z.object({
  id: z.string(),
  owner: z.string(),
  orderId: z.string(),
  action: z.enum(["ORDER", "ITEM", "QUANTITY", "SAVED"]),
  reason: z.string(),
  createdAt: z.string(),
  confirmed: z.boolean(),
  state: z.enum(["PENDING", "REVIEW", "DONE"]),
  enabled: z.boolean().nullable(),
  paperWidth: z.union([z.literal(58), z.literal(80)]).nullable(),
  targets: z.array(targetSchema),
  message: z.string(),
});

type Intention = z.infer<typeof intentionSchema>;

type ChangedTicket = {
  kitchenTicketId: string;
  kitchenTicketVersion: number;
};

const locks = new Set<string>();

function owner(
  session: AuthSession,
  scope: SalesScope,
  orderId: string
) {
  return JSON.stringify([
    session.user.id,
    session.business.id,
    session.membership.id,
    scope.location.id,
    orderId,
  ]);
}

function prefix(
  session: AuthSession,
  scope: SalesScope,
  orderId: string
) {
  return `sazora.kitchen-cancellation.v1:${owner(
    session,
    scope,
    orderId
  )}:`;
}

function save(
  session: AuthSession,
  scope: SalesScope,
  intention: Intention
) {
  localStorage.setItem(
    prefix(session, scope, intention.orderId) + intention.id,
    JSON.stringify(intentionSchema.parse(intention))
  );

  window.dispatchEvent(new Event(eventName));
}

export function readCancellationPrints(
  session: AuthSession,
  scope: SalesScope,
  orderId: string
) {
  const start = prefix(session, scope, orderId);
  const records: Intention[] = [];

  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (!key?.startsWith(start)) continue;

    const raw = localStorage.getItem(key);
    if (!raw) continue;

    const record = intentionSchema.parse(JSON.parse(raw));

    if (
      record.owner !== owner(session, scope, orderId) ||
      record.orderId !== orderId
    ) {
      throw new Error(
        "La solicitud de impresión pertenece a otro contexto."
      );
    }

    records.push(record);
  }

  return records.sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
}

export function subscribeCancellationPrints(listener: () => void) {
  window.addEventListener(eventName, listener);
  window.addEventListener("storage", listener);

  return () => {
    window.removeEventListener(eventName, listener);
    window.removeEventListener("storage", listener);
  };
}

function selectTargets(rows: ChangedTicket[]) {
  return [
    ...new Map(
      rows
        .filter((row) => row.kitchenTicketVersion > 1)
        .map((row) => [
          row.kitchenTicketId,
          {
            id: row.kitchenTicketId,
            version: row.kitchenTicketVersion,
          },
        ])
    ).values(),
  ];
}

async function processCancellation(
  session: AuthSession,
  scope: SalesScope,
  intention: Intention
): Promise<string> {
  if (intention.state === "DONE") return intention.message;

  const key =
    prefix(session, scope, intention.orderId) + intention.id;

  if (locks.has(key)) {
    return "La impresión ya se está procesando.";
  }

  locks.add(key);

  try {
    if (!intention.confirmed) {
      throw new Error(
        "No se recibió una confirmación suficiente de la cancelación. Revisa el estado real de la cuenta; no repitas la cancelación para imprimir."
      );
    }

    if (!intention.targets.length) {
      intention.state = "DONE";
      intention.message =
        "Cancelación guardada. No hay versiones de cocina afectadas para imprimir.";

      save(session, scope, intention);
      return intention.message;
    }

    const signal = new AbortController().signal;

    if (intention.enabled === null || intention.paperWidth === null) {
      const settings = await getPrintTriggerSettings(
        session,
        scope.location.id,
        signal
      );

      intention.enabled = settings.kitchenAutoPrintEnabled;
      intention.paperWidth = settings.kitchenPaperWidth;

      save(session, scope, intention);
    }

    if (!intention.enabled) {
      intention.state = "DONE";
      intention.message =
        "Cancelación guardada. La impresión automática está desactivada.";

      save(session, scope, intention);
      return intention.message;
    }

    const [order, history] = await Promise.all([
      getOrder(session.accessToken, intention.orderId, scope, signal),
      getOrderKitchenHistory(
        session.accessToken,
        scope,
        intention.orderId,
        signal
      ),
    ]);

    if (
      !["CONFIRMED", "DELIVERED", "CANCELLED"].includes(order.status)
    ) {
      throw new Error(
        "El estado actual de la orden requiere revisión."
      );
    }

    if (
      history.kitchenWorkflowMode !== "PRINT_ONLY" &&
      history.kitchenWorkflowMode !== "PRINT_AND_SCREEN"
    ) {
      throw new Error(
        "El modo persistido de cocina requiere revisión."
      );
    }

    for (const target of intention.targets) {
      // Nunca reiniciar un trabajo ya solicitado.
      if (
        target.outcome === "QUEUED" ||
        target.outcome === "EXISTING"
      ) {
        continue;
      }

      const ticket = history.tickets.find(
        (entry) => entry.id === target.id
      );

      if (
        !ticket ||
        target.version <= 1 ||
        ticket.currentVersion !== target.version
      ) {
        throw new Error(
          "La comanda cambió de versión. Revisa el documento antes de imprimir."
        );
      }

      if (
        order.status === "CANCELLED" &&
        !ticket.items.every(
          (item) => item.preparationStatus === "CANCELLED"
        )
      ) {
        throw new Error(
          "La orden está cancelada, pero las líneas del área no coinciden. Requiere revisión."
        );
      }

      if (!target.printId) {
        let document = ticket.prints.find(
          (record) =>
            record.ticketVersion === target.version &&
            record.printType === "MODIFICATION"
        );

        if (!document) {
          try {
            const response = await request(
              `/kitchen-tickets/${target.id}/prints`,
              kitchenPrintResponseSchema,
              {
                method: "POST",
                accessToken: session.accessToken,
                signal,
                body: {
                  reason: intention.reason,
                  printerName: null,
                },
              }
            );

            document = response.data.print;
          } catch (cause) {
            // Recuperar el documento si se perdió la respuesta.
            // No solicitar una reimpresión.
            const recovered = await getOrderKitchenHistory(
              session.accessToken,
              scope,
              intention.orderId,
              signal
            );

            document = recovered.tickets
              .find((entry) => entry.id === target.id)
              ?.prints.find(
                (record) =>
                  record.ticketVersion === target.version &&
                  record.printType === "MODIFICATION"
              );

            if (!document) throw cause;
          }
        }

        if (
          document.kitchenTicketId !== target.id ||
          document.ticketVersion !== target.version ||
          document.printType !== "MODIFICATION"
        ) {
          throw new Error(
            "El documento no corresponde a esta cancelación."
          );
        }

        target.printId = document.id;
        save(session, scope, intention);
      }

      const result = await requestPrintTrigger(
        session,
        {
          trigger: "KITCHEN_DOCUMENT",
          source: {
            type: "KITCHEN_TICKET_PRINT",
            kitchenTicketId: target.id,
            kitchenTicketPrintId: target.printId,
          },
          paperWidth: intention.paperWidth,
        },
        signal
      );

      target.jobId = result.job?.jobId;
      target.requestKey = result.requestKey;
      target.outcome = result.outcome;
      target.message = printTriggerMessage(result);

      save(session, scope, intention);
    }

    intention.state = intention.targets.some(
      (target) =>
        target.outcome === "BLOCKED" || target.outcome === "SKIPPED"
    )
      ? "REVIEW"
      : "DONE";

    intention.message = intention.targets
      .map(
        (target) =>
          `Comanda #${target.id}, versión ${target.version}: ${target.message}`
      )
      .join(" ");

    save(session, scope, intention);
    return intention.message;
  } catch (cause) {
    intention.state = "REVIEW";
    intention.message =
      "Impresión de cancelación pendiente de revisión. " +
      (cause instanceof Error
        ? cause.message
        : "No pudimos confirmar el resultado.");

    try {
      save(session, scope, intention);
    } catch {
      return (
        intention.message +
        " No pudimos actualizar el registro local."
      );
    }

    return intention.message;
  } finally {
    locks.delete(key);
  }
}

async function cancelWithPrinting<T>(
  session: AuthSession,
  scope: SalesScope,
  orderId: string,
  action: Intention["action"],
  reason: string,
  work: () => Promise<T>,
  changed: (value: T) => ChangedTicket[]
) {
  const intention: Intention = {
    id: crypto.randomUUID(),
    owner: owner(session, scope, orderId),
    orderId,
    action,
    reason: reason.trim(),
    createdAt: new Date().toISOString(),
    confirmed: false,
    state: "PENDING",
    enabled: null,
    paperWidth: null,
    targets: [],
    message: "Cancelación iniciada; impresión pendiente.",
  };

  try {
    const settings = await getPrintTriggerSettings(
      session,
      scope.location.id,
      new AbortController().signal
    );

    intention.enabled = settings.kitchenAutoPrintEnabled;
    intention.paperWidth = settings.kitchenPaperWidth;
  } catch {
    // No suponer un ancho si falla la configuración.
    // Se consultará al recuperar la impresión.
  }

  try {
    save(session, scope, intention);
  } catch {
    throw new ApiError(
      400,
      "CANCELLATION_NOT_SENT",
      "No se pudo guardar la solicitud local. La cancelación no se envió."
    );
  }

  // Única operación comercial.
  const value = await work();

  let printingMessage =
    "Cancelación guardada. Impresión pendiente de revisión.";

  try {
    intention.confirmed = true;
    intention.targets = selectTargets(changed(value));

    save(session, scope, intention);

    printingMessage = await processCancellation(
      session,
      scope,
      intention
    );
  } catch {
    // El éxito comercial no se cambia por una falla posterior.
  }

  return { value, printingMessage };
}

export function cancelWholeOrderWithPrint(
  session: AuthSession,
  scope: SalesScope,
  orderId: string,
  reason: string
) {
  return cancelWithPrinting(
    session,
    scope,
    orderId,
    "ORDER",
    reason,
    () => cancelOrder(session.accessToken, orderId, reason),
    (result) => result.cancellation.cancelledItems
  );
}

export function cancelWholeItemWithPrint(
  session: AuthSession,
  scope: SalesScope,
  orderId: string,
  itemId: string,
  reason: string
) {
  return cancelWithPrinting(
    session,
    scope,
    orderId,
    "ITEM",
    reason,
    () =>
      cancelOrderItem(session.accessToken, orderId, itemId, reason),
    (result) => [result]
  );
}

export function cancelQuantityWithPrint(
  session: AuthSession,
  scope: SalesScope,
  orderId: string,
  itemId: string,
  quantity: number,
  reason: string
) {
  return cancelWithPrinting(
    session,
    scope,
    orderId,
    "QUANTITY",
    reason,
    () =>
      cancelOrderItemQuantity(
        session.accessToken,
        orderId,
        itemId,
        quantity,
        reason
      ),
    (result) => [result]
  );
}

export async function resumeCancellationPrint(
  session: AuthSession,
  scope: SalesScope,
  orderId: string,
  intentionId: string
) {
  const intention = readCancellationPrints(
    session,
    scope,
    orderId
  ).find((entry) => entry.id === intentionId);

  if (!intention) {
    throw new Error("No se encontró la solicitud.");
  }

  return processCancellation(session, scope, intention);
}

// Para recuperar explícitamente una cancelación completa
// de producto ya guardada antes de esta integración.
export async function printSavedCancellation(
  session: AuthSession,
  scope: SalesScope,
  orderId: string,
  ticketId: string
) {
  const signal = new AbortController().signal;

  const [order, history] = await Promise.all([
    getOrder(session.accessToken, orderId, scope, signal),
    getOrderKitchenHistory(
      session.accessToken,
      scope,
      orderId,
      signal
    ),
  ]);

  const ticket = history.tickets.find(
    (entry) => entry.id === ticketId
  );

  if (!ticket || ticket.currentVersion <= 1) {
    throw new Error(
      "No se encontró una modificación de cancelación."
    );
  }

  const reasons = ticket.items
    .filter((item) => item.preparationStatus === "CANCELLED")
    .map((item) =>
      order.items
        .find((entry) => entry.id === item.orderItemId)
        ?.cancellationReason?.trim()
    )
    .filter((value): value is string => !!value);

  if (!reasons.length) {
    throw new Error(
      "No se pudo recuperar el motivo real. Revisa la cancelación antes de imprimir."
    );
  }

  const existing = readCancellationPrints(
    session,
    scope,
    orderId
  ).find((entry) =>
    entry.targets.some(
      (target) =>
        target.id === ticket.id &&
        target.version === ticket.currentVersion
    )
  );

  if (existing) {
    return processCancellation(session, scope, existing);
  }

  // No atribuir una modificación anterior de adición
  // a una cancelación posterior.
  const document = ticket.prints.find(
    (record) =>
      record.ticketVersion === ticket.currentVersion &&
      record.printType === "MODIFICATION"
  );

  if (document) {
    throw new Error(
      "Esta versión ya tiene un documento registrado. Antes de solicitar impresión, comprueba si tiene un trabajo asociado."
    );
  }

  const settings = await getPrintTriggerSettings(
    session,
    scope.location.id,
    signal
  );

  const intention: Intention = {
    id: `saved-${ticket.id}-${ticket.currentVersion}`,
    owner: owner(session, scope, orderId),
    orderId,
    action: "SAVED",
    reason: Array.from(new Set(reasons)).join(" · "),
    createdAt: new Date().toISOString(),
    confirmed: true,
    state: "PENDING",
    enabled: settings.kitchenAutoPrintEnabled,
    paperWidth: settings.kitchenPaperWidth,
    targets: [
      {
        id: ticket.id,
        version: ticket.currentVersion,
      },
    ],
    message: "Impresión solicitada desde la cancelación guardada.",
  };

  save(session, scope, intention);
  return processCancellation(session, scope, intention);
}
