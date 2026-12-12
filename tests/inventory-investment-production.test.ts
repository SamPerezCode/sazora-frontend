import {
  beforeEach,
  afterEach,
  describe,
  it,
  expect,
  vi,
} from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { AuthSession } from "../src/features/auth/types/auth.types";
const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../src/lib/http/client", async (original) => ({
  ...(await original<object>()),
  request: mocks.request,
}));
import { ApiError } from "../src/lib/http/client";
import { investmentSchema } from "../src/features/inventory/schemas/investment.schema";
import { InventoryInvestment } from "../src/features/inventory/components/InventoryInvestment";
import { ProductionCostBreakdown } from "../src/features/inventory/components/ProductionAdditionalCosts";
import {
  additionalCostsSchema,
  additionalCostTotal,
  productionCostSummarySchema,
} from "../src/features/inventory/schemas/production-cost.schema";
import {
  createAssetSchema,
  updateAssetSchema,
  assetFieldsSchema,
} from "../src/features/inventory/schemas/inventory-asset.schema";
import {
  listAssets,
  getAsset,
  saveAsset,
  prepareAssetCreation,
  readPendingAsset,
} from "../src/features/inventory/services/inventory-assets.service";
import { loadSummary } from "../src/features/inventory/services/inventory-location.service";
import {
  quickCreateSchema,
  completeOrderSchema,
  createOrderSchema,
} from "../src/features/inventory/components/production/schemas/production.schemas";
import { recipeCostProjection } from "../src/features/inventory/components/production/utils/recipe-costs";
import { estimate } from "../src/features/inventory/components/production/utils/production.utils";
import { getOrderMovement } from "../src/features/inventory/components/production/services/production.queries";
import {
  registerQuickProduction,
  saveOrder,
} from "../src/features/inventory/components/production/services/production.mutations";

