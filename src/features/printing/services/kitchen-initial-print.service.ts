import {
  readKitchenPrintChoice,
  resetKitchenPrintChoice,
} from "./kitchen-print-choice.service";
import { z } from "zod";

import type { AuthSession } from "../../auth/types/auth.types";
import { hasEveryPermission } from "../../auth/utils/permissions";

import {
  confirmSalesOrder,
  getOrder,
  type SalesScope,
} from "../../sales/services/sales.service";

import { getOrderKitchenHistory } from "../../sales/services/sales-history.service";
import { createKitchenPrintApi } from "../../kitchen-flow/kitchen-flow.service";
import { readKitchenWidthCorrection } from "./kitchen-width-correction.service";

import {
  getPrintTriggerSettings,
  printTriggerMessage,
  requestPrintTrigger,
} from "./print-trigger.service";

const changedEvent = "sazora:kitchen-initial-print-changed";

const ticketSchema = z.object({
  id: z.string(),
  version: z.number().int().positive(),
  printId: z.string().optional(),
  requestKey: z.string().optional(),
  jobId: z.string().optional(),
  outcome: z.string().optional(),
  message: z.string().optional(),
});

const intentionSchema = z.object({
  userId: z.string(),
  businessId: z.string(),
  membershipId: z.string(),
  locationId: z.string(),
  orderId: z.string(),
  action: z.literal("INITIAL_CONFIRMATION"),
  printKitchen: z.boolean().optional(),
  enabled: z.boolean().nullable(),
  paperWidth: z.union([z.literal(58), z.literal(80)]).nullable(),
  state: z.enum(["PENDING", "DONE", "REVIEW"]),
  tickets: z.array(ticketSchema),
  message: z.string(),
});

type Intention = z.infer<typeof intentionSchema>;

const locks = new Set<string>();

function storageKey(session: AuthSession, locationId: string, orderId: string) {
  return (
    "sazora.kitchen-initial-print.v1:" +
    JSON.stringify([
      session.user.id,
      session.business.id,
      session.membership.id,
      locationId,
      orderId,
    ])
  );
}

function save(key: string, intention: Intention) {
  localStorage.setItem(key, JSON.stringify(intentionSchema.parse(intention)));

  window.dispatchEvent(new Event(changedEvent));
}

export function readInitialKitchenPrint(
  session: AuthSession,
  locationId: string,
  orderId: string,
): Intention | null {
  const raw = localStorage.getItem(storageKey(session, locationId, orderId));

  if (!raw) return null;

  const value = intentionSchema.parse(JSON.parse(raw));

  if (
    value.userId !== session.user.id ||
    value.businessId !== session.business.id ||
    value.membershipId !== session.membership.id ||
    value.locationId !== locationId ||
    value.orderId !== orderId
  ) {
    throw new Error("La solicitud no corresponde a la sesión actual.");
  }

  return value;
}

export function subscribeInitialKitchenPrint(listener: () => void) {
  window.addEventListener(changedEvent, listener);
  window.addEventListener("storage", listener);

  return () => {
    window.removeEventListener(changedEvent, listener);
    window.removeEventListener("storage", listener);
  };
}

