import { z } from "zod";

import { ApiError, request } from "../../../lib/http/client";
import type { AuthSession } from "../../auth/types/auth.types";

const id = z.string().regex(/^[1-9]\d*$/);
const width = z.union([z.literal(58), z.literal(80)]);

export const printSettingsInputSchema = z
  .object({
    locationId: id,
    kitchenAutoPrintEnabled: z.boolean(),
    saleReceiptAutoPrintEnabled: z.boolean(),
    kitchenPaperWidth: width,
    saleReceiptPaperWidth: width,
  })
  .strict();

const settingsSchema = printSettingsInputSchema.extend({
  businessId: id,
});

const settingsResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    settings: settingsSchema,
  }),
});

const prebillSource = z
  .object({
    type: z.literal("PREBILL"),
    orderId: id,
    prebillId: z.uuid(),
  })
  .strict();

const kitchenSource = z
  .object({
    type: z.literal("KITCHEN_TICKET_PRINT"),
    kitchenTicketId: id,
    kitchenTicketPrintId: id,
  })
  .strict();

const receiptSource = z
  .object({
    type: z.literal("SALE_RECEIPT"),
    saleId: id,
    receiptId: z.uuid(),
  })
  .strict();

export const advanceReceiptSource = z.object({
  type: z.literal("ADVANCE_PAYMENT_RECEIPT"),
  orderId: id,
  paymentBatchId: id,
  receiptId: z.uuid(),
}).strict();

export const printTriggerInputSchema = z.discriminatedUnion(
  "trigger",
  [
    z.object({
      trigger: z.literal("ADVANCE_PAYMENT"),
      source: advanceReceiptSource,
      paperWidth: width,
    }).strict(),
    z
      .object({
        trigger: z.literal("PREBILL_PRINT"),
        source: prebillSource,
        paperWidth: width,
      })
      .strict(),
    z
      .object({
        trigger: z.literal("KITCHEN_DOCUMENT"),
        source: kitchenSource,
        paperWidth: width,
      })
      .strict(),
    z
      .object({
        trigger: z.literal("PAID_SALE"),
        source: receiptSource,
        paperWidth: width,
      })
      .strict(),
  ]
);

const jobSchema = z
  .object({
    jobId: z.string().min(1),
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
  })
  .passthrough();

const issueSchema = z.object({
  code: z.string(),
  message: z.string(),
});

const resultBase = z.object({
  trigger: z.enum(["PREBILL_PRINT", "KITCHEN_DOCUMENT", "PAID_SALE", "ADVANCE_PAYMENT"]),
  source: z.discriminatedUnion("type", [
    prebillSource,
    kitchenSource,
    receiptSource,
    advanceReceiptSource,
  ]),
  destination: z
    .object({
      kind: z.enum(["CUSTOMER_DOCUMENTS", "PREPARATION_AREA"]),
      preparationAreaId: id.optional(),
    })
    .passthrough(),
  paperWidth: width,
  requestKey: z.uuid(),
});

const resultSchema = z.discriminatedUnion("outcome", [
  resultBase.extend({
    outcome: z.literal("QUEUED"),
    created: z.literal(true),
    job: jobSchema,
    issue: z.null(),
  }),
  resultBase.extend({
    outcome: z.literal("EXISTING"),
    created: z.literal(false),
    job: jobSchema,
    issue: z.null(),
  }),
  resultBase.extend({
    outcome: z.literal("SKIPPED"),
    created: z.literal(false),
    job: z.null(),
    issue: issueSchema,
  }),
  resultBase.extend({
    outcome: z.literal("BLOCKED"),
    created: z.literal(false),
    job: z.null(),
    issue: issueSchema,
  }),
]);

const triggerResponseSchema = z.object({
  status: z.literal("success"),
  data: resultSchema,
});

export type PrintSettingsInput = z.infer<
  typeof printSettingsInputSchema
>;

