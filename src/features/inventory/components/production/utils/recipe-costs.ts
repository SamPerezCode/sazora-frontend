import type { z } from "zod";
import type { recipeSchema } from "../schemas/production.schemas";
import type { OrderResources } from "../types/production.types";
import { estimate } from "./production.utils";
import { multiply, quantity3 } from "../../../utils/inventory-value";
import {
  additionalCostTotal,
  type AdditionalCost,
} from "../../../schemas/production-cost.schema";

export function recipeCostProjection(
  recipe: z.infer<typeof recipeSchema>,
  batch: string,
  balances: OrderResources["balances"] | null,
  costs: AdditionalCost[]
) {
  const line = (row: (typeof recipe.inputs)[number]) => ({
    ...row,
    plannedQuantity: quantity3(multiply(row.quantity, batch)),
    actualQuantity: null,
  });
  const inputs = recipe.inputs.map(line),
    outputs = recipe.outputs.map((row) => ({
      ...line(row),
      costAllocationPercentage: row.costAllocationPercentage,
    }));
  const actual = Object.fromEntries(
    [...inputs, ...outputs].map((row) => [
      row.inventoryItemId,
      row.plannedQuantity,
    ])
  );
  return estimate(
    { inputs, outputs },
    balances ?? [],
    actual,
    additionalCostTotal(costs)
  );
}
