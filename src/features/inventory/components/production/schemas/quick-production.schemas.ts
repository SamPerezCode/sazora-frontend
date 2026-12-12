import { z } from "zod";
import {
  additionalCostsSchema,
  productionCostSummarySchema,
} from "../../../schemas/production-cost.schema";

import {
  movementSummary,
  movementDetail,
  movementLine,
} from "../../../schemas/inventory-audit.schema";

export const productionMovementSummary = movementSummary.extend({
  movementType: z.literal("PRODUCTION"),
  sourceType: z.string().nullable(),
  sourceId: z.string().nullable(),
});

export const quickProductionSchema = movementDetail.extend({
  additionalCosts: additionalCostsSchema.optional(),
  costSummary: productionCostSummarySchema.nullable().optional(),
  movementType: z.literal("PRODUCTION"),
  sourceType: z.literal("PRODUCTION_BATCH").nullable(),
  sourceId: z.string().nullable(),
  lines: z.array(
    movementLine.extend({
      notes: z.string().nullable(),
    })
  ),
});

export type QuickProduction = z.infer<typeof quickProductionSchema>;

export type QuickProductionSummary = z.infer<
  typeof productionMovementSummary
>;

export type QuickProductionLine = QuickProduction["lines"][number];
