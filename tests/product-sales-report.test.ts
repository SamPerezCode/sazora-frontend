import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  productSalesReport,
  reportSession,
} from "./fixtures/product-sales-report";
import { salesReportSchema } from "../src/features/reports/schemas/reports.schema";
import { initialFilters } from "../src/features/reports/utils/reports.format";
import {
  changeSalesFilter,
  productDetailFilters,
  productFilterOptions,
  salesAmount,
} from "../src/features/reports/utils/product-sales";
const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  requestBlob: vi.fn(),
}));
vi.mock("../src/lib/http/client", async (original) => ({
  ...(await original<object>()),
  request: mocks.request,
  requestBlob: mocks.requestBlob,
}));
import {
  downloadSalesReport,
  getSalesReport,
  getSalesReportFilterOptions,
  salesReportLocation,
} from "../src/features/reports/services/reports.service";
const filters = {
  ...initialFilters(),
  from: "2026-12-01",
  to: "2026-12-13",
};
beforeEach(() => {
  mocks.request.mockReset().mockImplementation(async (url, schema) =>
    schema.parse({
      status: "success",
      data: productSalesReport(
        new URL(url, "https://test.invalid").searchParams
      ),
    })
  );
});
describe("Contrato de ventas por producto", () => {
  it("conserva decimales, costos desconocidos y categorías históricas", () => {
    const data = salesReportSchema.parse(productSalesReport());
    expect(data.analysis.summary.costOfGoodsSold).toBeNull();
    expect(data.analysis.summary.effectiveTotal).toBe("61.800000");
    expect(
      data.analysis.products.rows.map((row) => [
        row.productId,
        row.categoryId,
      ])
    ).toEqual([
      ["11", "2"],
      ["11", "3"],
    ]);
    expect(data.history.sales[0].soldAt).not.toBe(
      data.history.sales[0].closedAt
    );
    expect(
      salesReportSchema.safeParse({ ...data, analysis: undefined })
        .success
    ).toBe(false);
  });
  it("envía filtros y tres paginaciones independientes con la sesión personal", async () => {
    await getSalesReport(
      reportSession,
      "2",
      {
        ...filters,
        categoryId: "2",
        productId: "11",
        productSort: "AMOUNT",
      },
      3,
      new AbortController().signal,
      50,
      {
        productPage: 2,
        productPageSize: 10,
        detailPage: 4,
        detailPageSize: 20,
      }
    );
    const [url, , options] = mocks.request.mock.calls[0];
    const query = new URL(url, "https://test.invalid").searchParams;
    expect(Object.fromEntries(query)).toMatchObject({
      categoryId: "2",
      productId: "11",
      productSort: "AMOUNT",
      page: "3",
      pageSize: "50",
      productPage: "2",
      productPageSize: "10",
      detailPage: "4",
      detailPageSize: "20",
    });
    expect(options.accessToken).toBe(reportSession.accessToken);
  });
  it("omite filtros vacíos y obtiene opciones históricas sin filtrar por producto", async () => {
    const options = await getSalesReportFilterOptions(
      reportSession,
      "",
      { ...filters, categoryId: "2", productId: "11" },
      new AbortController().signal
    );
    const query = new URL(
      mocks.request.mock.calls[0][0],
      "https://test.invalid"
    ).searchParams;
    expect(query.has("categoryId")).toBe(false);
    expect(query.has("productId")).toBe(false);
    expect(productFilterOptions(options, "")).toHaveLength(2);
    expect(productFilterOptions(options, "2")).toHaveLength(1);
  });
  it("limita ubicaciones y rechaza respuestas de otro filtro", async () => {
    const limited = {
      ...reportSession,
      authorization: {
        ...reportSession.authorization,
        locationAccess: {
          ...reportSession.authorization.locationAccess,
          hasGlobalAccess: false,
        },
      },
    };
    expect(salesReportLocation(limited, "")).toBe("2");
    expect(() => salesReportLocation(limited, "99")).toThrow();
    mocks.request.mockResolvedValue({ data: productSalesReport() });
    await expect(
      getSalesReport(
        reportSession,
        "",
        { ...filters, productId: "11" },
        1,
        new AbortController().signal
      )
    ).rejects.toMatchObject({ code: "SCOPE_MISMATCH" });
  });
  it("solo limpia productos incompatibles y explica el alcance sin categoría", () => {
    const report = productSalesReport();
    const options = report.analysis.filterOptions;
    expect(
      changeSalesFilter(
        { ...filters, productId: "11" },
        "categoryId",
        "3",
        options
      ).productId
    ).toBe("11");
    expect(
      changeSalesFilter(
        { ...filters, productId: "12" },
        "categoryId",
        "2",
        options
      ).productId
    ).toBe("");
    expect(
      productDetailFilters(
        { ...filters, categoryId: "2" },
        { ...report.analysis.products.rows[0], categoryId: null }
      ).categoryId
    ).toBe("");
  });
  it("formatea importes grandes y negativos sin perder precisión", () => {
    expect(salesAmount("9007199254740993.125", "COP")).toContain(
      "9.007.199.254.740.993,13"
    );
    expect(salesAmount("-0.015", "COP")).toMatch(/^-.*0,02$/);
  });
  it("exporta todos los resultados filtrados y rechaza JSON como archivo", async () => {
    mocks.requestBlob.mockResolvedValue({
      blob: new Blob([new Uint8Array([80, 75, 3, 4, 0])]),
      contentDisposition: 'attachment; filename="informe.xlsx"',
    });
    const file = await downloadSalesReport(
      reportSession,
      "2",
      {
        ...filters,
        categoryId: "2",
        productId: "11",
        productSort: "AMOUNT",
      },
      new AbortController().signal
    );
    expect(file.filename).toBe("informe.xlsx");
    const query = new URL(
      mocks.requestBlob.mock.calls[0][0],
      "https://test.invalid"
    ).searchParams;
    expect(Object.fromEntries(query)).toMatchObject({
      categoryId: "2",
      productId: "11",
      productSort: "AMOUNT",
    });
    expect(query.has("page")).toBe(false);
    expect(query.has("productPage")).toBe(false);
    mocks.requestBlob.mockResolvedValue({
      blob: new Blob(['{"status":"error"}']),
      contentDisposition: null,
    });
    await expect(
      downloadSalesReport(
        reportSession,
        "2",
        filters,
        new AbortController().signal
      )
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });
});
