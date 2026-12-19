import { beforeEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { reportSession } from "./fixtures/product-sales-report";
const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../src/lib/http/client", async (original) => ({
  ...(await original<object>()),
  request: mocks.request,
}));
vi.mock("../src/app/layout/shell-context", () => ({
  useAppShell: () => ({
    session: {
      ...reportSession,
      authorization: {
        ...reportSession.authorization,
        permissions: [
          "inventory.items.read",
          "inventory.valuation.manage",
        ],
      },
    },
  }),
}));
vi.mock(
  "../src/features/inventory/components/InventoryLocationUI",
  async (original) => ({
    ...(await original<object>()),
    WriteModal: ({
      children,
    }: {
      children: import("react").ReactNode;
    }) => createElement("section", null, children),
  })
);
import {
  canCorrectCost,
  correctionUnitCost,
  multiply,
} from "../src/features/inventory/utils/inventory-value";
import { canRunInventoryAction } from "../src/features/inventory/utils/inventory-access";
import {
  correctCost,
  readCostEvents,
} from "../src/features/inventory/services/inventory-cost-correction.service";
import { InventoryCostCorrectionDialog } from "../src/features/inventory/components/InventoryCostCorrectionDialog";
import type { InventoryWorkspace } from "../src/features/inventory/services/inventory-location.service";
const valuationSession = {
  ...reportSession,
  authorization: {
    ...reportSession.authorization,
    permissions: [
      "inventory.items.read",
      "inventory.valuation.manage",
    ],
  },
};
const balance = {
  inventoryItemId: "7",
  sku: "MP-001",
  name: "Vitina",
  itemType: "RAW_MATERIAL" as const,
  baseUnit: "GRAM" as const,
  isItemActive: true,
  location: {
    id: "2",
    code: "PLANTA",
    name: "Planta",
    locationType: "PRODUCTION_WAREHOUSE" as const,
    isActive: true,
  },
  currentStock: "5000.000",
  minimumStock: "0",
  stockStatus: "AVAILABLE" as const,
  averageUnitCost: "26600.000000",
  inventoryValue: "133000000.000000",
  valuationStatus: "VALUED" as const,
  migratedFromLegacy: false,
};
const input = {
  idempotencyKey: "c9475357-668a-4caa-b28d-33dec09329ae",
  unitCost: "5.32",
  expectedQuantity: "5000.000",
  expectedUnitCost: "26600.000000",
  expectedInventoryValue: "133000000.000000",
  reason: "Package total entered as unit cost",
};
const event = {
  id: "1",
  inventoryItemId: "7",
  locationId: "2",
  eventType: "COST_CORRECTION",
  quantitySnapshot: "5000.000",
  previousAverageUnitCost: "26600.000000",
  newAverageUnitCost: "5.320000",
  previousInventoryValue: "133000000.000000",
  newInventoryValue: "26600.000000",
  reason: input.reason,
  createdByMembershipId: "1",
  createdAt: "2026-12-19T18:00:00Z",
};
beforeEach(() => {
  mocks.request.mockReset();
});
it("converts the package total to cost per gram using decimal arithmetic", () => {
  expect(correctionUnitCost("TOTAL", "26600", "5000")).toBe(
    "5.320000"
  );
  expect(correctionUnitCost("UNIT", "5.32", "5000")).toBe("5.320000");
  expect(
    multiply("5000", correctionUnitCost("TOTAL", "26600", "5000"))
  ).toBe("26600.000000");
  expect(correctionUnitCost("TOTAL", "1", "3")).toBe("0.333333");
  for (const args of [
    ["TOTAL", "0", "5000"],
    ["TOTAL", "1", "0"],
    ["UNIT", "-1", "5"],
    ["TOTAL", "5,32", "5"],
  ] as const)
    expect(() => correctionUnitCost(...args)).toThrow();
});
it("offers corrections only for positive valued active location stock and checks the valuation permission", () => {
  expect(canCorrectCost(balance)).toBe(true);
  for (const row of [
    { ...balance, currentStock: "0" },
    { ...balance, currentStock: "-1" },
    { ...balance, valuationStatus: "UNVALUED" as const },
    { ...balance, inventoryValue: null },
    { ...balance, isItemActive: false },
    {
      ...balance,
      location: { ...balance.location, isActive: false },
    },
  ])
    expect(canCorrectCost(row)).toBe(false);
  expect(
    canRunInventoryAction(reportSession, "cost-correction")
  ).toBe(false);
  expect(
    canRunInventoryAction(
      {
        ...reportSession,
        authorization: {
          ...reportSession.authorization,
          permissions: ["inventory.valuation.manage"],
        },
      },
      "cost-correction"
    )
  ).toBe(true);
});
it("sends one scoped PUT preserving expected state and the stable operation key", async () => {
  mocks.request.mockImplementation(async (_url, schema) =>
    schema.parse({
      status: "success",
      data: {
        created: true,
        balance: {
          ...balance,
          averageUnitCost: "5.320000",
          inventoryValue: "26600.000000",
        },
        valuationEvent: event,
      },
    })
  );
  const signal = new AbortController().signal;
  await correctCost(valuationSession, signal, "7", "2", input);
  expect(mocks.request).toHaveBeenCalledTimes(1);
  expect(mocks.request.mock.calls[0][0]).toBe(
    "/inventory-items/7/locations/2/cost-correction"
  );
  expect(mocks.request.mock.calls[0][2]).toMatchObject({
    method: "PUT",
    body: input,
  });
});
it("rejects a different location or item in correction results and audit history", async () => {
  mocks.request.mockImplementation(async (_url, schema) =>
    schema.parse({
      status: "success",
      data: {
        created: true,
        balance: {
          ...balance,
          location: { ...balance.location, id: "1" },
        },
        valuationEvent: event,
      },
    })
  );
  await expect(
    correctCost(
      valuationSession,
      new AbortController().signal,
      "7",
      "2",
      input
    )
  ).rejects.toThrow("ubicación seleccionados");
  mocks.request.mockImplementation(async (_url, schema) =>
    schema.parse({
      status: "success",
      data: { valuationEvents: [{ ...event, inventoryItemId: "8" }] },
    })
  );
  await expect(
    readCostEvents(
      valuationSession,
      new AbortController().signal,
      "7",
      "2"
    )
  ).rejects.toThrow("historial");
});
it("shows the base unit, actual quantity and history without changing the general item editor", () => {
  const workspace = {
    items: [
      {
        id: "7",
        sku: "MP-001",
        name: "Vitina",
        itemType: "RAW_MATERIAL",
        baseUnit: "GRAM",
        isActive: true,
      },
    ],
    balances: [balance],
    locations: [
      {
        ...balance.location,
        businessId: "1",
        isInventoryLocation: true,
      },
    ],
  } as unknown as InventoryWorkspace;
  const html = renderToStaticMarkup(
    createElement(InventoryCostCorrectionDialog, {
      action: {
        kind: "cost-correction",
        itemId: "7",
        locationId: "2",
      },
      workspace,
      currency: "COP",
      onClose: vi.fn(),
      onSaved: vi.fn(),
    })
  );
  expect(html).toContain("Vitina");
  expect(html).toContain("Nuevo costo por gramo");
  expect(html).toContain("Historial de costos");
  expect(html).toContain("Motivo obligatorio");
  expect(mocks.request).not.toHaveBeenCalled();
});
