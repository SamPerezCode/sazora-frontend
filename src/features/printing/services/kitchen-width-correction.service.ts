import { z } from "zod";

import type { AuthSession } from "../../auth/types/auth.types";
import type { SalesScope } from "../../sales/services/sales.service";

import { getOrderKitchenHistory } from "../../sales/services/sales-history.service";
import { request } from "../../../lib/http/client";

import {
  getPrintTriggerSettings,
  printTriggerInputSchema,
  requestPrintTrigger,
  printTriggerMessage,
} from "./print-trigger.service";

const eventName = "sazora:kitchen-initial-print-changed";

const correctionSchema = z.object({
  id: z.uuid(),
  userId: z.string(),
  businessId: z.string(),
  membershipId: z.string(),
  locationId: z.string(),
  orderId: z.string(),
  state: z.enum([
    "WAITING_AUTHORIZATION",
    "SUBMITTING",
    "RESULT",
    "REVIEW",
    "UNKNOWN",
  ]),
  previousState: z.literal("SUPERSEDED_BY_WIDTH_CORRECTION"),
  previousLocalId: z.string(),
  previousRaw: z.string(),
  previousBody: printTriggerInputSchema,
  body: printTriggerInputSchema,
  reason: z.string(),
  preparedAt: z.string(),
  backendJobCheckRequired: z.boolean(),
  authorizedAt: z.string().optional(),
  attemptedAt: z.string().optional(),
  requestKey: z.string().optional(),
  jobId: z.string().optional(),
  jobState: z.string().optional(),
  outcome: z.string().optional(),
  message: z.string().optional(),
});

const previousSchema = z.object({
  userId: z.string(),
  businessId: z.string(),
  membershipId: z.string(),
  locationId: z.string(),
  orderId: z.string(),
  paperWidth: z.literal(58),
  tickets: z.array(
    z.object({
      id: z.string(),
      version: z.number(),
      printId: z.string().optional(),
      jobId: z.string().optional(),
      outcome: z.string().optional(),
      message: z.string().optional(),
    })
  ),
});

