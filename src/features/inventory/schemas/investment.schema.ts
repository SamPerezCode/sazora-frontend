import { z } from "zod";

const amount = z.string().regex(/^-?\d+(?:\.\d+)?$/);
export const investmentTotalsSchema = z.object({
  stockValue: amount.nullable(),
  knownStockValue: amount,
  equipmentAcquisitionValue: amount.nullable(),
  knownEquipmentAcquisitionValue: amount,
  totalRecordedValue: amount.nullable(),
  knownRecordedValue: amount,
  isComplete: z.boolean(),
  unvaluedStockCount: z.number().int().nonnegative(),
  unvaluedAssetCount: z.number().int().nonnegative(),
  activeAssetCount: z.number().int().nonnegative(),
});
const group = z.object({
  category: z.string(),
  itemCount: z.number(),
  value: amount.nullable(),
  knownValue: amount,
  unvaluedCount: z.number(),
});
export const investmentSchema = investmentTotalsSchema.extend({
  basis: z.literal("CURRENT_STOCK_PLUS_ACTIVE_EQUIPMENT_ACQUISITION"),
  byItemType: z.array(group),
  byAssetCategory: z.array(group),
  byLocation: z.array(
    investmentTotalsSchema.extend({
      location: z.object({
        id: z.string(),
        code: z.string(),
        name: z.string(),
      }),
    })
  ),
});
export type Investment = z.infer<typeof investmentSchema>;
