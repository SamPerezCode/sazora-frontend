import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { salesReportSchema } from "../src/features/reports/schemas/reports.schema";
import { SalesProfitability } from "../src/features/reports/components/SalesProfitability";
import {
  wasteInputSchema,
  wasteReportSchema,
} from "../src/features/reports/schemas/waste-report.schema";
import { productSalesReport } from "./fixtures/product-sales-report";
const adjustment = {
  status: "AVAILABLE",
  reason: null,
  dateBasis: "WASTE_RECORDED_AT",
  lossCost: "5000.000000",
  knownLossCost: "5000.000000",
  unvaluedLineCount: 0,
  profitAfterWaste: "10000.000000",
};
describe("mermas en rentabilidad", () => {
  it("conserva los nuevos importes del backend y muestra el resultado ajustado", () => {
    const fixture = productSalesReport(new URLSearchParams());
    const data = salesReportSchema.parse({
      ...fixture,
      profitability: { ...fixture.profitability, wasteAdjustment: adjustment },
    });
    expect(data.profitability.wasteAdjustment?.lossCost).toBe("5000.000000");
    const html = renderToStaticMarkup(
      <SalesProfitability data={data.profitability} currency="COP" />,
    );
    expect(html).toContain("Resultado después de mermas");
    expect(html).toContain("Mermas y desperdicios al costo");
  });
  it("explica los filtros no comparables en lugar de mostrar una pérdida de cero", () => {
    const fixture = productSalesReport(new URLSearchParams());
    const data = salesReportSchema.parse({
      ...fixture,
      profitability: {
        ...fixture.profitability,
        wasteAdjustment: {
          ...adjustment,
          status: "NOT_COMPARABLE",
          reason: "SALES_ONLY_FILTERS",
          lossCost: null,
          knownLossCost: null,
          unvaluedLineCount: null,
          profitAfterWaste: null,
        },
      },
    });
    const html = renderToStaticMarkup(
      <SalesProfitability data={data.profitability} currency="COP" />,
    );
    expect(html).toContain("no se puede atribuir");
    expect(html).not.toContain("Mermas y desperdicios al costo");
  });
  it("mantiene la compatibilidad con informes anteriores sin ajuste de mermas", () => {
    const fixture = productSalesReport(new URLSearchParams());
    expect(salesReportSchema.safeParse(fixture).success).toBe(true);
  });
  it("valida fechas del filtro y preserva null y unidades distintas en el informe", () => {
    expect(
      wasteInputSchema.safeParse({
        from: "2026-12-16",
        to: "2026-12-01",
        locationId: "",
        inventoryItemId: "",
        reasonCode: "",
      }).success,
    ).toBe(false);
    const fixture = productSalesReport(new URLSearchParams());
    const data = wasteReportSchema.parse({
      business: fixture.business,
      scope: fixture.scope,
      period: fixture.period,
      dateBasis: "WASTE_RECORDED_AT",
      costBasis: "RECORDED_INVENTORY_COST",
      filters:{inventoryItemId:null,reasonCode:null},
      summary: {
        movementCount: 2,
        lineCount: 2,
        unvaluedLineCount: 1,
        knownLossCost: "5000",
        lossCost: null,
      },
      byUnit: [
        { baseUnit: "UNIT", quantity: "5.000" },
        { baseUnit: "KILOGRAM", quantity: "0.250" },
      ],
      reasonOptions: [],
      byReason: [],
      byItem: [],
      history: {
        rows: [],
        pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
      },
    });
    expect(data.summary.lossCost).toBeNull();
    expect(data.byUnit).toHaveLength(2);
  });
});
