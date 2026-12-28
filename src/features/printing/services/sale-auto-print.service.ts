import { z } from "zod";

import { ApiError, request } from "../../../lib/http/client";
import { readStoredSession } from "../../auth/services/auth-storage";
import type { AuthSession } from "../../auth/types/auth.types";
import { hasEveryPermission } from "../../auth/utils/permissions";
import { supportsSaleAutoPrint } from "./print-order-policy";

import {
  checkoutSale,
  type CheckoutSale,
} from "../../sales/schemas/checkout.schema";

import { orderResponseSchema } from "../../sales/schemas/sales.schema";

import {
  getPrintTriggerSettings,
  printTriggerMessage,
  requestPrintTrigger,
} from "./print-trigger.service";

const eventName = "sazora:sale-auto-print-changed";
const width = z.union([z.literal(58), z.literal(80)]);

const intentionSchema = z.object({
  owner: z.string(),
  orderId: z.string(),
  locationId: z.string(),
  createdAt: z.string(),
  state: z.enum(["WAITING_SALE", "PENDING", "REVIEW", "DONE", "SKIPPED"]),
  printReceipt: z.boolean().optional(),
  enabled: z.boolean().nullable(),
  paperWidth: width.nullable(),
  saleId: z.string().optional(),
  receiptId: z.string().optional(),
  requestKey: z.string().optional(),
  jobId: z.string().optional(),
  jobState: z.string().optional(),
  message: z.string(),
});

const receiptResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    currentSaleStatus: z.string(),
    receipt: z.object({
      id: z.uuid(),
      paperWidth: width,
      business: z.object({ id: z.string() }),
      sale: z.object({ id: z.string() }),
    }),
  }),
});

const jobResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    job: z.object({
      jobId: z.string(),
      businessId: z.string(),
      locationId: z.string(),
      state: z.enum([
        "QUEUED",
        "RESERVED",
        "DISPATCH_AUTHORIZED",
        "EXECUTION_FINISHED",
        "PHYSICALLY_CONFIRMED",
        "FAILED_BEFORE_SEND",
        "OUTCOME_UNKNOWN",
        "CANCELLED",
      ]),
      source: z.object({
        type: z.literal("SALE_RECEIPT"),
        saleId: z.string(),
        receiptId: z.string(),
      }),
      document: z.object({
        pdfPageWidthMm: width,
      }),
    }),
  }),
});

type Intention = z.infer<typeof intentionSchema>;

type RecordedSale = Pick<
  CheckoutSale,
  "id" | "orderId" | "businessId" | "locationId"
>;

const locks = new Set<string>();

function owner(session: AuthSession) {
  return JSON.stringify([
    session.user.id,
    session.business.id,
    session.membership.id,
  ]);
}

function storageKey(session: AuthSession, locationId: string, orderId: string) {
  return (
    "sazora.sale-auto-print.v1:" +
    JSON.stringify([
      session.user.id,
      session.business.id,
      session.membership.id,
      locationId,
      orderId,
    ])
  );
}

function save(session: AuthSession, intention: Intention) {
  localStorage.setItem(
    storageKey(session, intention.locationId, intention.orderId),
    JSON.stringify(intentionSchema.parse(intention)),
  );

  window.dispatchEvent(new Event(eventName));
}

export function readSaleAutoPrint(
  session: AuthSession,
  locationId: string,
  orderId: string,
) {
  const raw = localStorage.getItem(storageKey(session, locationId, orderId));

  if (!raw) return null;

  const value = intentionSchema.parse(JSON.parse(raw));

  if (
    value.owner !== owner(session) ||
    value.locationId !== locationId ||
    value.orderId !== orderId
  ) {
    throw new Error("La solicitud de impresión pertenece a otro contexto.");
  }

  return value;
}

export function readSaleReceiptChoice(
  session: AuthSession,
  locationId: string,
  orderId: string,
) {
  try {
    return (
      readSaleAutoPrint(session, locationId, orderId)?.printReceipt ?? true
    );
  } catch {
    return true;
  }
}

export function subscribeSaleAutoPrint(listener: () => void) {
  window.addEventListener(eventName, listener);
  window.addEventListener("storage", listener);

  return () => {
    window.removeEventListener(eventName, listener);
    window.removeEventListener("storage", listener);
  };
}

export function salePrintStateMessage(state: string) {
  switch (state) {
    case "QUEUED":
      return "Comprobante pendiente de impresión.";
    case "RESERVED":
      return "El agente está preparando el comprobante.";
    case "DISPATCH_AUTHORIZED":
      return "Envío del comprobante autorizado.";
    case "EXECUTION_FINISHED":
      return "Envío finalizado; papel sin verificar.";
    case "PHYSICALLY_CONFIRMED":
      return "Impresión física confirmada.";
    case "FAILED_BEFORE_SEND":
      return "No se pudo enviar el comprobante. Requiere revisión.";
    case "OUTCOME_UNKNOWN":
      return "Resultado incierto: revisa el papel antes de solicitar otra impresión.";
    case "CANCELLED":
      return "El trabajo del comprobante está cancelado.";
    default:
      return "Estado del comprobante pendiente de consultar.";
  }
}

