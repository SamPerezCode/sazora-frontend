import { z } from "zod";
import { add, fixed } from "../utils/inventory-value";
export const additionalCostSchema = z
  .object({
    concept: z
      .string()
      .trim()
      .min(1, "Escribe el concepto del costo.")
      .max(120),
    amount: z
      .string()
      .trim()
      .regex(
        /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/,
        "Escribe un importe con máximo dos decimales."
      )
      .refine(
        (v) => /^\d+(\.\d{1,2})?$/.test(v) && fixed(v) > 0n,
        "El costo debe ser mayor que cero."
      ),
    costType: z.enum(["ACTUAL", "ESTIMATED"]),
    notes: z.string().trim().max(500).nullable(),
  })
  .strict();
export const additionalCostsSchema = z
  .array(additionalCostSchema)
  .max(50, "Puedes registrar hasta 50 costos.");
const amount = z.string().regex(/^\d+(?:\.\d+)?$/);
export const productionCostSummarySchema = z.object({
  materialCost: amount,
  additionalCost: amount,
  estimatedAdditionalCost: amount,
  totalCost: amount,
  hasEstimatedCosts: z.boolean(),
});
export type AdditionalCost = z.infer<typeof additionalCostSchema>;
export type ProductionCostSummary = z.infer<
  typeof productionCostSummarySchema
>;
export function additionalCostTotal(
  lines: AdditionalCost[]
): string | null {
  const parsed = additionalCostsSchema.safeParse(lines);
  return parsed.success
    ? add("0", ...parsed.data.map((row) => row.amount))
    : null;
}
