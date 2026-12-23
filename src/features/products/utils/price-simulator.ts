import {
  add,
  multiply,
  divide,
  fixed,
  decimal,
} from "../../inventory/utils/inventory-value";
import type { Balance } from "../../inventory/schemas/inventory-location.schema";
import type { ConsumptionLink } from "../../inventory/services/inventory-workspace";

export function parseSimulationNumber(value: string): string | null {
  const normalized = value.trim().replace(",", ".");
  if (!/^\d{1,12}(?:\.\d{1,6})?$/.test(normalized)) return null;
  return normalized;
}

export function suggestedPrice(
  cost: string,
  first: string,
  second: string
) {
  const result = multiply(
    multiply(cost, divide(first, "100")),
    divide(second, "100")
  );
  const cents = (fixed(result) + 5000n) / 10000n;
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, "0")}`;
}

export function priceMetrics(cost: string, price: string) {
  const profit = decimal(fixed(price) - fixed(cost));
  return {
    profit: Number(profit),
    margin:
      fixed(price) > 0n ? Number(divide(profit, price)) * 100 : null,
    costShare:
      fixed(price) > 0n ? Number(divide(cost, price)) * 100 : null,
    markup:
      fixed(cost) > 0n ? Number(divide(profit, cost)) * 100 : null,
  };
}

export function inventoryProductCost(
  links: ConsumptionLink[],
  balances: Balance[],
  locationId: string
): string | null {
  if (!links.length) return null;
  const costs: string[] = [];
  for (const link of links) {
    const balance = balances.find(
      (entry) =>
        entry.inventoryItemId === link.inventoryItemId &&
        entry.location.id === locationId
    );
    if (
      !balance ||
      balance.valuationStatus !== "VALUED" ||
      balance.averageUnitCost === null
    )
      return null;
    costs.push(
      multiply(link.quantityPerProduct, balance.averageUnitCost)
    );
  }
  return add(...costs);
}

export interface SimulationRecipe {
  id: string;
  name: string;
  isActive: boolean;
  inputs: { inventoryItemId: string; quantity: string }[];
  outputs: {
    inventoryItemId: string;
    quantity: string;
    costAllocationPercentage: string;
  }[];
}

export function recipeProductCost(
  link: ConsumptionLink,
  recipe: SimulationRecipe,
  balances: Balance[],
  locationId: string
): string | null {
  const output = recipe.outputs.find(
    (entry) => entry.inventoryItemId === link.inventoryItemId
  );
  if (
    !recipe.isActive ||
    !output ||
    fixed(output.quantity) <= 0n ||
    !recipe.inputs.length
  )
    return null;
  const costs: string[] = [];
  for (const input of recipe.inputs) {
    const balance = balances.find(
      (entry) =>
        entry.inventoryItemId === input.inventoryItemId &&
        entry.location.id === locationId
    );
    if (
      !balance ||
      balance.valuationStatus !== "VALUED" ||
      balance.averageUnitCost === null
    )
      return null;
    costs.push(multiply(input.quantity, balance.averageUnitCost));
  }
  return multiply(
    divide(
      multiply(
        add(...costs),
        divide(output.costAllocationPercentage, "100")
      ),
      output.quantity
    ),
    link.quantityPerProduct
  );
}