export async function prepareSaleAutoPrint(
  session: AuthSession,
  locationId: string,
  orderId: string,
  signal?: AbortSignal,
  printReceipt = true,
) {
  const existing = readSaleAutoPrint(session, locationId, orderId);

  // No reemplazar una identidad pendiente o ya procesada.
  if (
    existing &&
    (existing.saleId ||
      existing.jobId ||
      (existing.state !== "WAITING_SALE" &&
        !(existing.state === "SKIPPED" && existing.printReceipt === false)))
  )
    return;

  const intention: Intention = {
    owner: owner(session),
    orderId,
    locationId,
    createdAt: new Date().toISOString(),
    state: printReceipt ? "WAITING_SALE" : "SKIPPED",
    printReceipt,
    enabled: printReceipt ? null : false,
    paperWidth: null,
    message: printReceipt
      ? "Impresión pendiente de confirmar la venta."
      : "Recibo sin impresión por elección al finalizar la venta.",
  };

  try {
    const settings = printReceipt
      ? await getPrintTriggerSettings(
          session,
          locationId,
          signal ?? new AbortController().signal,
        )
      : null;

    if (settings) {
      intention.enabled = settings.saleReceiptAutoPrintEnabled;
      intention.paperWidth = settings.saleReceiptPaperWidth;
    }
  } catch {
    // La venta mantiene su flujo comercial.
    // No suponer un ancho de impresión.
  }

  try {
    save(session, intention);
  } catch {
    throw new ApiError(
      400,
      "SALE_NOT_SENT",
      "No se pudo guardar la solicitud local. La venta no se envió; revisa el almacenamiento del navegador.",
    );
  }
}