export type PrintTriggerInput = z.infer<
  typeof printTriggerInputSchema
>;

export type PrintTriggerResult = z.infer<typeof resultSchema>;

function verifyLocation(
  session: AuthSession,
  businessId: string,
  locationId: string
) {
  const access = session.authorization.locationAccess;

  if (
    businessId !== session.business.id ||
    (!access.hasGlobalAccess &&
      !access.locations.some(
        (location) => location.id === locationId
      ))
  ) {
    throw new ApiError(
      403,
      "PRINT_SCOPE_MISMATCH",
      "La configuración no corresponde al negocio o sede autorizados."
    );
  }
}

export async function getPrintTriggerSettings(
  session: AuthSession,
  locationId: string,
  signal: AbortSignal
) {
  const requestedId = id.parse(locationId);

  const response = await request(
    `/print-trigger-settings?locationId=${requestedId}`,
    settingsResponseSchema,
    {
      accessToken: session.accessToken,
      signal,
      cache: "no-store",
    }
  );

  const settings = response.data.settings;

  verifyLocation(session, settings.businessId, settings.locationId);

  if (settings.locationId !== requestedId) {
    throw new ApiError(
      502,
      "PRINT_SETTINGS_MISMATCH",
      "El servidor devolvió la configuración de otra sede."
    );
  }

  return settings;
}

export async function savePrintTriggerSettings(
  session: AuthSession,
  input: PrintSettingsInput,
  signal: AbortSignal
) {
  const body = printSettingsInputSchema.parse(input);

  const response = await request(
    "/print-trigger-settings",
    settingsResponseSchema,
    {
      method: "PUT",
      accessToken: session.accessToken,
      signal,
      body,
    }
  );

  const settings = response.data.settings;

  verifyLocation(session, settings.businessId, settings.locationId);

  if (settings.locationId !== body.locationId) {
    throw new ApiError(
      502,
      "PRINT_SETTINGS_MISMATCH",
      "El servidor devolvió la configuración de otra sede."
    );
  }

  return settings;
}

export async function requestPrintTrigger(
  session: AuthSession,
  input: PrintTriggerInput,
  signal: AbortSignal
): Promise<PrintTriggerResult> {
  const body = printTriggerInputSchema.parse(input);

  const response = await request(
    "/print-triggers",
    triggerResponseSchema,
    {
      method: "POST",
      accessToken: session.accessToken,
      signal,
      body,
    }
  );

  const result = response.data;

  const sameSource = Object.entries(body.source).every(
    ([key, value]) =>
      (result.source as Record<string, unknown>)[key] === value
  );

  if (
    result.trigger !== body.trigger ||
    result.paperWidth !== body.paperWidth ||
    !sameSource
  ) {
    throw new ApiError(
      502,
      "PRINT_TRIGGER_RESPONSE_MISMATCH",
      "La respuesta de impresión no corresponde al documento solicitado."
    );
  }

  return result;
}

export function printTriggerMessage(
  result: PrintTriggerResult
): string {
  if (result.outcome === "BLOCKED" || result.outcome === "SKIPPED") {
    return result.issue.message;
  }

  switch (result.job.state) {
    case "QUEUED":
      return "Trabajo encolado; papel pendiente de verificar.";
    case "RESERVED":
      return "Trabajo reservado por el agente.";
    case "DISPATCH_AUTHORIZED":
      return "Envío autorizado al agente.";
    case "EXECUTION_FINISHED":
      return "Auxiliar finalizado; papel sin verificar.";
    case "PHYSICALLY_CONFIRMED":
      return "Impresión física confirmada.";
    case "FAILED_BEFORE_SEND":
      return "El trabajo falló antes del envío. Requiere revisión.";
    case "OUTCOME_UNKNOWN":
      return "Resultado incierto: requiere revisión. No reenviar.";
    case "CANCELLED":
      return "Trabajo de impresión cancelado.";
  }
}
