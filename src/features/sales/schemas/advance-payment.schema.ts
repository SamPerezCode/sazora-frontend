import { z } from "zod";
import { paymentAmount } from "./checkout.schema";
import { printTriggerInputSchema } from "../../printing/services/print-trigger.service";

const id = z.string().regex(/^[1-9]\d*$/);
export const advancePaymentInput = z
  .object({
    cashSessionId: id,
    printReceipt: z.boolean().optional(),
    printKitchen: z.boolean().optional(),
    idempotencyKey: z.uuid(),
    payments: z
      .array(
        z
          .object({
            paymentMethodId: id,
            amount: paymentAmount,
            tenderedAmount: paymentAmount.optional(),
            reference: z.string().max(120).nullable(),
            notes: z.string().max(500).nullable(),
          })
          .strict(),
      )
      .min(1)
      .max(20),
    deliveryAddress: z.string().trim().min(1).max(300).optional(),
  })
  .strict();

export const advanceFlowSchema = z.object({
  created: z.boolean().optional(),
  payment: z.object({
    verified: z.literal(true),
    currentStatus: z.enum(["VERIFIED", "CONSUMED", "REFUNDED"]),
    paymentBatchId: id,
    verifiedAt: z.string().nullable(),
    paidTotal: z.string(),
    changeTotal: z.string(),
  }),
  confirmation: z.object({
    status: z.enum(["CONFIRMED", "PENDING"]),
    canRetry: z.boolean(),
    issue: z.object({ code: z.string(), message: z.string() }).nullable(),
  }),
  order: z.object({
    id,
    locationId: id,
    status: z.enum(["OPEN", "CONFIRMED", "DELIVERED", "CLOSED", "CANCELLED"]),
    serviceType: z.enum(["TAKEAWAY", "DELIVERY"]),
  }),
  receipt: z.object({
    id: z.uuid(),
    type: z.literal("ADVANCE_PAYMENT_RECEIPT"),
    autoPrintRequested: z.boolean().optional(),
    kitchenAutoPrintRequested: z.boolean().optional(),
    paymentBatchId: id,
    stateAtIssue: z.literal("VERIFIED"),
    paperWidth: z.union([z.literal(58), z.literal(80)]),
    business: z.object({ id }),
    order: z.object({ id }),
  }),
  currentDocumentStatus: z.enum(["VERIFIED", "CONSUMED", "REFUNDED"]),
  finalSaleId: id.nullable(),
  kitchenDocuments: z.array(
    z.object({
      kitchenTicketId: id,
      kitchenTicketPrintId: id,
      preparationAreaId: id,
      ticketVersion: z.number().int().positive(),
    }),
  ),
  printTriggers: z.array(printTriggerInputSchema),
});
export const advanceFlowResponse = z.object({
  status: z.literal("success"),
  data: advanceFlowSchema,
});
export type AdvanceFlow = z.infer<typeof advanceFlowSchema>;