export async function completeSaleAutoPrint(
  session: AuthSession,
  locationId: string,
  orderId: string,
  recordedSale?: RecordedSale,
): Promise<string> {
  const key = storageKey(session, locationId, orderId);

  if (locks.has(key)) {
    return "La solicitud de impresión está en proceso.";
  }

  locks.add(key);

  let intention: Intention | undefined;

  try {
    const stored = readSaleAutoPrint(session, locationId, orderId);

    // Abrir una venta antigua no crea intenciones.
    if (!stored) {
      return "Esta venta no tiene una solicitud automática registrada.";
    }

    intention = stored;

    if (recordedSale) {
      if (
        recordedSale.businessId !== session.business.id ||
        recordedSale.locationId !== locationId ||
        recordedSale.orderId !== orderId
      ) {
        throw new Error("La venta recibida no corresponde a esta cuenta.");
      }

      // Guardar saleId antes de iniciar consultas documentales.
      intention.saleId = recordedSale.id;
      save(session, intention);
    }

    if (intention.state === "SKIPPED") {
      return intention.message;
    }

    if (readStoredSession()?.accessToken !== session.accessToken) {
      throw new Error(
        "La sesión cambió. Consulta la impresión desde la sesión autorizada.",
      );
    }

    const signal = new AbortController().signal;

    const options = {
      accessToken: session.accessToken,
      signal,
      cache: "no-store" as const,
    };

    // Con un trabajo conocido solo consultar, nunca reenviar.
    if (intention.jobId) {
      const response = await request(
        `/print-jobs/${encodeURIComponent(intention.jobId)}`,
        jobResponseSchema,
        options,
      );

      const job = response.data.job;

      if (
        job.jobId !== intention.jobId ||
        job.businessId !== session.business.id ||
        job.locationId !== locationId ||
        job.source.saleId !== intention.saleId ||
        job.source.receiptId !== intention.receiptId ||
        job.document.pdfPageWidthMm !== intention.paperWidth
      ) {
        throw new Error("El trabajo recibido no corresponde al comprobante.");
      }

      intention.jobState = job.state;
      intention.message = salePrintStateMessage(job.state);
      intention.state = "DONE";
      save(session, intention);

      return intention.message;
    }

    if (intention.enabled === null || intention.paperWidth === null) {
      const settings = await getPrintTriggerSettings(
        session,
        locationId,
        signal,
      );

      intention.enabled = settings.saleReceiptAutoPrintEnabled;

      intention.paperWidth = settings.saleReceiptPaperWidth;

      save(session, intention);
    }

    if (!intention.enabled) {
      intention.state = "SKIPPED";
      intention.message =
        "La impresión automática de comprobantes está desactivada.";

      save(session, intention);
      return intention.message;
    }

    if (
      !hasEveryPermission(session, [
        "orders.read",
        "orders.manage",
        "print.jobs.create",
        "print.jobs.read",
      ])
    ) {
      throw new Error(
        "Faltan permisos para emitir o consultar la impresión del comprobante.",
      );
    }

    const orderResponse = await request(
      `/orders/${encodeURIComponent(orderId)}`,
      orderResponseSchema,
      options,
    );

    const order = orderResponse.data.order;

    if (
      order.id !== orderId ||
      order.businessId !== session.business.id ||
      order.locationId !== locationId ||
      !supportsSaleAutoPrint(order)
    ) {
      throw new Error(
        "La orden no corresponde a un flujo autorizado de impresión de comprobantes.",
      );
    }

    if (order.status !== "CLOSED" || order.paymentStatus !== "CONSUMED") {
      throw new Error(
        "La venta todavía no está liquidada. No se solicitará impresión ni otro cobro.",
      );
    }

    if (!intention.saleId) {
      // Recuperar una respuesta de cobro perdida.
      // findCheckout recorre todas las páginas necesarias.
      const { findCheckout } =
        await import("../../sales/services/checkout.service");

      const found = await findCheckout(session, orderId, locationId, signal);

      if (!found) {
        throw new Error(
          "No se pudo localizar la venta. Requiere revisión; no vuelvas a cobrar.",
        );
      }

      intention.saleId = found.id;
      save(session, intention);
    }

    const saleResponse = await request(
      `/sales/${encodeURIComponent(intention.saleId)}`,
      z.object({
        status: z.literal("success"),
        data: z.object({ sale: checkoutSale }),
      }),
      options,
    );

    const sale = saleResponse.data.sale;

    if (
      sale.id !== intention.saleId ||
      sale.orderId !== orderId ||
      sale.businessId !== session.business.id ||
      sale.locationId !== locationId ||
      sale.status !== "COMPLETED"
    ) {
      throw new Error(
        "La venta no está completada o no corresponde a esta cuenta.",
      );
    }

    const path = `/sales/${encodeURIComponent(sale.id)}/receipt`;

    let receiptResponse;

    try {
      receiptResponse = await request(
        `${path}?paperWidth=${intention.paperWidth}`,
        receiptResponseSchema,
        options,
      );
    } catch (cause) {
      if (
        !(cause instanceof ApiError) ||
        cause.status !== 404 ||
        cause.code !== "SALE_RECEIPT_NOT_FOUND"
      ) {
        throw cause;
      }

      receiptResponse = await request(path, receiptResponseSchema, {
        ...options,
        method: "POST",
        body: {
          paperWidth: intention.paperWidth,
        },
      });
    }

    const document = receiptResponse.data;

    if (
      document.currentSaleStatus !== "COMPLETED" ||
      document.receipt.sale.id !== sale.id ||
      document.receipt.business.id !== session.business.id ||
      document.receipt.paperWidth !== intention.paperWidth
    ) {
      throw new Error("El comprobante o el estado actual requieren revisión.");
    }

    if (intention.receiptId && intention.receiptId !== document.receipt.id) {
      throw new Error(
        "Cambió la identidad del comprobante. Requiere revisión.",
      );
    }

    intention.receiptId = document.receipt.id;
    intention.state = "PENDING";
    intention.message = "Solicitando impresión del comprobante.";

    save(session, intention);

    if (readStoredSession()?.accessToken !== session.accessToken) {
      throw new Error("La sesión cambió antes de solicitar impresión.");
    }

    const result = await requestPrintTrigger(
      session,
      {
        trigger: "PAID_SALE",
        source: {
          type: "SALE_RECEIPT",
          saleId: sale.id,
          receiptId: intention.receiptId,
        },
        paperWidth: intention.paperWidth,
      },
      signal,
    );

    intention.requestKey = result.requestKey;
    intention.jobId = result.job?.jobId;
    intention.jobState = result.job?.state;

    if (
      result.outcome === "SKIPPED" &&
      result.issue.code === "PRINT_ADVANCE_RECEIPT_ALREADY_REQUESTED"
    ) {
      intention.state = "SKIPPED";
      intention.message =
        "El comprobante de pago anticipado ya fue solicitado. No se generó otra impresión al cerrar la venta.";
      save(session, intention);
      return intention.message;
    }

    intention.state =
      result.outcome === "BLOCKED" || result.outcome === "SKIPPED"
        ? "REVIEW"
        : "DONE";

    intention.message = result.job
      ? salePrintStateMessage(result.job.state)
      : printTriggerMessage(result);

    save(session, intention);

    return intention.message;
  } catch (cause) {
    const message =
      "Comprobante pendiente de revisión. " +
      (cause instanceof Error
        ? cause.message
        : "No pudimos confirmar la impresión.");

    if (intention) {
      intention.state = "REVIEW";
      intention.message = message;

      try {
        save(session, intention);
      } catch {
        // Nunca convertir la impresión en un cobro fallido.
      }
    }

    return message;
  } finally {
    locks.delete(key);
  }
}
