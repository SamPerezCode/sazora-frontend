import { describe, expect, it } from "vitest";
import {
  suggestedPrice,
  priceMetrics,
  parseSimulationNumber,
  inventoryProductCost,
  recipeProductCost,
} from "../src/features/products/utils/price-simulator";
import type { Balance } from "../src/features/inventory/schemas/inventory-location.schema";
import type { ConsumptionLink } from "../src/features/inventory/services/inventory-workspace";

describe("price simulator", () => {
  it("applies consecutive factors and rounds only the final price", () => {
    expect(suggestedPrice("1112.58", "150", "150")).toBe("2503.31");
    expect(suggestedPrice("100", "150", "150")).toBe("225.00");
    const metrics = priceMetrics("100", "225");
    expect(metrics.profit).toBe(125);
    expect(metrics.margin).toBeCloseTo(55.5556, 3);
    expect(metrics.markup).toBe(125);
  });
  it("handles losses and zero denominators", () => {
    expect(priceMetrics("100", "80").margin).toBe(-25);
    expect(priceMetrics("100", "0").margin).toBeNull();
    expect(priceMetrics("0", "10").markup).toBeNull();
  });
  it("accepts decimal comma without interpreting thousands or invalid values as zero", () => {
    expect(parseSimulationNumber("23,80")).toBe("23.80");
    for (const value of ["", "-1", "NaN", "1.000,50", "1e3"])
      expect(parseSimulationNumber(value)).toBeNull();
  });
  const links = [
    { inventoryItemId: "1", quantityPerProduct: "2" },
  ] as ConsumptionLink[];
  const balances = [
    {
      inventoryItemId: "1",
      location: { id: "plant" },
      averageUnitCost: "100",
      valuationStatus: "VALUED",
    },
  ] as Balance[];
  it("respects location, quantities and missing valuation", () => {
    expect(inventoryProductCost(links, balances, "plant")).toBe(
      "200.000000"
    );
    expect(inventoryProductCost(links, balances, "other")).toBeNull();
    expect(inventoryProductCost([], balances, "plant")).toBeNull();
    expect(
      inventoryProductCost(
        links,
        [{ ...balances[0], valuationStatus: "UNVALUED" }],
        "plant"
      )
    ).toBeNull();
  });
  it("allocates recipe cost by output yield and product consumption", () => {
    const recipe = {
      id: "r",
      name: "Recipe",
      isActive: true,
      inputs: [{ inventoryItemId: "1", quantity: "10" }],
      outputs: [
        {
          inventoryItemId: "2",
          quantity: "5",
          costAllocationPercentage: "50",
        },
      ],
    };
    expect(
      recipeProductCost(
        { ...links[0], inventoryItemId: "2" },
        recipe,
        balances,
        "plant"
      )
    ).toBe("200.000000");
    expect(
      recipeProductCost(
        { ...links[0], inventoryItemId: "2" },
        recipe,
        [],
        "plant"
      )
    ).toBeNull();
  });
});
