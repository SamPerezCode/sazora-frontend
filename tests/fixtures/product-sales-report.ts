import type { AuthSession } from "../../src/features/auth/types/auth.types";
import type { SalesReportResponse } from "../../src/features/reports/schemas/reports.schema";

export const reportSession = {
  accessToken: "report-personal-session",
  business: { id: "1" },
  membership: { id: "4" },
  user: { id: "7" },
  authorization: {
    roles: ["ADMIN"],
    permissions: ["sales.reports.read", "orders.read"],
    locationAccess: {
      hasGlobalAccess: true,
      defaultLocationId: "2",
      locations: [
        {
          id: "2",
          name: "Sede Centro",
          code: "CENTRO",
          locationType: "POINT_OF_SALE",
          isActive: true,
        },
      ],
    },
  },
} as AuthSession;

export const productTotals = {
  quantitySold: 5,
  quantityRefunded: 1,
  netQuantity: 4,
  orderCount: 2,
  averageTicket: "45.600000",
  salesTotal: "91.200000",
  discountTotal: "6.000000",
  taxTotal: "7.200000",
  netSalesBeforeRefunds: "84.000000",
  refundedNetAmount: "27.000000",
  refundedTotal: "29.400000",
  effectiveNetSales: "57.000000",
  effectiveTotal: "61.800000",
  costOfGoodsSold: null,
  grossProfit: null,
  grossMarginPercentage: null,
  unknownCostLineCount: 1,
};

