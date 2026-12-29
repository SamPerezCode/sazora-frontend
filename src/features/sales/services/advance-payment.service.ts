import { resetKitchenPrintChoice } from "../../printing/services/kitchen-print-choice.service";
import { z } from "zod";
import { ApiError, request, requestPdf } from "../../../lib/http/client";
import { readStoredSession } from "../../auth/services/auth-storage";
import { hasEveryPermission } from "../../auth/utils/permissions";
import type { AuthSession } from "../../auth/types/auth.types";
import type { SalesScope } from "./sales.service";
import {
  advanceFlowSchema,
  advanceFlowResponse,
  advancePaymentInput,
  type AdvanceFlow,
} from "../schemas/advance-payment.schema";
import {
  printTriggerInputSchema,
  printTriggerMessage,
  requestPrintTrigger,
  type PrintTriggerInput,
} from "../../printing/services/print-trigger.service";

export type AdvanceContext = {
  session: AuthSession;
  scope: SalesScope;
  orderId: string;
};
export function usesCoordinatedAdvance(
  order: { serviceType: string },
  quickSale: boolean,
) {
  return (
    !quickSale &&
    (order.serviceType === "TAKEAWAY" || order.serviceType === "DELIVERY")
  );
}
const taskSchema = z.object({
  body: printTriggerInputSchema,
  jobId: z.string().optional(),
  state: z.string().optional(),
  outcome: z.string().optional(),
  message: z.string(),
});
const journalSchema = z.object({
  body: advancePaymentInput.nullable(),
  flow: advanceFlowSchema.nullable(),
  tasks: z.array(taskSchema),
  rejected: z.boolean().optional(),
  paymentSubmitted: z.boolean().optional(),
});
type Journal = z.infer<typeof journalSchema>;
const event = "sazora:advance-payment-changed";
const locks = new Set<string>();
function key({ session, scope, orderId }: AdvanceContext) {
  return (
    "sazora.advance-payment.v1:" +
    JSON.stringify([
      session.user.id,
      session.business.id,
      session.membership.id,
      scope.location.id,
      orderId,
    ])
  );
}
export function readAdvanceJournal(context: AdvanceContext) {
  const raw = localStorage.getItem(key(context));
  if (!raw) return null;
  const journal = journalSchema.parse(JSON.parse(raw));
  if (journal.flow) {
    validateFlow(context, journal.flow);
    for (const task of journal.tasks)
      validateReference(context, journal.flow, task.body, false);
  } else if (journal.tasks.length) {
    throw new Error(
      "Hay documentos guardados sin un anticipo confirmado. Requiere revisión.",
    );
  }
  return journal;
}
function save(context: AdvanceContext, journal: Journal) {
  localStorage.setItem(
    key(context),
    JSON.stringify(journalSchema.parse(journal)),
  );
  window.dispatchEvent(new Event(event));
}
export function subscribeAdvancePayment(listener: () => void) {
  window.addEventListener(event, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(event, listener);
    window.removeEventListener("storage", listener);
  };
}
function options(context: AdvanceContext, signal?: AbortSignal) {
  if (
    context.scope.businessId !== context.session.business.id ||
    readStoredSession()?.accessToken !== context.session.accessToken
  ) {
    throw new Error(
      "La sesión o el negocio cambiaron. Vuelve a abrir el pedido.",
    );
  }
  return {
    accessToken: context.session.accessToken,
    cache: "no-store" as const,
    signal,
  };
}
function validateReference(
  context: AdvanceContext,
  flow: AdvanceFlow,
  body: PrintTriggerInput,
  checkWidth = true,
) {
  const valid =
    body.trigger === "ADVANCE_PAYMENT"
      ? body.source.orderId === context.orderId &&
        body.source.paymentBatchId === flow.payment.paymentBatchId &&
        body.source.receiptId === flow.receipt.id &&
        (!checkWidth || body.paperWidth === flow.receipt.paperWidth)
      : body.trigger === "KITCHEN_DOCUMENT" &&
        flow.confirmation.status === "CONFIRMED" &&
        flow.kitchenDocuments.some(
          (doc) =>
            doc.kitchenTicketId === body.source.kitchenTicketId &&
            doc.kitchenTicketPrintId === body.source.kitchenTicketPrintId,
        );
  if (!valid)
    throw new Error(
      "Las referencias de impresión no corresponden a este anticipo.",
    );
}
function validateFlow(context: AdvanceContext, flow: AdvanceFlow) {
  if (
    flow.order.id !== context.orderId ||
    flow.order.locationId !== context.scope.location.id ||
    flow.receipt.business.id !== context.session.business.id ||
    flow.receipt.order.id !== context.orderId ||
    flow.receipt.paymentBatchId !== flow.payment.paymentBatchId
  ) {
    throw new Error(
      "El anticipo recibido no corresponde al pedido y a la sede.",
    );
  }
  for (const body of flow.printTriggers) {
    validateReference(context, flow, body);
  }
  return flow;
}
export async function getAdvancePayment(
  context: AdvanceContext,
  signal?: AbortSignal,
) {
  try {
    const response = await request(
      `/orders/${context.orderId}/advance-payment`,
      advanceFlowResponse,
      options(context, signal),
    );
    return validateFlow(context, response.data);
  } catch (cause) {
    if (
      cause instanceof ApiError &&
      cause.status === 404 &&
      cause.code === "ADVANCE_RECEIPT_NOT_FOUND"
    )
      return null;
    if (
      cause instanceof ApiError &&
      cause.status === 404 &&
      ["HTTP_ERROR", "NOT_FOUND", "ROUTE_NOT_FOUND"].includes(cause.code)
    ) {
      throw new ApiError(
        404,
        "ADVANCE_API_UNAVAILABLE",
        "La API no tiene disponible la consulta de pagos anticipados. Debe verificarse el despliegue de esta actualización. No se enviará otra solicitud de pago.",
      );
    }
    throw cause;
  }
}
function merge(context: AdvanceContext, flow: AdvanceFlow) {
  const journal = readAdvanceJournal(context) ?? {
    body: null,
    flow: null,
    tasks: [],
  };
  if (journal.flow && journal.flow.receipt.id !== flow.receipt.id)
    throw new Error("Cambió la identidad del comprobante. Requiere revisión.");
  journal.flow = flow;
  journal.rejected = false;
  journal.paymentSubmitted = true;
  // Guardar el disparador exacto recibido. Un cambio posterior de configuración
  // no sustituye la identidad/ancho de una solicitud ya iniciada.
  if (
    flow.receipt.autoPrintRequested === false ||
    journal.body?.printReceipt === false
  ) {
    journal.tasks = journal.tasks.filter(
      (task) => task.body.trigger !== "ADVANCE_PAYMENT" || !!task.jobId,
    );
  }
  const skipKitchen =
    flow.receipt.kitchenAutoPrintRequested === false ||
    journal.body?.printKitchen === false;
  if (skipKitchen)
    journal.tasks = journal.tasks.filter(
      (task) => task.body.trigger !== "KITCHEN_DOCUMENT" || !!task.jobId,
    );
  for (const body of flow.printTriggers) {
    if (body.trigger === "KITCHEN_DOCUMENT" && skipKitchen) continue;
    if (
      body.trigger === "ADVANCE_PAYMENT" &&
      (flow.receipt.autoPrintRequested === false ||
        journal.body?.printReceipt === false)
    )
      continue;
    if (
      !journal.tasks.some(
        (task) =>
          JSON.stringify(task.body.source) === JSON.stringify(body.source),
      )
    ) {
      journal.tasks.push({
        body,
        message: "Pendiente de solicitar impresión.",
      });
    }
  }
  save(context, journal);
  if (flow.confirmation.status === "CONFIRMED")
    resetKitchenPrintChoice(
      context.session,
      context.scope.location.id,
      context.orderId,
    );
  return journal;
}
async function dispatch(context: AdvanceContext, journal: Journal) {
  if (
    !journal.flow ||
    journal.flow.payment.currentStatus !== "VERIFIED" ||
    journal.flow.order.status === "CANCELLED"
  )
    return;
  for (const task of journal.tasks) {
    // Un trabajo conocido, incluso incierto, nunca se vuelve a solicitar.
    if (task.jobId || task.outcome === "SKIPPED" || task.outcome === "BLOCKED")
      continue;
    try {
      options(context);
      const required =
        task.body.trigger === "KITCHEN_DOCUMENT"
          ? "kitchen.tickets.read"
          : "orders.read";
      if (
        !hasEveryPermission(context.session, ["print.jobs.create", required])
      ) {
        throw new Error("Faltan permisos para solicitar esta impresión.");
      }
      const result = await requestPrintTrigger(
        context.session,
        task.body,
        new AbortController().signal,
      );
      task.jobId = result.job?.jobId;
      task.state = result.job?.state;
      task.outcome = result.outcome;
      task.message = printTriggerMessage(result);
    } catch (cause) {
      task.message =
        cause instanceof Error
          ? cause.message
          : "No pudimos confirmar la impresión.";
    }
    try {
      save(context, journal);
    } catch {
      return;
    }
  }
}
async function exclusive<T>(context: AdvanceContext, work: () => Promise<T>) {
  const id = key(context);
  if (locks.has(id))
    throw new Error("La operación ya está en curso. Consulta su resultado.");
  locks.add(id);
  try {
    return await work();
  } finally {
    locks.delete(id);
  }
}
function requireManage(context: AdvanceContext) {
  if (
    !hasEveryPermission(context.session, [
      "orders.payments.manage",
      "orders.payments.read",
      "orders.manage",
    ])
  ) {
    throw new Error(
      "Necesitas permisos para gestionar y consultar pagos y confirmar pedidos.",
    );
  }
}
export async function submitAdvancePayment(
  context: AdvanceContext,
  input: unknown,
) {
  return exclusive(context, async () => {
    requireManage(context);
    let journal = readAdvanceJournal(context);
    if (!journal?.body) {
      journal = {
        body: advancePaymentInput.parse(input),
        flow: null,
        tasks: [],
        paymentSubmitted: false,
      };
      // Antes del primer POST: conservar cuerpo y clave incluso al cerrar el modal.
      save(context, journal);
    } else if (journal.paymentSubmitted === false) {
      // Todavía no hubo POST: se pueden corregir los datos, conservando la clave.
      // Los diarios anteriores sin esta marca se consideran inciertos.
      const draft = advancePaymentInput.parse(input);
      journal.body = { ...draft, idempotencyKey: journal.body.idempotencyKey };
      save(context, journal);
    }
    // Comprobar que la versión desplegada admite el flujo y recuperar un pago
    // existente antes de cualquier reenvío. Un 404 de ruta NO habilita el flujo antiguo.
    const existing = await getAdvancePayment(context);
    let flow = existing;
    if (!flow) {
      try {
        journal.paymentSubmitted = true;
        save(context, journal);
        flow = validateFlow(
          context,
          (
            await request(
              `/orders/${context.orderId}/payments/verify-and-confirm`,
              advanceFlowResponse,
              { ...options(context), method: "POST", body: journal.body },
            )
          ).data,
        );
      } catch (cause) {
        // Solo un rechazo explícito de validación permite corregir datos.
        // Un timeout o resultado incierto conserva la identidad original.
        if (cause instanceof ApiError && [400, 422].includes(cause.status)) {
          journal.rejected = true;
          save(context, journal);
        }
        throw cause;
      }
    }
    try {
      journal = merge(context, flow);
      await dispatch(context, journal);
    } catch {
      /* El pago está registrado: recuperar documentación, nunca volver a cobrar. */
    }
    return flow;
  });
}
export async function discardRejectedAdvance(context: AdvanceContext) {
  return exclusive(context, async () => {
    const journal = readAdvanceJournal(context);
    if (!journal?.rejected)
      throw new Error(
        "La operación no tiene un rechazo confirmado. Recupera su resultado antes de cambiar datos.",
      );
    if (await getAdvancePayment(context))
      throw new Error("El pago ya está registrado. No debes registrar otro.");
    const response = await request(
      `/orders/${context.orderId}`,
      z.object({
        data: z.object({
          order: z.object({
            id: z.string(),
            businessId: z.string(),
            locationId: z.string(),
            status: z.string(),
            paymentStatus: z.string(),
          }),
        }),
      }),
      options(context),
    );
    const order = response.data.order;
    if (
      order.id !== context.orderId ||
      order.businessId !== context.scope.businessId ||
      order.locationId !== context.scope.location.id ||
      order.status !== "OPEN" ||
      order.paymentStatus !== "PENDING"
    ) {
      throw new Error(
        "El pedido ya no está pendiente de pago. Consulta su estado.",
      );
    }
    localStorage.removeItem(key(context));
    window.dispatchEvent(new Event(event));
  });
}
export async function recoverAdvancePayment(context: AdvanceContext) {
  return exclusive(context, async () => {
    const flow = await getAdvancePayment(context);
    if (!flow) return null;
    const journal = merge(context, flow);
    await dispatch(context, journal);
    return flow;
  });
}
export async function retryAdvancePreparation(context: AdvanceContext) {
  return exclusive(context, async () => {
    requireManage(context);
    const before = await getAdvancePayment(context);
    if (!before)
      throw new Error("No existe un anticipo coordinado para recuperar.");
    let flow = before;
    if (before.confirmation.status === "PENDING") {
      if (!before.confirmation.canRetry)
        throw new Error(
          "El estado actual no permite reintentar la preparación.",
        );
      flow = validateFlow(
        context,
        (
          await request(
            `/orders/${context.orderId}/payments/confirm-preparation`,
            advanceFlowResponse,
            { ...options(context), method: "POST" },
          )
        ).data,
      );
    }
    try {
      const journal = merge(context, flow);
      await dispatch(context, journal);
    } catch {
      /* La confirmación comercial se conserva aunque falle la impresión. */
    }
    return flow;
  });
}
export function advanceMessage(flow: AdvanceFlow) {
  if (flow.currentDocumentStatus === "REFUNDED")
    return "Pago anticipado devuelto. Se conserva el comprobante original.";
  if (flow.currentDocumentStatus === "CONSUMED")
    return "Pago anticipado aplicado a la venta finalizada.";
  return flow.confirmation.status === "CONFIRMED"
    ? "Pago verificado y pedido confirmado para preparación."
    : "Pago verificado. Preparación pendiente. " +
        (flow.confirmation.issue?.message ??
          "Consulta el estado antes de continuar.");
}
export async function loadAdvancePdf(
  context: AdvanceContext,
  flow: AdvanceFlow,
  width: 58 | 80,
  signal: AbortSignal,
) {
  validateFlow(context, flow);
  return requestPdf(
    `/orders/${context.orderId}/advance-receipts/${flow.receipt.id}/pdf?paperWidth=${width}`,
    options(context, signal),
  );
}
export async function refreshAdvanceJobs(context: AdvanceContext) {
  const journal = readAdvanceJournal(context);
  if (!journal) return;
  for (const task of journal.tasks) {
    if (!task.jobId) continue;
    const response = await request(
      `/print-jobs/${encodeURIComponent(task.jobId)}`,
      z.object({
        data: z.object({
          job: z.object({
            jobId: z.string(),
            businessId: z.string(),
            locationId: z.string(),
            state: z.string(),
            source: z.record(z.string(), z.unknown()),
          }),
        }),
      }),
      options(context),
    );
    const job = response.data.job;
    if (
      job.jobId !== task.jobId ||
      job.businessId !== context.scope.businessId ||
      job.locationId !== context.scope.location.id ||
      !Object.entries(task.body.source).every(
        ([name, value]) => job.source[name] === value,
      )
    ) {
      throw new Error("El trabajo no corresponde a este documento.");
    }
    // La consulta puede coincidir con un reintento de preparación que añade
    // nuevas comandas. Actualizar solo este trabajo, sin sobrescribir el diario.
    const latest = readAdvanceJournal(context);
    const target = latest?.tasks.find((entry) => entry.jobId === job.jobId);
    if (latest && target) {
      target.state = job.state;
      target.message = advanceJobMessage(job.state);
      save(context, latest);
    }
  }
}
export function advanceJobMessage(state?: string) {
  switch (state) {
    case "QUEUED":
      return "Pendiente de impresión.";
    case "RESERVED":
      return "Preparando impresión.";
    case "DISPATCH_AUTHORIZED":
      return "Enviando a la impresora.";
    case "EXECUTION_FINISHED":
      return "Envío finalizado. La salida del papel no se confirma automáticamente.";
    case "PHYSICALLY_CONFIRMED":
      return "Impresión física confirmada.";
    case "OUTCOME_UNKNOWN":
      return "Resultado incierto. Requiere revisión; no se reenviará automáticamente.";
    case "FAILED_BEFORE_SEND":
      return "No se pudo enviar el documento. Requiere revisión.";
    case "CANCELLED":
      return "Trabajo de impresión cancelado.";
    default:
      return "Estado pendiente de consultar.";
  }
}
export type AdvancePrintSource = Extract<
  PrintTriggerInput,
  { trigger: "ADVANCE_PAYMENT" }
>["source"];
