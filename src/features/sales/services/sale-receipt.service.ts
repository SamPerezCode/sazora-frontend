import { z } from "zod";

import {
  ApiError,
  request,
  requestPdf,
} from "../../../lib/http/client";

import {
  saleId,
  saleStatuses,
} from "../schemas/financial-sales.schema";

export type ReceiptSaleStatus = (typeof saleStatuses)[number];
export type ReceiptPaperWidth = 58 | 80;

const responseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    currentSaleStatus: z.enum(saleStatuses),
    receipt: z.object({
      id: z.uuid(),
      type: z.literal("SALE_RECEIPT"),
      paperWidth: z.union([z.literal(58), z.literal(80)]),
      business: z.object({
        id: saleId,
      }),
      sale: z.object({
        id: saleId,
      }),
    }),
  }),
});

interface LoadReceiptOptions {
  accessToken: string;
  businessId: string;
  saleId: string;
  paperWidth: ReceiptPaperWidth;
  canIssue: boolean;
  signal: AbortSignal;
  onStatus: (status: ReceiptSaleStatus) => void;
}

export async function loadSaleReceiptPdf({
  accessToken,
  businessId,
  saleId: id,
  paperWidth,
  canIssue,
  signal,
  onStatus,
}: LoadReceiptOptions): Promise<Blob> {
  const path = `/sales/${saleId.parse(id)}/receipt`;

  const options = {
    accessToken,
    signal,
    cache: "no-store" as const,
  };

  async function resolveReceipt() {
    try {
      // Consultar primero: también permite recuperar una emisión
      // anterior cuya respuesta no llegó al navegador.
      return await request(
        `${path}?paperWidth=${paperWidth}`,
        responseSchema,
        options
      );
    } catch (cause) {
      if (
        !(cause instanceof ApiError) ||
        cause.status !== 404 ||
        cause.code !== "SALE_RECEIPT_NOT_FOUND"
      ) {
        throw cause;
      }

      if (!canIssue) {
        throw new ApiError(
          409,
          "SALE_RECEIPT_UNAVAILABLE",
          "No existe un comprobante guardado para este ancho. Su primera emisión requiere una venta completada y permiso para gestionar órdenes."
        );
      }

      // Este POST solo emite o recupera el documento.
      // No cobra ni registra otra venta.
      return request(path, responseSchema, {
        ...options,
        method: "POST",
        body: { paperWidth },
      });
    }
  }

  const response = await resolveReceipt();
  signal.throwIfAborted();

  const { receipt, currentSaleStatus } = response.data;

  if (
    receipt.sale.id !== id ||
    receipt.business.id !== businessId ||
    receipt.paperWidth !== paperWidth
  ) {
    throw new ApiError(
      502,
      "SALE_RECEIPT_RESPONSE_MISMATCH",
      "El comprobante recibido no corresponde a esta venta."
    );
  }

  onStatus(currentSaleStatus);

  return requestPdf(`${path}/pdf?paperWidth=${paperWidth}`, options);
}