const assetId = "00000000-0000-4000-8000-000000000001";
const fields = {
  locationId: "2",
  code: "HOR-001",
  name: "Horno principal",
  category: "OVEN" as const,
  status: "OPERATIONAL" as const,
  acquisitionDate: null,
  acquisitionCost: null as string | null,
  brand: null,
  model: null,
  serialNumber: null,
  notes: null,
  retirementReason: null as string | null,
};
const asset = {
  ...fields,
  id: assetId,
  businessId: "1",
  version: 1,
  createdAt: "2026-12-12T18:00:00Z",
  updatedAt: "2026-12-12T18:00:00Z",
};
const totals = {
  stockValue: null,
  knownStockValue: "100.000000",
  equipmentAcquisitionValue: null,
  knownEquipmentAcquisitionValue: "200.000000",
  totalRecordedValue: null,
  knownRecordedValue: "300.000000",
  isComplete: false,
  unvaluedStockCount: 1,
  unvaluedAssetCount: 1,
  activeAssetCount: 3,
};
const investment = {
  ...totals,
  basis: "CURRENT_STOCK_PLUS_ACTIVE_EQUIPMENT_ACQUISITION" as const,
  byItemType: [],
  byAssetCategory: [],
  byLocation: [
    {
      ...totals,
      location: { id: "2", code: "PL-02", name: "Planta" },
    },
  ],
};
const cost = {
  concept: "Gas",
  amount: "25000.00",
  costType: "ESTIMATED" as const,
  notes: null,
};
let session: AuthSession;
beforeEach(() => {
  vi.resetAllMocks();
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  session = {
    business: { id: "1" },
    membership: { id: "3" },
    accessToken: "test-token",
    authorization: {
      roles: ["ADMIN"],
      permissions: [
        "inventory.assets.read",
        "inventory.assets.manage",
        "inventory.reports.read",
        "inventory.movements.read",
        "production.orders.read",
        "production.orders.manage",
        "production.orders.execute",
        "production.quick.create",
      ],
      locationAccess: {
        hasGlobalAccess: true,
        defaultLocationId: "2",
        locations: [{ id: "2" }, { id: "3" }],
      },
    },
  } as AuthSession;
  mocks.request.mockImplementation(
    async (
      _path: string,
      schema: { parse: (v: unknown) => unknown }
    ) => schema.parse({ status: "success", data: { asset } })
  );
});
afterEach(() => vi.unstubAllGlobals());
const signal = () => new AbortController().signal;
describe("valor de inversión", () => {
  it("conserva null y los importes conocidos, sin fabricar totales completos", () => {
    const parsed = investmentSchema.parse(investment);
    expect(parsed.totalRecordedValue).toBeNull();
    expect(parsed.knownRecordedValue).toBe("300.000000");
    const html = renderToStaticMarkup(
      createElement(InventoryInvestment, {
        investment: parsed,
        currency: "COP",
      })
    );
    expect(html).toContain("Valoración incompleta");
    expect(html).toContain("Valor conocido de existencias");
    expect(html).toContain("Valor conocido de equipos");
    expect(html).toContain("1 existencia");
    expect(html).toContain("1 equipo por valorar");
  });
  it("muestra un cero registrado y valoración completa", () => {
    const value = {
      ...investment,
      stockValue: "0.000000",
      equipmentAcquisitionValue: "0.000000",
      totalRecordedValue: "0.000000",
      knownRecordedValue: "0.000000",
      isComplete: true,
      unvaluedStockCount: 0,
      unvaluedAssetCount: 0,
    };
    const html = renderToStaticMarkup(
      createElement(InventoryInvestment, {
        investment: value,
        currency: "COP",
        comparison: false,
      })
    );
    expect(html).toContain("Inversión registrada");
    expect(html).toMatch(/\$\s*0/);
    expect(html).not.toContain("Valoración incompleta");
  });
  it("omite locationId en alcance global y no envía filtros de período al valor actual", async () => {
    mocks.request.mockRejectedValueOnce(new Error("stop"));
    await expect(loadSummary(session, signal(), "")).rejects.toThrow(
      "stop"
    );
    expect(mocks.request.mock.calls[0][0]).toBe(
      "/inventory-reports/summary"
    );
  });
  it("no permite un resumen sin ubicación a un usuario restringido", async () => {
    session.authorization.locationAccess.hasGlobalAccess = false;
    await expect(
      loadSummary(session, signal(), "")
    ).rejects.toMatchObject({
      code: "LOCATION_ACCESS_DENIED",
    });
    expect(mocks.request).not.toHaveBeenCalled();
  });
});
describe("equipos individuales y concurrencia", () => {
  it("usa acquisitionCost y diferencia vacío, cero y valor positivo", () => {
    expect(
      assetFieldsSchema.parse(fields).acquisitionCost
    ).toBeNull();
    expect(
      prepareAssetCreation(session, {
        ...fields,
        acquisitionCost: "0",
      }).acquisitionCost
    ).toBe("0.00");
    expect(
      createAssetSchema.safeParse({
        ...fields,
        acquisitionValue: "1",
        idempotencyKey: assetId,
      }).success
    ).toBe(false);
  });
  it("persiste clave y cuerpo antes del primer envío y los conserva después de perder la respuesta", async () => {
    const body = prepareAssetCreation(session, fields);
    expect(readPendingAsset(session)).toEqual(body);
    mocks.request.mockRejectedValueOnce(
      new ApiError(0, "NETWORK_ERROR", "Respuesta perdida")
    );
    await expect(saveAsset(session, body)).rejects.toThrow();
    const recovered = prepareAssetCreation(session, {
      ...fields,
      name: "Otro nombre",
    });
    expect(recovered).toEqual(body);
    expect(mocks.request).toHaveBeenCalledOnce();
    await saveAsset(session, recovered);
    expect(mocks.request.mock.calls[1][2].body).toEqual(body);
  });
  it("el listado pagina y filtra sin utilizar la marca como búsqueda separada", async () => {
    mocks.request.mockImplementationOnce(async (_p, s) =>
      s.parse({
        status: "success",
        data: {
          assets: [asset],
          pagination: {
            page: 2,
            pageSize: 20,
            total: 25,
            totalPages: 2,
          },
        },
      })
    );
    const result = await listAssets(session, signal(), {
      locationId: "2",
      category: "OVEN",
      status: "MAINTENANCE",
      search: "HOR",
      page: "2",
      pageSize: "20",
    });
    expect(result.pagination.total).toBe(25);
    expect(mocks.request.mock.calls[0][0]).toContain("page=2");
  });
  it("usa PUT con DTO completo y versión para un traslado, sin clave ni campos internos", async () => {
    const moved = { ...fields, locationId: "3", version: 1 };
    mocks.request.mockImplementationOnce(async (_p, s) =>
      s.parse({
        status: "success",
        data: { asset: { ...asset, locationId: "3", version: 2 } },
      })
    );
    await saveAsset(session, moved, assetId);
    expect(mocks.request.mock.calls[0][2]).toMatchObject({
      method: "PUT",
      body: moved,
    });
    expect(mocks.request.mock.calls[0][2].body).not.toHaveProperty(
      "idempotencyKey"
    );
  });
  it("requiere motivo de baja y conserva el registro", () => {
    expect(
      updateAssetSchema.safeParse({
        ...fields,
        status: "RETIRED",
        version: 1,
      }).success
    ).toBe(false);
    expect(
      updateAssetSchema.parse({
        ...fields,
        status: "RETIRED",
        retirementReason: "Fin de vida útil",
        version: 1,
      }).status
    ).toBe("RETIRED");
  });
  it("no reintenta automáticamente un conflicto de versión", async () => {
    mocks.request.mockRejectedValueOnce(
      new ApiError(
        409,
        "INVENTORY_ASSET_VERSION_CONFLICT",
        "Actualizado"
      )
    );
    await expect(
      saveAsset(session, { ...fields, version: 1 }, assetId)
    ).rejects.toMatchObject({
      code: "INVENTORY_ASSET_VERSION_CONFLICT",
    });
    expect(mocks.request).toHaveBeenCalledOnce();
  });
  it("permite consulta sin gestión y bloquea escritura antes de la red", async () => {
    session.authorization.permissions = ["inventory.assets.read"];
    mocks.request.mockImplementationOnce(async (_p, s) =>
      s.parse({ status: "success", data: { asset, events: [] } })
    );
    await getAsset(session, signal(), assetId);
    await expect(
      saveAsset(session, { ...fields, version: 1 }, assetId)
    ).rejects.toMatchObject({ status: 403 });
    expect(mocks.request).toHaveBeenCalledOnce();
  });
  it("rechaza equipos de otra empresa o ubicación no autorizada", async () => {
    mocks.request.mockImplementationOnce(async (_p, s) =>
      s.parse({
        status: "success",
        data: { asset: { ...asset, businessId: "99" }, events: [] },
      })
    );
    await expect(
      getAsset(session, signal(), assetId)
    ).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
  });
});

