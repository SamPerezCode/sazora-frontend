import {
  readKitchenPrintChoice,
  resetKitchenPrintChoice,
} from "./kitchen-print-choice.service";
import { z } from "zod";

import { request } from "../../../lib/http/client";
import type { AuthSession } from "../../auth/types/auth.types";

import {
  addSalesOrderItems,
  type SalesScope,
} from "../../sales/services/sales.service";

import type { CreateOrderInput } from "../../sales/schemas/sales.schema";
import { getOrderKitchenHistory } from "../../sales/services/sales-history.service";
import { createKitchenPrintApi } from "../../kitchen-flow/kitchen-flow.service";

import {
  getPrintTriggerSettings,
  printTriggerMessage,
  requestPrintTrigger,
} from "./print-trigger.service";

const eventName = "sazora:kitchen-addition-print-changed";

const targetSchema = z.object({
  id: z.string(),
  version: z.number().int().positive(),
  printId: z.string().optional(),
  requestKey: z.string().optional(),
  jobId: z.string().optional(),
  outcome: z.string().optional(),
  message: z.string().optional(),
});

const intentionSchema = z.object({
  id: z.string(),
  owner: z.string(),
  orderId: z.string(),
  createdAt: z.string(),
  state: z.enum(["PENDING", "REVIEW", "DONE"]),
  before: z.record(z.string(), z.number()).nullable(),
  addedIds: z.array(z.string()),
  printKitchen: z.boolean().optional(),
  enabled: z.boolean().nullable(),
  paperWidth: z.union([z.literal(58), z.literal(80)]).nullable(),
  targets: z.array(targetSchema),
  message: z.string(),
});

type Intention = z.infer<typeof intentionSchema>;

const locks = new Set<string>();

function ownerKey(session: AuthSession, scope: SalesScope, orderId: string) {
  return JSON.stringify([
    session.user.id,
    session.business.id,
    session.membership.id,
    scope.location.id,
    orderId,
  ]);
}

function prefix(session: AuthSession, scope: SalesScope, orderId: string) {
  return `sazora.kitchen-addition.v1:${ownerKey(session, scope, orderId)}:`;
}

function save(session: AuthSession, scope: SalesScope, intention: Intention) {
  localStorage.setItem(
    prefix(session, scope, intention.orderId) + intention.id,
    JSON.stringify(intentionSchema.parse(intention)),
  );

  window.dispatchEvent(new Event(eventName));
}

export function readAdditionPrints(
  session: AuthSession,
  scope: SalesScope,
  orderId: string,
) {
  const start = prefix(session, scope, orderId);
  const result: Intention[] = [];

  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (!key?.startsWith(start)) continue;

    const raw = localStorage.getItem(key);
    if (!raw) continue;

    const value = intentionSchema.parse(JSON.parse(raw));

    if (
      value.owner !== ownerKey(session, scope, orderId) ||
      value.orderId !== orderId
    ) {
      throw new Error("La impresión pertenece a otro contexto.");
    }

    result.push(value);
  }

  return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function subscribeAdditionPrints(listener: () => void) {
  window.addEventListener(eventName, listener);
  window.addEventListener("storage", listener);

  return () => {
    window.removeEventListener(eventName, listener);
    window.removeEventListener("storage", listener);
  };
}

