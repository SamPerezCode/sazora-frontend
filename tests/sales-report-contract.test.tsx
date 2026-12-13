import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { salesReportSchema } from "../src/features/reports/schemas/reports.schema";
import { SalesView } from "../src/features/reports/components/ReportViews";
import { dateTime } from "../src/features/reports/utils/reports.format";

const fixture = (financialSource: "SALES" | "CLOSED_ORDERS") => ({
  generatedAt: "2026-12-13T20:00:00.000Z",
  business: { id: "1", name: "Prueba", timezone: "America/Bogota", currencyCode: "COP" },
  scope: { type: "BUSINESS", location: null },
  period: { from: "2026-12-01", to: "2026-12-13", timezone: "America/Bogota" },
  summary: { salesTotal: "108.000000", orderCount: 1, unitsSold: 1, averageTicket: "108.000000" },
  profitability: { dateBasis: "SOLD_AT", netSalesBeforeRefunds: "100.000000", refundedNetAmount: "0.000000", effectiveNetSales: "100.000000", costOfGoodsSold: "50.000000", grossProfit: "50.000000", grossMarginPercentage: "50.00", unknownCostLineCount: 0 },
  byServiceType: [], byLocation: [], topProducts: [],
  history: { sales: [{ orderId: "26", locationId: "1", locationName: "Sede", locationCode: "S1", serviceType: "TABLE", restaurantTableId: null, restaurantTableName: null, restaurantTableCode: null, openedByMembershipId: "1", openedByName: "Persona", customerCount: null, itemCount: 1, unitsSold: 1, salesTotal: "108.000000", createdAt: "2026-12-01T12:00:00.000Z", confirmedAt: null, deliveredAt: null, closedAt: "2027-01-01T18:00:00.000Z", ...(financialSource === "SALES" ? { saleId: "17", soldAt: "2026-12-13T17:00:00.000000Z", effectiveTotal: "108.000000" } : {}) }], pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 } },
  financialSource,
});
describe("compatibilidad del contrato de ventas", () => {
  it("acepta SALES sin rechazar la respuesta ampliada del backend", () => {
    const report = salesReportSchema.parse({ ...fixture("SALES"), analysis: { dateBasis: "SOLD_AT" } });
    expect(report.financialSource).toBe("SALES");
    expect(report.history.sales[0].saleId).toBe("17");
    expect(report.history.sales[0].soldAt).toBe("2026-12-13T17:00:00.000000Z");
  });
  it("conserva la compatibilidad con CLOSED_ORDERS sin soldAt", () => {
    expect(salesReportSchema.parse(fixture("CLOSED_ORDERS")).financialSource).toBe("CLOSED_ORDERS");
  });
  it("rechaza fuentes desconocidas y SALES sin fecha de venta", () => {
    expect(salesReportSchema.safeParse({ ...fixture("SALES"), financialSource: "OTHER" }).success).toBe(false);
    expect(salesReportSchema.safeParse({ ...fixture("CLOSED_ORDERS"), financialSource: "SALES" }).success).toBe(false);
  });
  it.each(["SALES", "CLOSED_ORDERS"] as const)("muestra títulos y fecha correspondientes a %s", source => {
    const data = salesReportSchema.parse(fixture(source));
    const markup = renderToStaticMarkup(<SalesView data={data} onPage={() => {}} onPageSizeChange={() => {}} onOrder={() => {}} />);
    const sale = data.history.sales[0];
    const expectedDate = dateTime(source === "SALES" ? sale.soldAt! : sale.closedAt, data.business.timezone);
    const wrongDate = dateTime(source === "SALES" ? sale.closedAt : "2026-12-13T17:00:00.000Z", data.business.timezone);
    expect(markup).toContain(expectedDate);
    expect(markup).not.toContain(wrongDate);
    expect(markup).toContain(source === "SALES" ? "Historial de ventas" : "Historial de órdenes cerradas");
    if(source === "SALES") expect(markup).not.toContain("fecha de cierre de la orden");
  });
});