const line = (id: string, q: string) => ({
  id,
  inventoryItemId: id,
  inventoryItemName: "Artículo " + id,
  inventoryItemSku: null,
  baseUnit: "UNIT" as const,
  plannedQuantity: q,
  actualQuantity: null,
});
const order = {
  inputs: [line("1", "1.000")],
  outputs: [
    { ...line("2", "6.000"), costAllocationPercentage: "100.000000" },
  ],
};
const balances = [
  {
    inventoryItemId: "1",
    valuationStatus: "VALUED",
    averageUnitCost: "3700.000000",
    inventoryValue: "37000.000000",
    currentStock: "10.000",
  },
  {
    inventoryItemId: "2",
    valuationStatus: "VALUED",
    averageUnitCost: "1147.000000",
    inventoryValue: "75702.000000",
    currentStock: "66.000",
  },
] as Parameters<typeof estimate>[1];
describe("costos adicionales y distribución de producción", () => {
  it.each(["0", "-1", "1.001", "1,00", "1000000000000"])(
    "rechaza importe inválido %s",
    (amount) => {
      expect(
        additionalCostsSchema.safeParse([{ ...cost, amount }]).success
      ).toBe(false);
    }
  );
  it("rechaza conceptos vacíos, tipos inventados, notas largas y más de 50 líneas", () => {
    expect(
      additionalCostsSchema.safeParse([{ ...cost, concept: " " }])
        .success
    ).toBe(false);
    expect(
      additionalCostsSchema.safeParse([{ ...cost, costType: "REAL" }])
        .success
    ).toBe(false);
    expect(
      additionalCostsSchema.safeParse([
        { ...cost, notes: "x".repeat(501) },
      ]).success
    ).toBe(false);
    expect(
      additionalCostsSchema.safeParse(Array(51).fill(cost)).success
    ).toBe(false);
  });
  it("suma decimales sin pérdidas de punto flotante", () => {
    expect(
      additionalCostTotal([
        { ...cost, amount: "0.10" },
        { ...cost, amount: "0.20" },
      ])
    ).toBe("0.300000");
  });
  it("suma adicionales una sola vez y distingue costo unitario del lote y nuevo promedio", () => {
    const result = estimate(
      order,
      balances,
      { "1": "1.000", "2": "6.000" },
      "25000.00"
    );
    expect(result.material).toBe("3700.000000");
    expect(result.total).toBe("28700.000000");
    expect(result.outputs[0].unitCost).toBe("4783.333333");
    expect(result.outputs[0].average).toBe("1450.027778");
  });
  it("distribuye 70/30 y cierra exactamente el total con varios productos", () => {
    const mixed = {
      ...order,
      outputs: [
        {
          ...line("2", "15.000"),
          costAllocationPercentage: "70.000000",
        },
        {
          ...line("3", "8.000"),
          costAllocationPercentage: "30.000000",
        },
      ],
    };
    const result = estimate(
      mixed,
      balances,
      { "1": "1.000", "2": "15.000", "3": "8.000" },
      "22000.00"
    );
    expect(result.outputs.map((l) => l.value)).toEqual([
      "17990.000000",
      "7710.000000",
    ]);
    expect(result.total).toBe("25700.000000");
    expect(result.outputs[1].average).toBe(
      result.outputs[1].unitCost
    );
  });
  it("no convierte un insumo sin costo en cero y permite resultados sin existencias previas", () => {
    const unknown = [
      {
        ...balances[0],
        averageUnitCost: null,
        valuationStatus: "UNVALUED_LEGACY",
        inventoryValue: null,
      },
    ];
    expect(
      estimate(order, unknown, { "1": "1", "2": "6" }, "25").total
    ).toBeNull();
    const result = estimate(
      order,
      [balances[0]],
      { "1": "1", "2": "6" },
      "25"
    );
    expect(result.outputs[0].unitCost).toBe(
      result.outputs[0].average
    );
  });
  it("los otros costos guardados del lote no se multiplican por batchQuantity", () => {
    const recipe = {
      ...order,
      inputs: order.inputs.map((l) => ({
        ...l,
        quantity: "1.000",
        notes: null,
      })),
      outputs: order.outputs.map((l) => ({
        ...l,
        quantity: "6.000",
        notes: null,
      })),
    } as Parameters<typeof recipeCostProjection>[0];
    expect(
      recipeCostProjection(recipe, "2.000", balances, [cost]).total
    ).toBe("32400.000000");
  });
  it("crear y completar usan nombres del contrato y reemplazan la lista completa, incluso []", () => {
    const draft = createOrderSchema.parse({
      recipeId: "1",
      locationId: "2",
      batchQuantity: "2.000",
      plannedFor: null,
      notes: null,
      additionalCosts: [cost],
    });
    expect(draft.additionalCosts).toEqual([cost]);
    const completion = {
      version: 2,
      inputs: [{ inventoryItemId: "1", quantity: "1.000" }],
      outputs: [{ inventoryItemId: "2", quantity: "6.000" }],
    };
    expect(completeOrderSchema.parse(completion)).not.toHaveProperty(
      "additionalCosts"
    );
    expect(
      completeOrderSchema.parse({
        ...completion,
        additionalCosts: [],
      }).additionalCosts
    ).toEqual([]);
    expect(
      completeOrderSchema.safeParse({
        ...completion,
        outputs: [
          {
            ...completion.outputs[0],
            costAllocationPercentage: "100",
          },
        ],
      }).success
    ).toBe(false);
  });
  it("exige distribución exacta de 100 y cantidades con máximo tres decimales", () => {
    const body = {
      locationId: "2",
      notes: null,
      inputs: [
        { inventoryItemId: "1", quantity: "1.000", notes: null },
      ],
      outputs: [
        {
          inventoryItemId: "2",
          quantity: "6.000",
          costAllocationPercentage: "100.000000",
          notes: null,
        },
      ],
      additionalCosts: [cost],
    };
    expect(quickCreateSchema.parse(body).additionalCosts).toEqual([
      cost,
    ]);
    expect(
      quickCreateSchema.safeParse({
        ...body,
        outputs: [
          {
            ...body.outputs[0],
            costAllocationPercentage: "99.999999",
          },
        ],
      }).success
    ).toBe(false);
    expect(
      quickCreateSchema.safeParse({
        ...body,
        inputs: [{ ...body.inputs[0], quantity: "1.0001" }],
      }).success
    ).toBe(false);
  });
  it("no inventa un desglose histórico cero y conserva el indicador de costos estimados", () => {
    expect(() =>
      renderToStaticMarkup(
        createElement(ProductionCostBreakdown, {
          summary: {
            materialCost: "10",
            additionalCost: "5",
            estimatedAdditionalCost: "5",
            totalCost: "15",
            hasEstimatedCosts: true,
          },
          costs: [cost],
          currency: "",
          completed: true,
        })
      )
    ).not.toThrow();
    expect(
      renderToStaticMarkup(
        createElement(ProductionCostBreakdown, {
          summary: null,
          costs: [],
          currency: "COP",
          completed: true,
        })
      )
    ).toContain("Desglose no registrado");
    const summary = productionCostSummarySchema.parse({
      materialCost: "3700",
      additionalCost: "25000",
      estimatedAdditionalCost: "25000",
      totalCost: "28700",
      hasEstimatedCosts: true,
    });
    expect(
      renderToStaticMarkup(
        createElement(ProductionCostBreakdown, {
          summary,
          costs: [cost],
          currency: "COP",
          completed: true,
        })
      )
    ).toContain("Incluye costos estimados");
  });
  it("no repite una producción inmediata al perder la respuesta", async () => {
    mocks.request.mockRejectedValueOnce(
      new ApiError(0, "NETWORK_ERROR", "Respuesta perdida")
    );
    await expect(
      registerQuickProduction(session, signal(), {
        locationId: "2",
        notes: null,
        inputs: [
          { inventoryItemId: "1", quantity: "1", notes: null },
        ],
        outputs: [
          {
            inventoryItemId: "2",
            quantity: "6",
            costAllocationPercentage: "100",
            notes: null,
          },
        ],
        additionalCosts: [cost],
      })
    ).rejects.toThrow();
    expect(mocks.request).toHaveBeenCalledOnce();
    expect(mocks.request.mock.calls[0][2].body).not.toHaveProperty(
      "idempotencyKey"
    );
  });
  it("consulta el movimiento de una orden por el endpoint de movimientos", async () => {
    mocks.request.mockRejectedValueOnce(new Error("stop"));
    await expect(
      getOrderMovement(session, signal(), {
        id: "9",
        businessId: "1",
        location: { id: "2" },
        inventoryMovementId: "125",
      } as Parameters<typeof getOrderMovement>[2])
    ).rejects.toThrow("stop");
    expect(mocks.request.mock.calls[0][0]).toBe(
      "/inventory-movements/125"
    );
  });
  it("envía la lista corregida al completar y no reintenta un conflicto", async () => {
    mocks.request.mockRejectedValueOnce(
      new ApiError(409, "VERSION_CONFLICT", "Conflicto")
    );
    const actualOrder = {
      ...order,
      id: "9",
      businessId: "1",
      location: { id: "2" },
      status: "IN_PROGRESS",
      version: 3,
    } as Parameters<typeof saveOrder>[2];
    await expect(
      saveOrder(session, signal(), actualOrder, {
        action: "complete",
        payload: {
          version: 3,
          inputs: [{ inventoryItemId: "1", quantity: "1" }],
          outputs: [{ inventoryItemId: "2", quantity: "6" }],
          additionalCosts: [
            { ...cost, costType: "ACTUAL", amount: "22000.00" },
          ],
        },
      })
    ).rejects.toMatchObject({ status: 409 });
    expect(mocks.request).toHaveBeenCalledOnce();
    expect(
      mocks.request.mock.calls[0][2].body.additionalCosts
    ).toHaveLength(1);
  });
});
