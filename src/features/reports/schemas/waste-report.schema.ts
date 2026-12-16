import { z } from "zod";
import { dashboardSchema } from "../../dashboard/schemas/dashboard.schema";
import { paginationSchema, scopeSchema } from "../schemas/reports.schema";
const decimal = z.string().regex(/^-?\d+(?:\.\d+)?$/);
const count = z.number().int().nonnegative();
const metrics = z.object({
  movementCount: count,
  lineCount: count,
  unvaluedLineCount: count,
  knownLossCost: decimal,
  lossCost: decimal.nullable(),
});
export const wasteReportSchema = z.object({
  business: dashboardSchema.shape.business,
  scope: scopeSchema,
  period: z.object({
    from: z.iso.date(),
    to: z.iso.date(),
    timezone: z.string(),
  }),
  dateBasis: z.literal("WASTE_RECORDED_AT"),
  costBasis: z.literal("RECORDED_INVENTORY_COST"),
  filters:z.object({inventoryItemId:z.string().nullable(),reasonCode:z.string().nullable()}),
  summary: metrics,
  reasonOptions: z.array(z.object({ code: z.string(), name: z.string() })),
  byUnit: z.array(z.object({ baseUnit: z.string(), quantity: decimal })),
  byReason: z.array(metrics.extend({ reasonCode: z.string() })),
  byItem: z.array(
    metrics.extend({
      inventoryItemId: z.string(),
      inventoryItemName: z.string(),
      baseUnit: z.string(),
      quantity: decimal,
    }),
  ),
  history: z.object({
    pagination: paginationSchema,
    rows: z.array(
      z.object({
        movementId: z.string(),
        movementLineId: z.string(),
        inventoryItemId: z.string(),
        inventoryItemName: z.string(),
        baseUnit: z.string(),
        quantity: decimal,
        locationId: z.string().nullable(),
        locationName: z.string().nullable(),
        reasonCode: z.string(),
        reason: z.string().nullable(),
        lineNotes: z.string().nullable(),
        unitCost: decimal.nullable(),
        lossCost: decimal.nullable(),
        createdAt: z.iso.datetime({ offset: true }),
        createdByName: z.string(),
        externalReference: z.string().nullable(),
      }),
    ),
  }),
});
export const wasteInputSchema = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
    locationId: z.string(),
    inventoryItemId: z.string(),
    reasonCode: z.string(),
  })
  .superRefine((value, context) => {
    if (
      value.from > value.to ||
      Date.parse(value.to) - Date.parse(value.from) > 366 * 86400000
    )
      context.addIssue({
        code: "custom",
        path: ["to"],
        message: "Selecciona un rango válido de hasta 366 días.",
      });
  });
