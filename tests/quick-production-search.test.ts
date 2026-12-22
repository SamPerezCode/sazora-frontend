import { expect, it } from "vitest";
import { productionMovementSummary } from "../src/features/inventory/components/production/schemas/quick-production.schemas";
import { matchesQuickProduction } from "../src/features/inventory/components/production/utils/quick-production.utils";

const row = productionMovementSummary.parse({
  id: "125",
  businessId: "1",
  location: null,
  movementType: "PRODUCTION",
  sourceType: "PRODUCTION_BATCH",
  sourceId: "125",
  externalReference: null,
  notes: null,
  createdByName: "Sam Pérez",
  createdAt: "2026-12-22T19:00:00Z",
  lineCount: 3,
});
const detail = {
  lines: [
    { inventoryItemName: "Harina" },
    { inventoryItemName: "Leche" },
    { inventoryItemName: "Pan de queso" },
  ],
};

it("busca por código, responsable sin acentos y todas las líneas", () => {
  expect(matchesQuickProduction(row, detail, "P-125")).toBe(true);
  expect(matchesQuickProduction(row, detail, "M-125")).toBe(true);
  expect(matchesQuickProduction(row, detail, "perez")).toBe(true);
  expect(matchesQuickProduction(row, detail, "leche")).toBe(true);
  expect(matchesQuickProduction(row, detail, "pan queso")).toBe(true);
  expect(matchesQuickProduction(row, detail, "café")).toBe(false);
  expect(matchesQuickProduction(row, undefined, "  ")).toBe(true);
});