function previousKey(
  session: AuthSession,
  locationId: string,
  orderId: string
) {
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

function correctionKey(
  session: AuthSession,
  locationId: string,
  orderId: string
) {
  return (
    "sazora.kitchen-width-correction.v1:" +
    JSON.stringify([
      session.user.id,
      session.business.id,
      session.membership.id,
      locationId,
      orderId,
    ])
  );
}

export function readKitchenWidthCorrection(
  session: AuthSession,
  locationId: string,
  orderId: string
) {
  const raw = localStorage.getItem(
    correctionKey(session, locationId, orderId)
  );

  if (!raw) return null;

  const value = correctionSchema.parse(JSON.parse(raw));

  if (
    value.userId !== session.user.id ||
    value.businessId !== session.business.id ||
    value.membershipId !== session.membership.id ||
    value.locationId !== locationId ||
    value.orderId !== orderId
  ) {
    throw new Error(
      "La corrección no corresponde a la sesión actual."
    );
  }

  return value;
}

export async function prepareKitchenWidthCorrection(
  session: AuthSession,
  scope: SalesScope,
  orderId: string
) {
  if (
    session.business.id !== "1" ||
    scope.businessId !== "1" ||
    scope.location.id !== "1" ||
    orderId !== "26"
  ) {
    throw new Error(
      "Esta resolución corresponde únicamente al caso diagnosticado."
    );
  }

  const existing = readKitchenWidthCorrection(
    session,
    scope.location.id,
    orderId
  );

  if (existing) return existing;

  const localId = previousKey(session, scope.location.id, orderId);

  const originalRaw = localStorage.getItem(localId);

  if (!originalRaw) {
    throw new Error(
      "No se encontró la intención original. No se preparará otra solicitud."
    );
  }

  const previous = previousSchema.parse(JSON.parse(originalRaw));

  if (
    previous.userId !== session.user.id ||
    previous.businessId !== session.business.id ||
    previous.membershipId !== session.membership.id ||
    previous.locationId !== scope.location.id ||
    previous.orderId !== orderId
  ) {
    throw new Error(
      "La intención original pertenece a otro contexto."
    );
  }

  const target = previous.tickets.find(
    (ticket) => ticket.id === "22" && ticket.printId === "21"
  );

  // Evitar sustituir una intención que agrupe otros documentos.
  if (
    previous.tickets.length !== 1 ||
    !target ||
    target.version !== 1 ||
    target.outcome !== "BLOCKED" ||
    target.jobId
  ) {
    throw new Error(
      "La intención no coincide con el bloqueo diagnosticado o contiene evidencia de un trabajo. Requiere revisión."
    );
  }

  const signal = new AbortController().signal;

  const settings = await getPrintTriggerSettings(
    session,
    scope.location.id,
    signal
  );

  if (settings.kitchenPaperWidth !== 80) {
    throw new Error(
      "La sede todavía no devuelve 80 mm como ancho de cocina."
    );
  }

  const history = await getOrderKitchenHistory(
    session.accessToken,
    scope,
    orderId,
    signal
  );

  const ticket = history.tickets.find((entry) => entry.id === "22");

  const document = ticket?.prints.find(
    (entry) =>
      entry.id === "21" &&
      entry.printType === "INITIAL" &&
      entry.ticketVersion === 1
  );

  if (
    history.kitchenWorkflowMode !== "PRINT_ONLY" ||
    !ticket ||
    ticket.currentVersion !== 1 ||
    !document
  ) {
    throw new Error(
      "La comanda o su versión cambió. Detén la resolución y solicita revisión al backend."
    );
  }

  // Si otra pestaña modificó la intención, no continuar
  // con una copia desactualizada.
  if (localStorage.getItem(localId) !== originalRaw) {
    throw new Error(
      "La intención cambió durante la revisión. Vuelve a consultarla."
    );
  }

  const source = {
    type: "KITCHEN_TICKET_PRINT" as const,
    kitchenTicketId: "22",
    kitchenTicketPrintId: "21",
  };

  const correction = correctionSchema.parse({
    id: crypto.randomUUID(),
    userId: session.user.id,
    businessId: session.business.id,
    membershipId: session.membership.id,
    locationId: scope.location.id,
    orderId,
    state: "WAITING_AUTHORIZATION",
    previousState: "SUPERSEDED_BY_WIDTH_CORRECTION",
    previousLocalId: localId,

    // Copia exacta: conserva requestKey, errores y cualquier
    // fecha original que estuviera almacenada.
    previousRaw: originalRaw,

    previousBody: {
      trigger: "KITCHEN_DOCUMENT",
      source,
      paperWidth: 58,
    },

    body: {
      trigger: "KITCHEN_DOCUMENT",
      source,
      paperWidth: 80,
    },

    reason:
      "Corrección explícita: el papel físico y el perfil asignado admiten 80 mm. La solicitud de 58 mm devolvió BLOCKED sin trabajo, según el diagnóstico del backend.",

    preparedAt: new Date().toISOString(),

    // La comprobación previa debe renovarse antes de autorizar
    // cualquier envío físico. Aquí no se solicita impresión.
    backendJobCheckRequired: true,
  });

  localStorage.setItem(
    correctionKey(session, scope.location.id, orderId),
    JSON.stringify(correction)
  );

  window.dispatchEvent(new Event(eventName));

  return correction;
}

const jobStateSchema = z.enum([
  "QUEUED",
  "RESERVED",
  "DISPATCH_AUTHORIZED",
  "EXECUTION_FINISHED",
  "PHYSICALLY_CONFIRMED",
  "FAILED_BEFORE_SEND",
  "OUTCOME_UNKNOWN",
  "CANCELLED",
]);

const jobManifestSchema = z.object({
  jobId: z.string().min(1),
  businessId: z.string(),
  locationId: z.string(),
  state: jobStateSchema,
  source: z.object({
    type: z.string(),
    kitchenTicketId: z.string().optional(),
    kitchenTicketPrintId: z.string().optional(),
  }),
});

const jobsResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    jobs: z.array(jobManifestSchema),
  }),
});

const jobResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    job: jobManifestSchema,
  }),
});

const correctionLocks = new Set<string>();

export function kitchenJobStateMessage(state: string): string {
  switch (state) {
    case "QUEUED":
      return "Pendiente de impresión.";
    case "RESERVED":
      return "El agente está preparando la impresión.";
    case "DISPATCH_AUTHORIZED":
      return "Envío a la impresora autorizado.";
    case "EXECUTION_FINISHED":
      return "Envío finalizado; papel sin verificar.";
    case "PHYSICALLY_CONFIRMED":
      return "Impresión física confirmada.";
    case "FAILED_BEFORE_SEND":
      return "No se pudo enviar a la impresora. Requiere revisión.";
    case "OUTCOME_UNKNOWN":
      return "No se pudo determinar el resultado. Revisa el papel antes de cualquier nueva impresión.";
    case "CANCELLED":
      return "El trabajo de impresión está cancelado.";
    default:
      return "Estado de impresión pendiente de consultar.";
  }
}

