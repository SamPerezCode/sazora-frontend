import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthSession } from "../src/features/auth/types/auth.types";
import type { AdvanceFlow } from "../src/features/sales/schemas/advance-payment.schema";

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  pdf: vi.fn(),
  session: vi.fn(),
  permissions: vi.fn(),
}));
vi.mock("../src/lib/http/client", async (original) => ({
  ...(await original<object>()),
  request: mocks.request,
  requestPdf: mocks.pdf,
}));
vi.mock("../src/features/auth/services/auth-storage", () => ({
  readStoredSession: mocks.session,
}));
vi.mock("../src/features/auth/utils/permissions", () => ({
  hasEveryPermission: mocks.permissions,
}));

import { ApiError } from "../src/lib/http/client";
import {
  getAdvancePayment,
  submitAdvancePayment,
  recoverAdvancePayment,
  retryAdvancePreparation,
  readAdvanceJournal,
  refreshAdvanceJobs,
  loadAdvancePdf,
  discardRejectedAdvance,
  usesCoordinatedAdvance,
} from "../src/features/sales/services/advance-payment.service";
import { requestKitchenCopy } from "../src/features/printing/services/kitchen-copy.service";

const session = {
  user: { id: "1" },
  business: { id: "1" },
  membership: { id: "2" },
  accessToken: "test",
} as AuthSession;
const scope = {
  businessId: "1",
  location: { id: "3", name: "Sede", code: "POS" },
};
const context = { session, scope, orderId: "50" };
const receiptId = "00000000-0000-4000-8000-000000000001";
const input = {
  cashSessionId: "5",
  idempotencyKey: "00000000-0000-4000-8000-000000000002",
  payments: [
    { paymentMethodId: "7", amount: "2160.00", reference: null, notes: null },
  ],
};
function flow(
  confirmed = true,
  serviceType: "TAKEAWAY" | "DELIVERY" = "TAKEAWAY",
): AdvanceFlow {
  const documents = confirmed
    ? [
        {
          kitchenTicketId: "70",
          kitchenTicketPrintId: "80",
          preparationAreaId: "4",
          ticketVersion: 1,
        },
        {
          kitchenTicketId: "71",
          kitchenTicketPrintId: "81",
          preparationAreaId: "6",
          ticketVersion: 1,
        },
      ]
    : [];
  return {
    payment: {
      verified: true,
      currentStatus: "VERIFIED",
      paymentBatchId: "9",
      verifiedAt: "2026-12-11T18:00:00.000Z",
      paidTotal: "2160.00",
      changeTotal: "0.00",
    },
    confirmation: {
      status: confirmed ? "CONFIRMED" : "PENDING",
      canRetry: !confirmed,
      issue: confirmed
        ? null
        : {
            code: "INSUFFICIENT_INVENTORY_STOCK",
            message: "Sin existencias. El pago está verificado.",
          },
    },
    order: {
      id: "50",
      locationId: "3",
      status: confirmed ? "CONFIRMED" : "OPEN",
      serviceType,
    },
    receipt: {
      id: receiptId,
      type: "ADVANCE_PAYMENT_RECEIPT",
      stateAtIssue: "VERIFIED",
      paymentBatchId: "9",
      paperWidth: 58,
      business: { id: "1" },
      order: { id: "50" },
    },
    currentDocumentStatus: "VERIFIED",
    finalSaleId: null,
    kitchenDocuments: documents,
    printTriggers: [
      ...documents.map((doc) => ({
        trigger: "KITCHEN_DOCUMENT" as const,
        paperWidth: 80 as const,
        source: {
          type: "KITCHEN_TICKET_PRINT" as const,
          kitchenTicketId: doc.kitchenTicketId,
          kitchenTicketPrintId: doc.kitchenTicketPrintId,
        },
      })),
      {
        trigger: "ADVANCE_PAYMENT",
        paperWidth: 58,
        source: {
          type: "ADVANCE_PAYMENT_RECEIPT",
          orderId: "50",
          paymentBatchId: "9",
          receiptId,
        },
      },
    ],
  };
}
let stored: AdvanceFlow | null;
let nextFlow: AdvanceFlow;
let lostPayment: "before" | "after" | null;
let outcome: "QUEUED" | "BLOCKED" | "SKIPPED";
let jobState: string;
let jobSequence: number;
const jobs = new Map<string, { body: AdvanceFlow["printTriggers"][number] }>();
type RequestOptions = { method?: string; body?: unknown };
beforeEach(() => {
  vi.resetAllMocks();
  stored = null;
  nextFlow = flow();
  lostPayment = null;
  outcome = "QUEUED";
  jobState = "QUEUED";
  jobSequence = 0;
  jobs.clear();
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  vi.stubGlobal("window", new EventTarget());
  mocks.session.mockReturnValue(session);
  mocks.permissions.mockReturnValue(true);
  mocks.request.mockImplementation(
    async (
      path: string,
      schema: { parse: (value: unknown) => unknown },
      options?: RequestOptions,
    ) => {
      let data: unknown;
      if (path === "/orders/50/advance-payment") {
        if (!stored)
          throw new ApiError(404, "ADVANCE_RECEIPT_NOT_FOUND", "No existe");
        data = stored;
      } else if (path === "/orders/50/payments/verify-and-confirm") {
        if (lostPayment === "before") {
          lostPayment = null;
          throw new Error("Red interrumpida");
        }
        stored = structuredClone(nextFlow);
        data = { created: true, ...stored };
        if (lostPayment === "after") {
          lostPayment = null;
          throw new Error("Respuesta perdida");
        }
      } else if (path === "/orders/50/payments/confirm-preparation") {
        stored = flow(true, nextFlow.order.serviceType);
        data = stored;
      } else if (path === "/print-triggers") {
        const body = options?.body as AdvanceFlow["printTriggers"][number];
        const jobId = "job-" + ++jobSequence;
        jobs.set(jobId, { body });
        data = {
          ...body,
          destination: {
            kind:
              body.trigger === "KITCHEN_DOCUMENT"
                ? "PREPARATION_AREA"
                : "CUSTOMER_DOCUMENTS",
          },
          requestKey: crypto.randomUUID(),
          outcome,
          created: outcome === "QUEUED",
          job: outcome === "QUEUED" ? { jobId, state: "QUEUED" } : null,
          issue:
            outcome === "QUEUED"
              ? null
              : { code: "TEST_POLICY", message: "Configuración pendiente" },
        };
      } else if (path.startsWith("/print-jobs/job-")) {
        const jobId = path.slice("/print-jobs/".length);
        const job = jobs.get(jobId);
        if (!job) throw new Error("Trabajo desconocido");
        data = {
          job: {
            jobId,
            businessId: "1",
            locationId: "3",
            state: jobState,
            source: job.body.source,
          },
        };
      } else throw new Error("Petición inesperada: " + path);
      return schema.parse({ status: "success", data });
    },
  );
});
function calls(path: string) {
  return mocks.request.mock.calls.filter((call) => call[0] === path);
}