async function processIntention(
  session: AuthSession,
  scope: SalesScope,
  intention: Intention,
): Promise<string> {
  if (intention.printKitchen === false) return intention.message;
  const widthCorrection = readKitchenWidthCorrection(
    session,
    intention.locationId,
    intention.orderId,
  );

  if (widthCorrection) {
    return (
      "La solicitud original se conserva como sustituida por " +
      "corrección de ancho. La nueva solicitud de 80 mm espera " +
      "autorización; no se ha enviado a impresión."
    );
  }
  const key = storageKey(session, intention.locationId, intention.orderId);

  if (locks.has(key)) {
    return "La solicitud de impresión ya se está procesando.";
  }

  if (intention.state === "DONE") {
    return intention.message;
  }

  locks.add(key);

  try {
    if (
      !hasEveryPermission(session, [
        "print.jobs.read",
        "print.jobs.create",
        "kitchen.tickets.read",
        "orders.read",
      ])
    ) {
      throw new Error(
        "El pedido está guardado. Faltan permisos para consultar la configuración o solicitar la impresión.",
      );
    }

    const signal = new AbortController().signal;

    // Una configuración desconocida se resuelve únicamente
    // al procesar esta intención, nunca recorriendo el historial.
    if (intention.enabled === null || intention.paperWidth === null) {
      const settings = await getPrintTriggerSettings(
        session,
        scope.location.id,
        signal,
      );

      intention.enabled = settings.kitchenAutoPrintEnabled;
      intention.paperWidth = settings.kitchenPaperWidth;
      save(key, intention);
    }

    if (!intention.enabled) {
      intention.state = "DONE";
      intention.message =
        "Pedido confirmado. La impresión automática de cocina está desactivada.";
      save(key, intention);
      return intention.message;
    }

    const order = await getOrder(
      session.accessToken,
      intention.orderId,
      scope,
      signal,
    );

    if (order.status !== "CONFIRMED" && order.status !== "DELIVERED") {
      throw new Error(
        "La orden no está confirmada o entregada. Revisa su estado; no se repetirá la confirmación.",
      );
    }

    if (
      order.kitchenWorkflowMode !== "PRINT_ONLY" &&
      order.kitchenWorkflowMode !== "PRINT_AND_SCREEN"
    ) {
      throw new Error(
        "El modo persistido de la orden no permite esta impresión.",
      );
    }

    const history = await getOrderKitchenHistory(
      session.accessToken,
      scope,
      intention.orderId,
      signal,
    );

    // Si se perdió la respuesta comercial, solo recuperamos
    // la primera versión. Nunca imprimimos versiones nuevas
    // atribuyéndolas a la confirmación original.
    if (intention.tickets.length === 0) {
      if (history.tickets.some((ticket) => ticket.currentVersion !== 1)) {
        throw new Error(
          "La orden ya tiene modificaciones. La impresión inicial requiere revisión para no imprimir una versión equivocada.",
        );
      }

      intention.tickets = history.tickets.map((ticket) => ({
        id: ticket.id,
        version: ticket.currentVersion,
      }));

      save(key, intention);
    }

    const api = createKitchenPrintApi(session.accessToken, scope);

    for (const selected of intention.tickets) {
      // Un trabajo ya recuperado o encolado no se solicita
      // nuevamente desde esta recuperación.
      if (selected.outcome === "QUEUED" || selected.outcome === "EXISTING") {
        continue;
      }

      const ticket = history.tickets.find((entry) => entry.id === selected.id);

      if (
        !ticket ||
        selected.version !== 1 ||
        ticket.currentVersion !== selected.version
      ) {
        throw new Error(
          "La comanda cambió de versión. Requiere revisión; no se imprimirá automáticamente otra versión.",
        );
      }

      const sourceTicket = {
        id: ticket.id,
        orderId: intention.orderId,
        preparationAreaId: ticket.preparationAreaId,
        preparationAreaName: ticket.preparationAreaName,
        currentVersion: selected.version,
      };

      if (!selected.printId) {
        let records = await api.history(sourceTicket);

        let document = records.find(
          (record) =>
            record.ticketVersion === selected.version &&
            record.printType === "INITIAL",
        );

        if (!document) {
          try {
            document = await api.initial(sourceTicket);
          } catch (cause) {
            // Timeout o registro concurrente: consultar primero.
            // Nunca usar reprint para recuperar la respuesta.
            records = await api.history(sourceTicket);

            document = records.find(
              (record) =>
                record.ticketVersion === selected.version &&
                record.printType === "INITIAL",
            );

            if (!document) throw cause;
          }
        }

        if (
          document.kitchenTicketId !== selected.id ||
          document.ticketVersion !== selected.version ||
          document.printType !== "INITIAL"
        ) {
          throw new Error("El documento no corresponde a la versión inicial.");
        }

        selected.printId = document.id;

        // Persistir el documento antes de solicitar el trabajo.
        save(key, intention);
      }

      const result = await requestPrintTrigger(
        session,
        {
          trigger: "KITCHEN_DOCUMENT",
          source: {
            type: "KITCHEN_TICKET_PRINT",
            kitchenTicketId: selected.id,
            kitchenTicketPrintId: selected.printId,
          },
          paperWidth: intention.paperWidth,
        },
        signal,
      );

      selected.requestKey = result.requestKey;
      selected.jobId = result.job?.jobId;
      selected.outcome = result.outcome;
      selected.message = printTriggerMessage(result);

      save(key, intention);
    }

    const blocked = intention.tickets.some(
      (ticket) => ticket.outcome === "BLOCKED" || ticket.outcome === "SKIPPED",
    );

    intention.state = blocked ? "REVIEW" : "DONE";

    intention.message =
      intention.tickets.length === 0
        ? "Pedido confirmado. La API no devolvió comandas para imprimir."
        : intention.tickets
            .map(
              (ticket) =>
                `Comanda #${ticket.id}: ${ticket.message ?? "pendiente de revisión"}`,
            )
            .join(" ");

    save(key, intention);

    return intention.message;
  } catch (cause) {
    intention.state = "REVIEW";
    intention.message =
      "Pedido guardado. Impresión pendiente de revisión. " +
      (cause instanceof Error
        ? cause.message
        : "No fue posible confirmar el resultado.");

    try {
      save(key, intention);
    } catch {
      return intention.message + " No pudimos actualizar el registro local.";
    }

    return intention.message;
  } finally {
    locks.delete(key);
  }
}