async function processAddition(
  session: AuthSession,
  scope: SalesScope,
  intention: Intention,
): Promise<string> {
  if (intention.printKitchen === false || intention.state === "DONE")
    return intention.message;

  const lockKey = prefix(session, scope, intention.orderId) + intention.id;

  if (locks.has(lockKey)) {
    return "La impresión de esta adición está en proceso.";
  }

  locks.add(lockKey);

  try {
    const signal = new AbortController().signal;

    if (intention.enabled === null || intention.paperWidth === null) {
      const settings = await getPrintTriggerSettings(
        session,
        scope.location.id,
        signal,
      );

      intention.enabled = settings.kitchenAutoPrintEnabled;
      intention.paperWidth = settings.kitchenPaperWidth;
      save(session, scope, intention);
    }

    if (!intention.enabled) {
      intention.state = "DONE";
      intention.message =
        "Adición guardada. La impresión automática está desactivada.";

      save(session, scope, intention);
      return intention.message;
    }

    const history = await getOrderKitchenHistory(
      session.accessToken,
      scope,
      intention.orderId,
      signal,
    );

    if (
      history.kitchenWorkflowMode !== "PRINT_ONLY" &&
      history.kitchenWorkflowMode !== "PRINT_AND_SCREEN"
    ) {
      throw new Error("El modo de cocina requiere revisión.");
    }

    if (intention.targets.length === 0) {
      if (!intention.before || !intention.addedIds.length) {
        throw new Error(
          "No se pudo identificar con certeza qué productos se guardaron. Revisa la cuenta; no vuelvas a enviar la adición.",
        );
      }

      const before = intention.before;

      intention.targets = history.tickets
        .filter((ticket) =>
          ticket.items.some((item) =>
            intention.addedIds.includes(item.orderItemId),
          ),
        )
        .map((ticket) => {
          const expected = (before[ticket.id] ?? 0) + 1;

          if (ticket.currentVersion !== expected) {
            throw new Error(
              "La comanda cambió nuevamente. Revisa la versión antes de imprimir.",
            );
          }

          return {
            id: ticket.id,
            version: expected,
          };
        });

      if (!intention.targets.length) {
        throw new Error(
          "Todavía no se identifican las comandas de la adición.",
        );
      }

      save(session, scope, intention);
    }

    const api = createKitchenPrintApi(session.accessToken, scope);

    for (const target of intention.targets) {
      if (target.outcome === "QUEUED" || target.outcome === "EXISTING") {
        continue;
      }

      const ticket = history.tickets.find((entry) => entry.id === target.id);

      if (!ticket || ticket.currentVersion !== target.version) {
        throw new Error(
          "La versión pendiente ya cambió. No se imprimirá otra versión automáticamente.",
        );
      }

      const sourceTicket = {
        id: ticket.id,
        orderId: intention.orderId,
        preparationAreaId: ticket.preparationAreaId,
        preparationAreaName: ticket.preparationAreaName,
        currentVersion: target.version,
      };

      if (!target.printId) {
        const expectedType = target.version === 1 ? "INITIAL" : "MODIFICATION";

        let records = await api.history(sourceTicket);

        let document = records.find(
          (record) =>
            record.ticketVersion === target.version &&
            record.printType === expectedType,
        );

        if (!document) {
          try {
            document = await api.initial(sourceTicket);
          } catch (cause) {
            // Recuperar una respuesta perdida sin reimprimir.
            records = await api.history(sourceTicket);

            document = records.find(
              (record) =>
                record.ticketVersion === target.version &&
                record.printType === expectedType,
            );

            if (!document) throw cause;
          }
        }

        if (
          document.kitchenTicketId !== target.id ||
          document.ticketVersion !== target.version ||
          document.printType !== expectedType
        ) {
          throw new Error("El documento no corresponde a esta adición.");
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
        signal,
      );

      target.requestKey = result.requestKey;
      target.jobId = result.job?.jobId;
      target.outcome = result.outcome;
      target.message = printTriggerMessage(result);

      save(session, scope, intention);
    }

    intention.state = intention.targets.some(
      (target) => target.outcome === "BLOCKED" || target.outcome === "SKIPPED",
    )
      ? "REVIEW"
      : "DONE";

    intention.message = intention.targets
      .map(
        (target) =>
          `Comanda #${target.id}, versión ${target.version}: ${target.message}`,
      )
      .join(" ");

    save(session, scope, intention);
    return intention.message;
  } catch (cause) {
    intention.state = "REVIEW";
    intention.message =
      "Adición guardada. Impresión pendiente de revisión. " +
      (cause instanceof Error
        ? cause.message
        : "No pudimos confirmar la impresión.");

    try {
      save(session, scope, intention);
    } catch {
      return intention.message + " No pudimos actualizar el registro local.";
    }

    return intention.message;
  } finally {
    locks.delete(lockKey);
  }
}

export async function resumeAdditionPrint(
  session: AuthSession,
  scope: SalesScope,
  orderId: string,
  intentionId: string,
) {
  const intention = readAdditionPrints(session, scope, orderId).find(
    (entry) => entry.id === intentionId,
  );

  if (!intention) {
    throw new Error("No se encontró la solicitud de impresión.");
  }

  return processAddition(session, scope, intention);
}

export async function addItemsWithKitchenPrint(
  session: AuthSession,
  scope: SalesScope,
  orderId: string,
  items: CreateOrderInput["items"],
  printKitchen = readKitchenPrintChoice(session, scope.location.id, orderId),
) {
  if (!printKitchen) {
    const intention: Intention = {
      id: crypto.randomUUID(),
      owner: ownerKey(session, scope, orderId),
      orderId,
      createdAt: new Date().toISOString(),
      state: "DONE",
      before: null,
      addedIds: [],
      printKitchen: false,
      enabled: false,
      paperWidth: null,
      targets: [],
      message: "Impresión de esta adición omitida por elección.",
    };
    save(session, scope, intention);
    const added = await addSalesOrderItems(session.accessToken, orderId, items);
    intention.addedIds = added.map((item) => item.id);
    // The commercial addition succeeded; a local storage failure cannot ask the user to send it again.
    try {
      save(session, scope, intention);
    } catch {
      /* The pre-write opt-out remains saved. */
    }
    resetKitchenPrintChoice(session, scope.location.id, orderId);
    return {
      added,
      printingMessage: "Adiciones enviadas sin imprimir comanda.",
    };
  }
  const signal = new AbortController().signal;

  const [settingsResult, historyResult] = await Promise.allSettled([
    getPrintTriggerSettings(session, scope.location.id, signal),
    getOrderKitchenHistory(session.accessToken, scope, orderId, signal),
  ]);

  const intention: Intention = {
    id: crypto.randomUUID(),
    owner: ownerKey(session, scope, orderId),
    orderId,
    createdAt: new Date().toISOString(),
    state: "PENDING",
    before:
      historyResult.status === "fulfilled"
        ? Object.fromEntries(
            historyResult.value.tickets.map((ticket) => [
              ticket.id,
              ticket.currentVersion,
            ]),
          )
        : null,
    addedIds: [],
    enabled:
      settingsResult.status === "fulfilled"
        ? settingsResult.value.kitchenAutoPrintEnabled
        : null,
    paperWidth:
      settingsResult.status === "fulfilled"
        ? settingsResult.value.kitchenPaperWidth
        : null,
    targets: [],
    message: "Adición iniciada; impresión pendiente.",
  };

  // Persistir antes de modificar la orden.
  save(session, scope, intention);

  // No se repite este POST para recuperar una impresión.
  const added = await addSalesOrderItems(session.accessToken, orderId, items);

  let printingMessage = "Adición guardada. Impresión pendiente de revisión.";

  try {
    intention.addedIds = added.map((item) => item.id);
    save(session, scope, intention);

    printingMessage = await processAddition(session, scope, intention);
  } catch {
    // Una falla posterior no convierte el guardado en fallido.
  }

  resetKitchenPrintChoice(session, scope.location.id, orderId);
  return { added, printingMessage };
}

// Acción explícita para una modificación que ya estaba guardada.
// No agrega productos ni crea otro registro documental.
export async function printSavedAddition(
  session: AuthSession,
  scope: SalesScope,
  orderId: string,
  ticketId: string,
  printId: string,
) {
  const previous = readAdditionPrints(session, scope, orderId).find((entry) =>
    entry.targets.some(
      (target) => target.id === ticketId && target.printId === printId,
    ),
  );

  if (previous) {
    return processAddition(session, scope, previous);
  }

  const signal = new AbortController().signal;

  // Buscar evidencia previa de un trabajo en cualquier ancho.
  const jobsResponse = await request(
    `/print-jobs?locationId=${encodeURIComponent(scope.location.id)}&limit=100`,
    z.object({
      status: z.literal("success"),
      data: z.object({
        jobs: z.array(
          z.object({
            businessId: z.string(),
            locationId: z.string(),
            jobId: z.string(),
            state: z.string(),
            source: z.object({
              type: z.string(),
              kitchenTicketId: z.string().optional(),
              kitchenTicketPrintId: z.string().optional(),
            }),
          }),
        ),
      }),
    }),
    {
      accessToken: session.accessToken,
      signal,
      cache: "no-store",
    },
  );

  for (const job of jobsResponse.data.jobs) {
    if (
      job.businessId !== session.business.id ||
      job.locationId !== scope.location.id
    ) {
      throw new Error("El listado pertenece a otro contexto.");
    }
  }

  const existing = jobsResponse.data.jobs.find(
    (job) =>
      job.source.type === "KITCHEN_TICKET_PRINT" &&
      job.source.kitchenTicketId === ticketId &&
      job.source.kitchenTicketPrintId === printId,
  );

  if (existing) {
    return "Esta modificación ya tiene un trabajo de impresión. Revisa su estado antes de solicitar una copia.";
  }

  if (jobsResponse.data.jobs.length >= 100) {
    throw new Error(
      "No se pudo revisar todo el historial. Solicita una comprobación al administrador.",
    );
  }

  const [settings, history] = await Promise.all([
    getPrintTriggerSettings(session, scope.location.id, signal),
    getOrderKitchenHistory(session.accessToken, scope, orderId, signal),
  ]);

  const ticket = history.tickets.find((entry) => entry.id === ticketId);

  const document = ticket?.prints.find((entry) => entry.id === printId);

  const reason = (document?.reason ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  if (
    !ticket ||
    !document ||
    document.printType !== "MODIFICATION" ||
    document.ticketVersion !== ticket.currentVersion ||
    !reason.includes("adicion")
  ) {
    throw new Error(
      "El registro no corresponde a la última adición de esta comanda.",
    );
  }

  const intention: Intention = {
    id: `document-${ticketId}-${printId}`,
    owner: ownerKey(session, scope, orderId),
    orderId,
    createdAt: new Date().toISOString(),
    state: "PENDING",
    before: null,
    addedIds: [],
    enabled: settings.kitchenAutoPrintEnabled,
    paperWidth: settings.kitchenPaperWidth,
    targets: [
      {
        id: ticketId,
        version: document.ticketVersion,
        printId,
      },
    ],
    message: "Impresión solicitada desde el documento guardado.",
  };

  save(session, scope, intention);

  return processAddition(session, scope, intention);
}