export async function sendOrCheckKitchenWidthCorrection(
  session: AuthSession,
  scope: SalesScope,
  orderId: string,
  authorized: boolean
) {
  const key = correctionKey(session, scope.location.id, orderId);

  if (correctionLocks.has(key)) return;

  correctionLocks.add(key);

  try {
    const storedCorrection = readKitchenWidthCorrection(
      session,
      scope.location.id,
      orderId
    );

    if (!storedCorrection) {
      throw new Error(
        "No se encontró la corrección de esta comanda."
      );
    }

    const correction: NonNullable<typeof storedCorrection> =
      storedCorrection;

    const body = printTriggerInputSchema.parse(correction.body);

    if (
      body.trigger !== "KITCHEN_DOCUMENT" ||
      body.source.type !== "KITCHEN_TICKET_PRINT"
    ) {
      throw new Error("La solicitud no corresponde a una comanda.");
    }

    const source = body.source;
    const signal = new AbortController().signal;

    const options = {
      accessToken: session.accessToken,
      signal,
      cache: "no-store" as const,
    };

    function persist() {
      localStorage.setItem(
        key,
        JSON.stringify(correctionSchema.parse(correction))
      );

      window.dispatchEvent(new Event(eventName));
    }

    function validateJob(job: z.infer<typeof jobManifestSchema>) {
      if (
        job.businessId !== session.business.id ||
        job.locationId !== scope.location.id ||
        job.source.type !== "KITCHEN_TICKET_PRINT" ||
        job.source.kitchenTicketId !== source.kitchenTicketId ||
        job.source.kitchenTicketPrintId !==
          source.kitchenTicketPrintId
      ) {
        throw new Error(
          "El trabajo recibido no corresponde a esta comanda."
        );
      }
    }

    async function saveExistingJob(jobId: string) {
      const response = await request(
        `/print-jobs/${encodeURIComponent(jobId)}`,
        jobResponseSchema,
        options
      );

      const job = response.data.job;
      validateJob(job);

      if (job.jobId !== jobId) {
        throw new Error(
          "El servidor devolvió otro trabajo de impresión."
        );
      }

      correction.state = "RESULT";
      correction.jobId = job.jobId;
      correction.jobState = job.state;
      correction.outcome = "EXISTING";
      correction.backendJobCheckRequired = false;
      correction.message = kitchenJobStateMessage(job.state);

      persist();
    }

    try {
      // Con un trabajo conocido, esta acción es solo GET.
      if (correction.jobId) {
        await saveExistingJob(correction.jobId);
        return;
      }

      // Buscar el mismo registro documental en cualquier ancho.
      const response = await request(
        `/print-jobs?locationId=${encodeURIComponent(
          scope.location.id
        )}&limit=100`,
        jobsResponseSchema,
        options
      );

      for (const job of response.data.jobs) {
        if (
          job.businessId !== session.business.id ||
          job.locationId !== scope.location.id
        ) {
          throw new Error(
            "El listado de trabajos no corresponde a esta sede."
          );
        }
      }

      const existing = response.data.jobs.find(
        (job) =>
          job.source.type === "KITCHEN_TICKET_PRINT" &&
          job.source.kitchenTicketId === source.kitchenTicketId &&
          job.source.kitchenTicketPrintId ===
            source.kitchenTicketPrintId
      );

      if (existing) {
        await saveExistingJob(existing.jobId);
        return;
      }

      // El contrato actual devuelve los últimos N trabajos.
      // Si alcanza el límite, no permite demostrar ausencia.
      if (response.data.jobs.length >= 100) {
        throw new Error(
          "No se pudo revisar todo el historial de impresión. Solicita una comprobación al administrador antes de imprimir."
        );
      }

      if (!authorized) {
        throw new Error("Confirma la impresión para continuar.");
      }

      const settings = await getPrintTriggerSettings(
        session,
        scope.location.id,
        signal
      );

      if (
        !settings.kitchenAutoPrintEnabled ||
        settings.kitchenPaperWidth !== body.paperWidth
      ) {
        throw new Error(
          "La configuración de impresión cambió. Revisa la sede antes de continuar."
        );
      }

      const history = await getOrderKitchenHistory(
        session.accessToken,
        scope,
        orderId,
        signal
      );

      const ticket = history.tickets.find(
        (entry) => entry.id === source.kitchenTicketId
      );

      const document = ticket?.prints.find(
        (entry) =>
          entry.id === source.kitchenTicketPrintId &&
          entry.printType === "INITIAL" &&
          entry.ticketVersion === 1
      );

      if (!ticket || ticket.currentVersion !== 1 || !document) {
        throw new Error(
          "La comanda cambió. Requiere revisión antes de imprimir."
        );
      }

      correction.state = "SUBMITTING";
      correction.authorizedAt = new Date().toISOString();
      correction.attemptedAt = correction.authorizedAt;
      correction.backendJobCheckRequired = false;
      correction.message = "Solicitando impresión.";

      // El body original de 58 mm permanece intacto.
      // Persistir la autorización antes del POST.
      persist();

      const result = await requestPrintTrigger(session, body, signal);

      correction.requestKey = result.requestKey;
      correction.outcome = result.outcome;
      correction.jobId = result.job?.jobId;
      correction.jobState = result.job?.state;

      correction.state =
        result.outcome === "BLOCKED" || result.outcome === "SKIPPED"
          ? "REVIEW"
          : "RESULT";

      correction.message = result.job
        ? kitchenJobStateMessage(result.job.state)
        : printTriggerMessage(result);

      persist();
    } catch (cause) {
      correction.state =
        correction.state === "SUBMITTING" ? "UNKNOWN" : "REVIEW";

      correction.message =
        cause instanceof Error
          ? cause.message
          : "No pudimos consultar la impresión.";

      persist();
      throw cause;
    }
  } finally {
    correctionLocks.delete(key);
  }
}
