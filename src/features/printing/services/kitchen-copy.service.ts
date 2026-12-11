import { z } from "zod";
import { request } from "../../../lib/http/client";
import { readStoredSession } from "../../auth/services/auth-storage";
import { hasEveryPermission } from "../../auth/utils/permissions";
import type { AuthSession } from "../../auth/types/auth.types";
import type { SalesScope } from "../../sales/services/sales.service";
import type { AdvancePrintSource } from "../../sales/services/advance-payment.service";

const job = z.object({
  jobId: z.string(), businessId: z.string(), locationId: z.string(),
  state: z.string(), originalJobId: z.string().nullable(),
  source: z.object({ type: z.string(), kitchenTicketId: z.string().optional(), kitchenTicketPrintId: z.string().optional(),
    orderId: z.string().optional(), paymentBatchId: z.string().optional(), receiptId: z.string().optional() }),
});
const intention = z.object({ idempotencyKey: z.uuid(), reason: z.string().min(3).max(500), parentId: z.string() });

type Context = { session: AuthSession; scope: SalesScope; ticketId: string; printId: string; advanceSource?: AdvancePrintSource };
function storageKey({ session, scope, ticketId, printId, advanceSource }: Context) {
  if (advanceSource) return "sazora.advance-copy.v1:" + JSON.stringify([
    session.user.id, session.business.id, session.membership.id, scope.location.id, advanceSource,
  ]);
  const key = "sazora.public-kitchen-copy.v1:" + JSON.stringify([
    session.user.id, session.business.id, session.membership.id, scope.location.id, ticketId, printId,
  ]);
  return key;
}
export function readKitchenCopy(context: Context) {
  const raw = localStorage.getItem(storageKey(context));
  return raw ? intention.parse(JSON.parse(raw)) : null;
}
const locks = new Set<string>();
export async function requestKitchenCopy(context: Context, reason: string) {
  const { session, scope, ticketId, printId, advanceSource } = context;
  const key = storageKey(context);
  if (locks.has(key)) throw new Error("La copia ya se está solicitando.");
  if (!hasEveryPermission(session, ["print.jobs.read", "print.jobs.reprint", "orders.read"])) throw new Error("No tienes permiso para reimprimir este documento.");
  locks.add(key);
  try {
    const options = { accessToken: session.accessToken, cache: "no-store" as const };
    const matches = (value: z.infer<typeof job>) =>
      value.businessId === scope.businessId && value.locationId === scope.location.id &&
      (advanceSource
        ? Object.entries(advanceSource).every(([name, expected]) => (value.source as Record<string, unknown>)[name] === expected)
        : value.source.type === "KITCHEN_TICKET_PRINT" && value.source.kitchenTicketId === ticketId &&
          value.source.kitchenTicketPrintId === printId);
      const raw = localStorage.getItem(key);
      let pending = raw ? intention.parse(JSON.parse(raw)) : null;
      if (!pending) {
        const clean = z.string().trim().min(3).max(500).parse(reason);
        const response = await request(`/print-jobs?locationId=${encodeURIComponent(scope.location.id)}&limit=100`,
          z.object({ data: z.object({ jobs: z.array(job) }) }), options);
        const parent = response.data.jobs.find((value) => matches(value) && value.originalJobId === null);
        if (!parent) throw new Error("No se encontró el trabajo original en el listado disponible. Requiere revisión antes de solicitar una copia.");
        if (response.data.jobs.some((value) => matches(value) &&
          ["QUEUED", "RESERVED", "DISPATCH_AUTHORIZED", "OUTCOME_UNKNOWN"].includes(value.state))) {
          throw new Error("Hay una impresión pendiente o sin resolver para este documento. Revisa su estado antes de solicitar otra copia.");
        }
        const current = await request(`/print-jobs/${encodeURIComponent(parent.jobId)}`,
          z.object({ data: z.object({ job }) }), options);
        if (!matches(current.data.job) || current.data.job.jobId !== parent.jobId) throw new Error("El trabajo no corresponde a esta comanda.");
        if (!["EXECUTION_FINISHED", "PHYSICALLY_CONFIRMED", "CANCELLED"].includes(current.data.job.state)) {
          throw new Error("El trabajo sigue pendiente o requiere revisión. No se solicitará una copia mientras su resultado no esté resuelto.");
        }
        pending = { idempotencyKey: crypto.randomUUID(), reason: clean, parentId: parent.jobId };
        localStorage.setItem(key, JSON.stringify(pending));
      }
      if (readStoredSession()?.accessToken !== session.accessToken) throw new Error("La sesión cambió. Vuelve a abrir el pedido.");
      const response = await request(`/print-jobs/${encodeURIComponent(pending.parentId)}/reprints`,
        z.object({ data: z.object({ job }) }), { ...options, method: "POST", body: {
          idempotencyKey: pending.idempotencyKey, reason: pending.reason,
        } });
      if (!matches(response.data.job) || response.data.job.originalJobId !== pending.parentId) {
        throw new Error("La copia recibida no corresponde a esta comanda. Requiere revisión.");
      }
      localStorage.removeItem(key);

    return response.data.job;
  } finally { locks.delete(key); }
}
