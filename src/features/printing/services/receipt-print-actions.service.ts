import { z } from "zod";

import { request } from "../../../lib/http/client";
import type { AuthSession } from "../../auth/types/auth.types";
import { hasEveryPermission } from "../../auth/utils/permissions";
import { readStoredSession } from "../../auth/services/auth-storage";
import { readSaleAutoPrint } from "./sale-auto-print.service";

const stateSchema = z.enum([
  "QUEUED",
  "RESERVED",
  "DISPATCH_AUTHORIZED",
  "EXECUTION_FINISHED",
  "PHYSICALLY_CONFIRMED",
  "FAILED_BEFORE_SEND",
  "OUTCOME_UNKNOWN",
  "CANCELLED",
]);

const jobSchema = z.object({
  jobId: z.string(),
  businessId: z.string(),
  locationId: z.string(),
  state: stateSchema,
  updatedAt: z.string(),
  originalJobId: z.string().nullable(),
  source: z.object({
    type: z.literal("SALE_RECEIPT"),
    saleId: z.string(),
    receiptId: z.string(),
  }),
  document: z.object({
    pdfPageWidthMm: z.union([z.literal(58), z.literal(80)]),
  }),
});

const responseSchema = z.object({
  status: z.literal("success"),
  data: z.object({ job: jobSchema }),
});

const actionSchema = z.object({
  id: z.uuid(),
  owner: z.string(),
  rootJobId: z.string(),
  parentJobId: z.string(),
  kind: z.enum(["RETRY", "REPRINT"]),
  reason: z.string().min(3).max(500),
  baselineUpdatedAt: z.string(),
  createdAt: z.string(),
  state: z.enum(["PENDING", "DONE"]),
  resultJobId: z.string().optional(),
  error: z.string().optional(),
});

export type ReceiptPrintJob = z.infer<typeof jobSchema>;
export type ReceiptPrintAction = z.infer<typeof actionSchema>;
export type ReceiptPrintActionKind = "RETRY" | "REPRINT";

const eventName = "sazora:receipt-print-action-changed";
const locks = new Set<string>();

function context(
  session: AuthSession,
  locationId: string,
  orderId: string
) {
  const value = readSaleAutoPrint(session, locationId, orderId);

  if (
    !value?.jobId ||
    !value.saleId ||
    !value.receiptId ||
    value.paperWidth === null
  ) {
    throw new Error(
      "Primero recupera el trabajo original del comprobante."
    );
  }

  return {
    rootJobId: value.jobId,
    saleId: value.saleId,
    receiptId: value.receiptId,
    paperWidth: value.paperWidth,
    locationId,
    businessId: session.business.id,
    owner: JSON.stringify([
      session.user.id,
      session.business.id,
      session.membership.id,
      locationId,
      orderId,
    ]),
  };
}

type Context = ReturnType<typeof context>;

function prefix(ctx: Context) {
  return "sazora.receipt-print-actions.v1:" + ctx.owner + ":";
}

function records(ctx: Context): ReceiptPrintAction[] {
  const result: ReceiptPrintAction[] = [];
  const start = prefix(ctx);

  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (!key?.startsWith(start)) continue;

    const raw = localStorage.getItem(key);
    if (!raw) continue;

    const value = actionSchema.parse(JSON.parse(raw));

    if (
      value.owner !== ctx.owner ||
      value.rootJobId !== ctx.rootJobId
    ) {
      throw new Error(
        "La solicitud guardada pertenece a otro comprobante."
      );
    }

    result.push(value);
  }

  return result.sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
}

function save(ctx: Context, action: ReceiptPrintAction) {
  localStorage.setItem(
    prefix(ctx) + action.id,
    JSON.stringify(actionSchema.parse(action))
  );

  window.dispatchEvent(new Event(eventName));
}

function validateJob(ctx: Context, job: ReceiptPrintJob) {
  if (
    job.businessId !== ctx.businessId ||
    job.locationId !== ctx.locationId ||
    job.source.saleId !== ctx.saleId ||
    job.source.receiptId !== ctx.receiptId ||
    job.document.pdfPageWidthMm !== ctx.paperWidth
  ) {
    throw new Error("El trabajo no corresponde a este comprobante.");
  }
}

async function getJob(
  session: AuthSession,
  ctx: Context,
  jobId: string,
  signal?: AbortSignal
) {
  const response = await request(
    "/print-jobs/" + encodeURIComponent(jobId),
    responseSchema,
    {
      accessToken: session.accessToken,
      signal,
      cache: "no-store",
    }
  );

  const job = response.data.job;
  validateJob(ctx, job);

  if (job.jobId !== jobId) {
    throw new Error(
      "El servidor devolvió otro trabajo de impresión."
    );
  }

  return job;
}

export function readReceiptPrintActions(
  session: AuthSession,
  locationId: string,
  orderId: string
) {
  const original = readSaleAutoPrint(session, locationId, orderId);

  if (!original?.jobId) return [];

  return records(context(session, locationId, orderId));
}

export function subscribeReceiptPrintActions(listener: () => void) {
  window.addEventListener(eventName, listener);
  window.addEventListener("storage", listener);

  return () => {
    window.removeEventListener(eventName, listener);
    window.removeEventListener("storage", listener);
  };
}