export async function resumeInitialKitchenPrint(
  session: AuthSession,
  scope: SalesScope,
  orderId: string,
) {
  const intention = readInitialKitchenPrint(
    session,
    scope.location.id,
    orderId,
  );

  if (!intention) {
    return "No existe una solicitud inicial pendiente.";
  }

  return processIntention(session, scope, intention);
}

export async function confirmWithInitialKitchenPrint(
  session: AuthSession,
  scope: SalesScope,
  orderId: string,
  printKitchen = readKitchenPrintChoice(session, scope.location.id, orderId),
) {
  const key = storageKey(session, scope.location.id, orderId);

  const intention: Intention = {
    userId: session.user.id,
    businessId: session.business.id,
    membershipId: session.membership.id,
    locationId: scope.location.id,
    orderId,
    action: "INITIAL_CONFIRMATION",
    printKitchen,
    enabled: printKitchen ? null : false,
    paperWidth: null,
    state: printKitchen ? "PENDING" : "DONE",
    tickets: [],
    message: printKitchen
      ? "Confirmación iniciada; impresión pendiente."
      : "Impresión de comanda omitida por elección.",
  };

  // Antes de la operación comercial. Si falla este guardado,
  // la confirmación todavía no se ha enviado.
  save(key, intention);

  if (printKitchen) {
    try {
      const settings = await getPrintTriggerSettings(
        session,
        scope.location.id,
        new AbortController().signal,
      );

      intention.enabled = settings.kitchenAutoPrintEnabled;
      intention.paperWidth = settings.kitchenPaperWidth;
      save(key, intention);
    } catch {
      // Una falla de configuración no se presenta como
      // una confirmación comercial fallida.
      intention.message = "Configuración de impresión pendiente de consultar.";
      save(key, intention);
    }
  }

  // Esta operación se ejecuta una sola vez.
  // Si su respuesta se pierde, la intención permanece guardada.
  const result = await confirmSalesOrder(session.accessToken, orderId, scope);

  resetKitchenPrintChoice(session, scope.location.id, orderId);

  intention.tickets = result.kitchenTickets.map((ticket) => ({
    id: ticket.id,
    version: ticket.currentVersion,
  }));

  // Desde aquí, una falla de impresión no debe rechazar
  // la confirmación comercial que ya fue exitosa.
  let printingNotice: string;

  try {
    save(key, intention);
    printingNotice = await processIntention(session, scope, intention);
  } catch {
    printingNotice =
      "Pedido confirmado. No pudimos completar el registro de impresión; requiere revisión.";
  }

  return {
    ...result,
    printingNotice,
  };
}