describe("anticipo coordinado", () => {
  it.each(["TAKEAWAY", "DELIVERY"] as const)(
    "registra %s e imprime dos áreas y comprobante con los anchos recibidos",
    async (serviceType) => {
      nextFlow = flow(true, serviceType);
      const body =
        serviceType === "DELIVERY"
          ? { ...input, deliveryAddress: "Calle 1 # 2-3" }
          : input;
      const result = await submitAdvancePayment(context, body);
      expect(result.confirmation.status).toBe("CONFIRMED");
      expect(calls("/orders/50/payments/verify-and-confirm")).toHaveLength(1);
      expect(
        calls("/orders/50/payments/verify-and-confirm")[0][2].body,
      ).toEqual(body);
      expect(calls("/print-triggers").map((call) => call[2].body)).toEqual(
        result.printTriggers,
      );
      expect(
        mocks.request.mock.calls.some(
          (call) =>
            call[0] === "/orders/50/confirm" ||
            call[0] === "/orders/50/payments",
        ),
      ).toBe(false);
      await recoverAdvancePayment(context);
      expect(calls("/print-triggers")).toHaveLength(3);
    },
  );
  it("recupera la respuesta perdida sin repetir el cobro", async () => {
    lostPayment = "after";
    await expect(submitAdvancePayment(context, input)).rejects.toThrow(
      "Respuesta perdida",
    );
    expect(readAdvanceJournal(context)?.body).toEqual(input);
    await submitAdvancePayment(context, {
      ...input,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(calls("/orders/50/payments/verify-and-confirm")).toHaveLength(1);
    expect(calls("/print-triggers")).toHaveLength(3);
  });
  it("reenvía exactamente el cuerpo original si el primer POST no llegó", async () => {
    lostPayment = "before";
    await expect(submitAdvancePayment(context, input)).rejects.toThrow();
    await submitAdvancePayment(context, {
      ...input,
      idempotencyKey: crypto.randomUUID(),
      cashSessionId: "99",
    });
    const posts = calls("/orders/50/payments/verify-and-confirm");
    expect(posts).toHaveLength(2);
    expect(posts[0][2].body).toEqual(posts[1][2].body);
  });
  it("bloquea doble clic mientras el pago está en curso", async () => {
    const first = submitAdvancePayment(context, input);
    await expect(submitAdvancePayment(context, input)).rejects.toThrow(
      "en curso",
    );
    await first;
    expect(calls("/orders/50/payments/verify-and-confirm")).toHaveLength(1);
  });
  it("conserva el pago parcial comercial y reintenta solo preparación", async () => {
    nextFlow = flow(false);
    const partial = await submitAdvancePayment(context, input);
    expect(partial.payment.verified).toBe(true);
    expect(partial.confirmation.status).toBe("PENDING");
    expect(calls("/print-triggers")).toHaveLength(1);
    expect(calls("/print-triggers")[0][2].body.trigger).toBe("ADVANCE_PAYMENT");
    await retryAdvancePreparation(context);
    const retry = calls("/orders/50/payments/confirm-preparation");
    expect(retry).toHaveLength(1);
    expect(retry[0][2].body).toBeUndefined();
    expect(calls("/orders/50/payments/verify-and-confirm")).toHaveLength(1);
    expect(calls("/print-triggers")).toHaveLength(3);
  });
  it.each(["SKIPPED", "BLOCKED"] as const)(
    "separa el pago exitoso de la impresión %s",
    async (result) => {
      outcome = result;
      const commercial = await submitAdvancePayment(context, input);
      expect(commercial.payment.verified).toBe(true);
      expect(
        readAdvanceJournal(context)?.tasks.every(
          (task) => task.outcome === result,
        ),
      ).toBe(true);
      await recoverAdvancePayment(context);
      expect(calls("/print-triggers")).toHaveLength(3);
    },
  );
  it("consulta trabajos QUEUED e inciertos sin reenviar", async () => {
    await submitAdvancePayment(context, input);
    jobState = "OUTCOME_UNKNOWN";
    await refreshAdvanceJobs(context);
    await recoverAdvancePayment(context);
    expect(
      readAdvanceJournal(context)?.tasks.every(
        (task) => task.state === "OUTCOME_UNKNOWN",
      ),
    ).toBe(true);
    expect(calls("/print-triggers")).toHaveLength(3);
  });
  it("abrir o consultar el anticipo y su PDF no imprime", async () => {
    stored = flow();
    mocks.pdf.mockResolvedValue(new Blob(["PDF"], { type: "application/pdf" }));
    const result = await getAdvancePayment(context);
    await loadAdvancePdf(
      context,
      result!,
      result!.receipt.paperWidth,
      new AbortController().signal,
    );
    expect(mocks.pdf.mock.calls[0][0]).toContain("paperWidth=58");
    expect(calls("/print-triggers")).toHaveLength(0);
    expect(readAdvanceJournal(context)).toBeNull();
  });
  it("no usa el flujo antiguo si el backend desplegado no tiene la ruta", async () => {
    mocks.request.mockRejectedValue(
      new ApiError(404, "NOT_FOUND", "Ruta no encontrada"),
    );
    await expect(submitAdvancePayment(context, input)).rejects.toThrow();
    expect(calls("/orders/50/payments/verify-and-confirm")).toHaveLength(0);
  });
  it("rechaza referencias documentales de otro pedido", async () => {
    nextFlow.receipt.order.id = "999";
    await expect(submitAdvancePayment(context, input)).rejects.toThrow(
      "no corresponde",
    );
    expect(calls("/print-triggers")).toHaveLength(0);
  });
  it("un cierre consumido no vuelve a imprimir el anticipo", async () => {
    await submitAdvancePayment(context, input);
    stored = {
      ...flow(),
      currentDocumentStatus: "CONSUMED",
      finalSaleId: "60",
      payment: { ...flow().payment, currentStatus: "CONSUMED" },
      order: { ...flow().order, status: "CLOSED" },
      printTriggers: [],
    };
    const result = await recoverAdvancePayment(context);
    expect(result?.finalSaleId).toBe("60");
    expect(calls("/print-triggers")).toHaveLength(3);
  });
  it("reimprime explícitamente el comprobante anticipado con su trabajo original", async () => {
    const source = {
      type: "ADVANCE_PAYMENT_RECEIPT" as const,
      orderId: "50",
      paymentBatchId: "9",
      receiptId,
    };
    const parent = {
      jobId: "original",
      businessId: "1",
      locationId: "3",
      originalJobId: null,
      state: "EXECUTION_FINISHED",
      source,
    };
    mocks.request.mockImplementation(
      async (
        path: string,
        schema: { parse: (value: unknown) => unknown },
        options?: RequestOptions,
      ) => {
        const data = path.includes("?locationId")
          ? { jobs: [parent] }
          : options?.method === "POST"
            ? {
                job: {
                  ...parent,
                  jobId: "copy",
                  originalJobId: "original",
                  state: "QUEUED",
                },
              }
            : { job: parent };
        return schema.parse({ status: "success", data });
      },
    );
    await requestKitchenCopy(
      { ...context, ticketId: "50", printId: receiptId, advanceSource: source },
      "Copia para cliente",
    );
    expect(calls("/print-jobs/original/reprints")).toHaveLength(1);
    expect(calls("/print-triggers")).toHaveLength(0);
  });
  it("recupera el mismo disparador cuando se pierde la respuesta de impresión", async () => {
    const original = mocks.request.getMockImplementation()!;
    const results = new Map<string, unknown>();
    let lost = false;
    mocks.request.mockImplementation(
      async (
        path: string,
        schema: { parse: (value: unknown) => unknown },
        options?: RequestOptions,
      ) => {
        if (path !== "/print-triggers") return original(path, schema, options);
        const key = JSON.stringify(options?.body);
        if (results.has(key)) return schema.parse(results.get(key));
        const response = await original(path, schema, options);
        results.set(key, {
          ...response,
          data: { ...response.data, outcome: "EXISTING", created: false },
        });
        if (!lost) {
          lost = true;
          throw new Error("Respuesta de impresión perdida");
        }
        return response;
      },
    );
    await submitAdvancePayment(context, input);
    expect(readAdvanceJournal(context)?.tasks[0].jobId).toBeUndefined();
    await recoverAdvancePayment(context);
    expect(jobs.size).toBe(3);
    expect(readAdvanceJournal(context)?.tasks[0].jobId).toBe("job-1");
    expect(calls("/orders/50/payments/verify-and-confirm")).toHaveLength(1);
  });
  it("permite corregir datos solo después de rechazo explícito y pedido sin pagar", async () => {
    const original = mocks.request.getMockImplementation()!;
    mocks.request.mockImplementation(
      async (
        path: string,
        schema: { parse: (value: unknown) => unknown },
        options?: RequestOptions,
      ) => {
        if (path === "/orders/50/payments/verify-and-confirm")
          throw new ApiError(
            400,
            "ADVANCE_DELIVERY_ADDRESS_REQUIRED",
            "Falta dirección",
          );
        if (path === "/orders/50")
          return schema.parse({
            data: {
              order: {
                id: "50",
                businessId: "1",
                locationId: "3",
                status: "OPEN",
                paymentStatus: "PENDING",
              },
            },
          });
        return original(path, schema, options);
      },
    );
    await expect(submitAdvancePayment(context, input)).rejects.toThrow(
      "Falta dirección",
    );
    expect(readAdvanceJournal(context)?.rejected).toBe(true);
    await discardRejectedAdvance(context);
    expect(readAdvanceJournal(context)).toBeNull();
  });
  it("un resultado incierto no permite descartar la identidad del pago", async () => {
    lostPayment = "before";
    await expect(submitAdvancePayment(context, input)).rejects.toThrow();
    await expect(discardRejectedAdvance(context)).rejects.toThrow(
      "rechazo confirmado",
    );
    expect(readAdvanceJournal(context)?.body.idempotencyKey).toBe(
      input.idempotencyKey,
    );
  });
  it("mantiene mesas y caja rápida fuera de la operación coordinada", () => {
    expect(usesCoordinatedAdvance({ serviceType: "TABLE" }, false)).toBe(false);
    expect(usesCoordinatedAdvance({ serviceType: "TAKEAWAY" }, true)).toBe(
      false,
    );
    expect(usesCoordinatedAdvance({ serviceType: "TAKEAWAY" }, false)).toBe(
      true,
    );
    expect(usesCoordinatedAdvance({ serviceType: "DELIVERY" }, false)).toBe(
      true,
    );
  });
  it("una consulta de estado no borra nuevas comandas creadas mientras se consultaba", async () => {
    nextFlow = flow(false);
    await submitAdvancePayment(context, input);
    const original = mocks.request.getMockImplementation()!;
    let retried = false;
    mocks.request.mockImplementation(
      async (
        path: string,
        schema: { parse: (value: unknown) => unknown },
        options?: RequestOptions,
      ) => {
        if (path === "/print-jobs/job-1" && !retried) {
          retried = true;
          await retryAdvancePreparation(context);
        }
        return original(path, schema, options);
      },
    );
    await refreshAdvanceJobs(context);
    expect(
      readAdvanceJournal(context)?.tasks.filter((task) => task.jobId),
    ).toHaveLength(3);
    await recoverAdvancePayment(context);
    expect(calls("/print-triggers")).toHaveLength(3);
  });
  it("no inicia el cobro si faltan los permisos de la operación coordinada", async () => {
    mocks.permissions.mockReturnValue(false);
    await expect(submitAdvancePayment(context, input)).rejects.toThrow(
      "permisos",
    );
    expect(calls("/orders/50/payments/verify-and-confirm")).toHaveLength(0);
  });
  it("un 404 de ruta no se presenta como si el pago se hubiera enviado", async () => {
    mocks.request.mockRejectedValue(
      new ApiError(404, "HTTP_ERROR", "No fue posible completar la solicitud."),
    );
    await expect(submitAdvancePayment(context, input)).rejects.toMatchObject({
      code: "ADVANCE_API_UNAVAILABLE",
    });
    expect(readAdvanceJournal(context)?.paymentSubmitted).toBe(false);
    expect(calls("/orders/50/payments/verify-and-confirm")).toHaveLength(0);
  });
  it("permite corregir una solicitud todavía no enviada manteniendo su clave", async () => {
    mocks.request.mockRejectedValueOnce(
      new ApiError(404, "HTTP_ERROR", "Ruta no encontrada"),
    );
    await expect(submitAdvancePayment(context, input)).rejects.toThrow();
    const changed = {
      ...input,
      idempotencyKey: crypto.randomUUID(),
      payments: [{ ...input.payments[0], reference: "Referencia corregida" }],
    };
    await submitAdvancePayment(context, changed);
    expect(calls("/orders/50/payments/verify-and-confirm")[0][2].body).toEqual({
      ...changed,
      idempotencyKey: input.idempotencyKey,
    });
  });
  it("conserva la identidad y datos de diarios anteriores cuyo envío es incierto", async () => {
    const storageKey =
      "sazora.advance-payment.v1:" + JSON.stringify(["1", "1", "2", "3", "50"]);
    localStorage.setItem(
      storageKey,
      JSON.stringify({ body: input, flow: null, tasks: [] }),
    );
    await submitAdvancePayment(context, {
      ...input,
      cashSessionId: "99",
      idempotencyKey: crypto.randomUUID(),
    });
    expect(calls("/orders/50/payments/verify-and-confirm")[0][2].body).toEqual(
      input,
    );
  });
});

it("omits only the customer receipt when no-print is selected and preserves that choice on recovery", async () => {
  nextFlow.receipt.autoPrintRequested = false;
  const result = await submitAdvancePayment(context, {
    ...input,
    printReceipt: false,
  });
  expect(result.payment.verified).toBe(true);
  expect(
    calls("/orders/50/payments/verify-and-confirm")[0][2].body.printReceipt,
  ).toBe(false);
  expect(calls("/print-triggers").map((c) => c[2].body.trigger)).toEqual([
    "KITCHEN_DOCUMENT",
    "KITCHEN_DOCUMENT",
  ]);
  await recoverAdvancePayment(context);
  expect(calls("/print-triggers")).toHaveLength(2);
  expect(readAdvanceJournal(context)?.body?.printReceipt).toBe(false);
  expect(
    readAdvanceJournal(context)?.tasks.some(
      (t) => t.body.trigger === "ADVANCE_PAYMENT",
    ),
  ).toBe(false);
});
it("a new browser also honors the server's saved no-print choice", async () => {
  stored = flow();
  stored.receipt.autoPrintRequested = false;
  await recoverAdvancePayment(context);
  expect(calls("/orders/50/payments/verify-and-confirm")).toHaveLength(0);
  expect(calls("/print-triggers").map((c) => c[2].body.trigger)).toEqual([
    "KITCHEN_DOCUMENT",
    "KITCHEN_DOCUMENT",
  ]);
});
it("does not change a no-print payment request when its response was lost", async () => {
  nextFlow.receipt.autoPrintRequested = false;
  lostPayment = "after";
  await expect(
    submitAdvancePayment(context, { ...input, printReceipt: false }),
  ).rejects.toThrow();
  await submitAdvancePayment(context, { ...input, printReceipt: true });
  expect(calls("/orders/50/payments/verify-and-confirm")).toHaveLength(1);
  expect(readAdvanceJournal(context)?.body?.printReceipt).toBe(false);
  expect(
    calls("/print-triggers").every(
      (c) => c[2].body.trigger === "KITCHEN_DOCUMENT",
    ),
  ).toBe(true);
});

it.each([true, false])(
  "no-comanda is independent of receipt choice %s and survives recovery",
  async (printReceipt) => {
    nextFlow.receipt.kitchenAutoPrintRequested = false;
    nextFlow.receipt.autoPrintRequested = printReceipt;
    const result = await submitAdvancePayment(context, {
      ...input,
      printKitchen: false,
      printReceipt,
    });
    expect(result.confirmation.status).toBe("CONFIRMED");
    expect(
      calls("/orders/50/payments/verify-and-confirm")[0][2].body.printKitchen,
    ).toBe(false);
    expect(calls("/print-triggers").map((c) => c[2].body.trigger)).toEqual(
      printReceipt ? ["ADVANCE_PAYMENT"] : [],
    );
    await recoverAdvancePayment(context);
    expect(readAdvanceJournal(context)?.body?.printKitchen).toBe(false);
    expect(
      readAdvanceJournal(context)?.tasks.some(
        (t) => t.body.trigger === "KITCHEN_DOCUMENT",
      ),
    ).toBe(false);
  },
);
it("a new browser honors the server no-comanda choice without suppressing the receipt", async () => {
  stored = flow();
  stored.receipt.kitchenAutoPrintRequested = false;
  await recoverAdvancePayment(context);
  expect(calls("/orders/50/payments/verify-and-confirm")).toHaveLength(0);
  expect(calls("/print-triggers").map((c) => c[2].body.trigger)).toEqual([
    "ADVANCE_PAYMENT",
  ]);
});
it("does not replace an uncertain no-comanda payment with the later checkbox value", async () => {
  nextFlow.receipt.kitchenAutoPrintRequested = false;
  lostPayment = "after";
  await expect(
    submitAdvancePayment(context, { ...input, printKitchen: false }),
  ).rejects.toThrow();
  await submitAdvancePayment(context, { ...input, printKitchen: true });
  expect(calls("/orders/50/payments/verify-and-confirm")).toHaveLength(1);
  expect(readAdvanceJournal(context)?.body?.printKitchen).toBe(false);
  expect(
    calls("/print-triggers").every(
      (c) => c[2].body.trigger === "ADVANCE_PAYMENT",
    ),
  ).toBe(true);
});