export function productSalesReport(
  query = new URLSearchParams()
): SalesReportResponse {
  const categoryId = query.get("categoryId"),
    productId = query.get("productId");
  const empty = categoryId === "2" && productId === "12";
  const totals = empty
    ? {
        ...productTotals,
        quantitySold: 0,
        quantityRefunded: 0,
        netQuantity: 0,
        orderCount: 0,
        averageTicket: "0",
        salesTotal: "0",
        discountTotal: "0",
        taxTotal: "0",
        netSalesBeforeRefunds: "0",
        refundedNetAmount: "0",
        refundedTotal: "0",
        effectiveNetSales: "0",
        effectiveTotal: "0",
        costOfGoodsSold: "0",
        grossProfit: "0",
        grossMarginPercentage: null,
        unknownCostLineCount: 0,
      }
    : { ...productTotals };
  const pagination = (name: string, size: string) => ({
    page: Number(query.get(name) || 1),
    pageSize: Number(query.get(size) || 20),
    total: empty ? 0 : 41,
    totalPages: empty
      ? 0
      : Math.ceil(41 / Number(query.get(size) || 20)),
  });
  const rows = [
    {
      ...productTotals,
      productId: "11",
      productName: "Café histórico",
      categoryId: "2",
      categoryName: "Bebidas",
      quantitySold: 3,
      quantityRefunded: 1,
      netQuantity: 2,
      orderCount: 1,
      salesTotal: "60.000000",
      refundedTotal: "29.400000",
      effectiveTotal: "30.600000",
    },
    {
      ...productTotals,
      productId: "11",
      productName: "Café histórico",
      categoryId: "3",
      categoryName: "Panadería",
      quantitySold: 2,
      quantityRefunded: 0,
      netQuantity: 2,
      orderCount: 2,
      salesTotal: "31.200000",
      refundedTotal: "0.000000",
      effectiveTotal: "31.200000",
      costOfGoodsSold: "10.000000",
      grossProfit: "19.000000",
      grossMarginPercentage: "65.52",
      unknownCostLineCount: 0,
    },
  ].filter(
    (row) =>
      (!categoryId || row.categoryId === categoryId) &&
      (!productId || row.productId === productId)
  );
  return {
    generatedAt: "2026-12-13T22:00:00.000Z",
    business: {
      id: "1",
      name: "Negocio de prueba",
      currencyCode: "COP",
      timezone: "America/Bogota",
    },
    scope: query.get("locationId")
      ? {
          type: "LOCATION",
          location: {
            id: query.get("locationId")!,
            name: "Sede Centro",
            code: "CENTRO",
          },
        }
      : { type: "BUSINESS", location: null },
    period: {
      from: query.get("from") || "2026-12-01",
      to: query.get("to") || "2026-12-13",
      timezone: "America/Bogota",
    },
    summary: {
      salesTotal: totals.salesTotal,
      orderCount: totals.orderCount,
      unitsSold: totals.quantitySold,
      averageTicket: totals.averageTicket,
    },
    profitability: {
      dateBasis: "SOLD_AT",
      netSalesBeforeRefunds: totals.netSalesBeforeRefunds,
      refundedNetAmount: totals.refundedNetAmount,
      effectiveNetSales: totals.effectiveNetSales,
      costOfGoodsSold: totals.costOfGoodsSold,
      grossProfit: totals.grossProfit,
      grossMarginPercentage: totals.grossMarginPercentage,
      unknownCostLineCount: totals.unknownCostLineCount,
    },
    byServiceType: empty
      ? []
      : [
          {
            serviceType: "TABLE",
            salesTotal: totals.salesTotal,
            orderCount: 2,
            unitsSold: 5,
          },
        ],
    bySourceChannel: empty
      ? []
      : [
          {
            sourceChannel: "PUBLIC_MENU",
            salesTotal: totals.salesTotal,
            orderCount: 2,
            unitsSold: 5,
          },
        ],
    byLocation: empty
      ? []
      : [
          {
            locationId: "2",
            locationName: "Sede Centro",
            locationCode: "CENTRO",
            salesTotal: totals.salesTotal,
            orderCount: 2,
            unitsSold: 5,
            servedCustomers: 2,
            averageTicket: totals.averageTicket,
            salesPercentage: "100",
          },
        ],
    topProducts: empty
      ? []
      : [
          {
            productId: "11",
            productName: "Café histórico",
            quantitySold: 5,
            salesTotal: totals.salesTotal,
            orderCount: 2,
          },
        ],
    history: {
      sales: empty
        ? []
        : [
            {
              orderId: "1513",
              saleId: "20",
              soldAt: "2026-12-12T15:28:00.000Z",
              effectiveTotal: totals.effectiveTotal,
              locationId: "2",
              locationName: "Sede Centro",
              locationCode: "CENTRO",
              serviceType: "TABLE",
              restaurantTableId: "1",
              restaurantTableName: "Mesa 01",
              restaurantTableCode: "M-01",
              openedByMembershipId: "4",
              openedByName: "Responsable",
              customerCount: 2,
              itemCount: 2,
              unitsSold: 5,
              salesTotal: totals.salesTotal,
              createdAt: "2026-12-11T15:00:00.000Z",
              confirmedAt: null,
              deliveredAt: null,
              closedAt: "2026-12-13T15:28:00.000Z",
            },
          ],
      pagination: pagination("page", "pageSize"),
    },
    analysis: {
      dateBasis: "SOLD_AT",
      categoryBasis: "SALE_SNAPSHOT",
      refundBasis: "ALL_RECORDED_REFUNDS_OF_SELECTED_SALES",
      filters: {
        categoryId,
        productId,
        productSort:
          query.get("productSort") === "AMOUNT"
            ? "AMOUNT"
            : "QUANTITY",
      },
      summary: totals,
      products: {
        rows: empty ? [] : rows,
        pagination: pagination("productPage", "productPageSize"),
      },
      detail: {
        rows: empty
          ? []
          : rows.map((row, index) => ({
              ...row,
              saleId: "20",
              saleItemId: String(100 + index),
              orderId: "1513",
              soldAt: "2026-12-12T15:28:00.000Z",
              locationId: "2",
              locationName: "Sede Centro",
              serviceType: "TABLE",
              sourceChannel: "PUBLIC_MENU",
            })),
        pagination: pagination("detailPage", "detailPageSize"),
      },
      filterOptions: {
        categories: [
          { id: "2", name: "Bebidas" },
          { id: "3", name: "Panadería" },
        ],
        products: [
          { id: "11", name: "Café histórico", categoryId: "2" },
          { id: "11", name: "Café histórico", categoryId: "3" },
          {
            id: "12",
            name: "Pan histórico inactivo",
            categoryId: "3",
          },
        ].filter(
          (product) =>
            !categoryId || product.categoryId === categoryId
        ),
      },
    },
    financialSource: "SALES",
  };
}
