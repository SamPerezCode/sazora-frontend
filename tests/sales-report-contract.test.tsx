import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { salesReportSchema } from "../src/features/reports/schemas/reports.schema";
import { SalesView } from "../src/features/reports/components/ReportViews";
import {
  dateTime,
  initialFilters,
} from "../src/features/reports/utils/reports.format";
import {
  productSalesReport,
  reportSession,
} from "./fixtures/product-sales-report";

describe("contrato ampliado del informe de ventas", () => {
  it("acepta SALES con el análisis histórico completo", () => {
    const report = salesReportSchema.parse(productSalesReport());
    expect(report.financialSource).toBe("SALES");
    expect(report.history.sales[0].saleId).toBe("20");
    expect(report.analysis.categoryBasis).toBe("SALE_SNAPSHOT");
  });
  it("rechaza el contrato anterior de órdenes cerradas y fechas de venta ausentes", () => {
    const report = productSalesReport();
    expect(
      salesReportSchema.safeParse({
        ...report,
        financialSource: "CLOSED_ORDERS",
      }).success
    ).toBe(false);
    expect(
      salesReportSchema.safeParse({
        ...report,
        history: {
          ...report.history,
          sales: [{ ...report.history.sales[0], soldAt: undefined }],
        },
      }).success
    ).toBe(false);
  });
  it("muestra fecha de venta, devoluciones y costos desconocidos", () => {
    const data = salesReportSchema.parse(productSalesReport());
    const noop = () => {};
    const markup = renderToStaticMarkup(
      <SalesView
        data={data}
        session={reportSession}
        filters={initialFilters()}
        onPage={noop}
        onPageSizeChange={noop}
        onProductPage={noop}
        onProductPageSize={noop}
        onProductSort={noop}
        onOrder={noop}
      />
    );
    expect(markup).toContain(
      dateTime(data.history.sales[0].soldAt, data.business.timezone)
    );
    expect(markup).not.toContain(
      dateTime(
        data.history.sales[0].closedAt!,
        data.business.timezone
      )
    );
    expect(markup).toContain("Historial de ventas");
    expect(markup).toContain("Devoluciones y venta efectiva");
    expect(markup).toContain("Sin datos de costo");
    expect(markup).not.toContain("Historial de órdenes cerradas");
  });
});