export function allowedReceiptAction(
  state: string
): ReceiptPrintActionKind | null {
  if (state === "FAILED_BEFORE_SEND") return "RETRY";

  if (
    [
      "EXECUTION_FINISHED",
      "PHYSICALLY_CONFIRMED",
      "CANCELLED",
    ].includes(state)
  ) {
    return "REPRINT";
  }

  return null;
}

export function receiptPrintMessage(state: string) {
  switch (state) {
    case "QUEUED":
      return "Comprobante pendiente de impresión.";
    case "RESERVED":
      return "Preparando impresión del comprobante.";
    case "DISPATCH_AUTHORIZED":
      return "Enviando comprobante.";
    case "EXECUTION_FINISHED":
      return "Envío del comprobante finalizado.";
    case "PHYSICALLY_CONFIRMED":
      return "Impresión física confirmada.";
    case "FAILED_BEFORE_SEND":
      return "No se pudo enviar el comprobante.";
    case "OUTCOME_UNKNOWN":
      return "El resultado de impresión requiere revisión.";
    case "CANCELLED":
      return "Trabajo de impresión cancelado.";
    default:
      return "Consultando impresión.";
  }
}

// Exclusivamente GET. Esta función la utiliza el temporizador.
export async function queryReceiptPrintJob(
  session: AuthSession,
  locationId: string,
  orderId: string,
  signal?: AbortSignal
) {
  const ctx = context(session, locationId, orderId);

  const last = records(ctx).find(
    (action) => action.state === "DONE" && action.resultJobId
  );

  return getJob(
    session,
    ctx,
    last?.resultJobId ?? ctx.rootJobId,
    signal
  );
}

// Solo desde una confirmación explícita o recuperación del usuario.
export async function performReceiptPrintAction(
  session: AuthSession,
  locationId: string,
  orderId: string,
  kind?: ReceiptPrintActionKind,
  reason = ""
): Promise<ReceiptPrintJob> {
  const ctx = context(session, locationId, orderId);
  const lockKey = prefix(ctx);

  if (locks.has(lockKey)) {
    throw new Error("Hay una solicitud en curso.");
  }

  locks.add(lockKey);

  let action: ReceiptPrintAction | undefined;

  try {
    if (readStoredSession()?.accessToken !== session.accessToken) {
      throw new Error(
        "La sesión cambió. Vuelve a consultar la venta."
      );
    }

    action = records(ctx).find((entry) => entry.state === "PENDING");

    const recovering = !!action;

    if (!action) {
      const job = await queryReceiptPrintJob(
        session,
        locationId,
        orderId
      );

      const clean = reason.trim();

      if (!kind || allowedReceiptAction(job.state) !== kind) {
        throw new Error("El estado cambió. Actualiza la impresión.");
      }

      if (clean.length < 3 || clean.length > 500) {
        throw new Error(
          "Escribe un motivo de entre 3 y 500 caracteres."
        );
      }

      action = {
        id: crypto.randomUUID(),
        owner: ctx.owner,
        rootJobId: ctx.rootJobId,
        parentJobId: job.jobId,
        kind,
        reason: clean,
        baselineUpdatedAt: job.updatedAt,
        createdAt: new Date().toISOString(),
        state: "PENDING",
      };
    }

    const permission =
      action.kind === "REPRINT"
        ? "print.jobs.reprint"
        : "print.jobs.create";

    if (
      !hasEveryPermission(session, [
        "print.jobs.read",
        "orders.read",
        permission,
      ])
    ) {
      throw new Error(
        "Tu usuario no tiene permiso para esta acción."
      );
    }

    // Persistir antes de cualquier POST.
    save(ctx, action);

    if (recovering && action.kind === "RETRY") {
      const job = await getJob(session, ctx, action.parentJobId);

      if (
        job.state === "FAILED_BEFORE_SEND" &&
        job.updatedAt === action.baselineUpdatedAt
      ) {
        throw new Error(
          "No se pudo confirmar el reintento anterior. Requiere revisión; no se enviará otra vez automáticamente."
        );
      }

      action.state = "DONE";
      action.resultJobId = job.jobId;
      action.error = undefined;

      save(ctx, action);
      return job;
    }

    const response = await request(
      "/print-jobs/" +
        encodeURIComponent(action.parentJobId) +
        (action.kind === "REPRINT" ? "/reprints" : "/retry"),
      responseSchema,
      {
        method: "POST",
        accessToken: session.accessToken,
        body:
          action.kind === "REPRINT"
            ? {
                idempotencyKey: action.id,
                reason: action.reason,
              }
            : {
                reason: action.reason,
              },
      }
    );

    const job = response.data.job;
    validateJob(ctx, job);

    if (
      (action.kind === "RETRY" && job.jobId !== action.parentJobId) ||
      (action.kind === "REPRINT" &&
        job.originalJobId !== action.parentJobId)
    ) {
      throw new Error("El resultado no corresponde a la solicitud.");
    }

    action.state = "DONE";
    action.resultJobId = job.jobId;
    action.error = undefined;

    save(ctx, action);
    return job;
  } catch (cause) {
    if (action) {
      action.error =
        cause instanceof Error
          ? cause.message
          : "No pudimos confirmar la solicitud.";

      try {
        save(ctx, action);
      } catch {
        // Conservar el error original.
      }
    }

    throw cause;
  } finally {
    locks.delete(lockKey);
  }
}
