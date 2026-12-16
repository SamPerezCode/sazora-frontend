import { z } from "zod";

import { dashboardSchema } from "../../dashboard/schemas/dashboard.schema";

import {
  serviceTypeSchema,
  sourceChannelSchema,
  orderStatusSchema,
} from "../../sales/schemas/sales.schema";

import { kitchenWorkflowModeSchema } from "../../kitchen-flow/kitchen-flow.schema";

const id = z.string().regex(/^[1-9]\d*$/);
const count = z.number().int().nonnegative();
const decimal = z.string().regex(/^-?\d+(?:\.\d+)?$/);
const timestamp = z.iso.datetime({ offset: true });

const location = z.object({
  id,
  name: z.string(),
  code: z.string(),
});

const locationFields = {
  locationId: id,
  locationName: z.string(),
  locationCode: z.string(),
};

export const scopeSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("BUSINESS"),
    location: z.null(),
  }),
  z.object({
    type: z.literal("LOCATION"),
    location,
  }),
]);

export const paginationSchema = z.object({
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  total: count,
  totalPages: count,
});

const base = {
  generatedAt: timestamp,
  business: dashboardSchema.shape.business,
  scope: scopeSchema,
};

const period = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
  timezone: z.string(),
});

const tableFields = {
  serviceType: serviceTypeSchema,
  restaurantTableId: id.nullable(),
  restaurantTableName: z.string().nullable(),
  restaurantTableCode: z.string().nullable(),
};

const salesMetrics = {
  salesTotal: decimal,
  orderCount: count,
  unitsSold: count,
};

export const overviewSchema = dashboardSchema.extend({
  scope: scopeSchema,

  dataScopes: z.object({
    orders: z.enum(["BUSINESS", "LOCATION"]),
    deliveries: z.enum(["BUSINESS", "LOCATION"]),
    criticalInventory: z.literal("BUSINESS"),
  }),

  ordersInProgress: z.array(
    dashboardSchema.shape.ordersInProgress.element.extend(locationFields),
  ),
});

export const salesProfitabilitySchema = z.object({
  wasteAdjustment: z
    .object({
      status: z.enum(["AVAILABLE", "INCOMPLETE_COSTS", "NOT_COMPARABLE"]),
      reason: z
        .enum(["SALES_ONLY_FILTERS", "PRODUCT_ATTRIBUTION_UNAVAILABLE"])
        .nullable(),
      dateBasis: z.literal("WASTE_RECORDED_AT"),
      lossCost: decimal.nullable(),
      knownLossCost: decimal.nullable(),
      unvaluedLineCount: count.nullable(),
      profitAfterWaste: decimal.nullable(),
    })
    .optional(),
  dateBasis: z.literal("SOLD_AT"),
  netSalesBeforeRefunds: decimal,
  refundedNetAmount: decimal,
  effectiveNetSales: decimal,
  costOfGoodsSold: decimal.nullable(),
  grossProfit: decimal.nullable(),
  grossMarginPercentage: decimal.nullable(),
  unknownCostLineCount: count,
});

export const productSortSchema = z.enum(["QUANTITY", "AMOUNT"]);
export const productSalesTotalsSchema = z.object({
  quantitySold: count,
  quantityRefunded: count,
  netQuantity: z.number().int(),
  orderCount: count,
  averageTicket: decimal,
  salesTotal: decimal,
  discountTotal: decimal,
  taxTotal: decimal,
  netSalesBeforeRefunds: decimal,
  refundedNetAmount: decimal,
  refundedTotal: decimal,
  effectiveNetSales: decimal,
  effectiveTotal: decimal,
  costOfGoodsSold: decimal.nullable(),
  grossProfit: decimal.nullable(),
  grossMarginPercentage: decimal.nullable(),
  unknownCostLineCount: count,
});
export const productSalesRowSchema = productSalesTotalsSchema.extend({
  productId: id,
  productName: z.string(),
  categoryId: id.nullable(),
  categoryName: z.string().nullable(),
});
export const productSalesDetailSchema = productSalesRowSchema.extend({
  saleId: id,
  saleItemId: id,
  orderId: id,
  soldAt: timestamp,
  locationId: id,
  locationName: z.string(),
  serviceType: serviceTypeSchema,
  sourceChannel: sourceChannelSchema,
});
export const salesAnalysisSchema = z.object({
  dateBasis: z.literal("SOLD_AT"),
  categoryBasis: z.literal("SALE_SNAPSHOT"),
  refundBasis: z.literal("ALL_RECORDED_REFUNDS_OF_SELECTED_SALES"),
  filters: z.object({
    categoryId: id.nullable(),
    productId: id.nullable(),
    productSort: productSortSchema,
  }),
  summary: productSalesTotalsSchema,
  products: z.object({
    rows: z.array(productSalesRowSchema),
    pagination: paginationSchema,
  }),
  detail: z.object({
    rows: z.array(productSalesDetailSchema),
    pagination: paginationSchema,
  }),
  filterOptions: z.object({
    categories: z.array(z.object({ id, name: z.string() })),
    products: z.array(
      z.object({ id, name: z.string(), categoryId: id.nullable() }),
    ),
  }),
});

export const salesReportSchema = z.object({
  ...base,
  period,
  profitability: salesProfitabilitySchema,
  analysis: salesAnalysisSchema,

  summary: z.object({
    ...salesMetrics,
    averageTicket: decimal,
  }),

  byServiceType: z.array(
    z.object({
      serviceType: serviceTypeSchema,
      ...salesMetrics,
    }),
  ),
  bySourceChannel: z.array(
    z.object({ sourceChannel: sourceChannelSchema, ...salesMetrics }),
  ),

  byLocation: z.array(
    z.object({
      ...locationFields,
      ...salesMetrics,
      servedCustomers: count,
      averageTicket: decimal,
      salesPercentage: decimal,
    }),
  ),

  topProducts: z.array(
    dashboardSchema.shape.topProducts.element.extend({
      orderCount: count,
    }),
  ),

  history: z.object({
    sales: z.array(
      z.object({
        orderId: id,
        saleId: id,
        soldAt: timestamp,
        effectiveTotal: decimal,
        ...locationFields,
        ...tableFields,

        openedByMembershipId: id,
        openedByName: z.string(),

        customerCount: count.nullable(),
        itemCount: count,
        unitsSold: count,
        salesTotal: decimal,

        createdAt: timestamp,
        confirmedAt: timestamp.nullable(),
        deliveredAt: timestamp.nullable(),
        closedAt: timestamp.nullable(),
      }),
    ),

    pagination: paginationSchema,
  }),

  financialSource: z.literal("SALES"),
});

export const eventTypeSchema = z.enum(["FULL_ITEM", "PARTIAL_QUANTITY"]);

const cancellationMetrics = {
  cancelledOrderCount: count,
  affectedOrderCount: count,
  cancellationEventCount: count,
  cancelledUnitCount: count,
  affectedAmount: decimal,
};

export const cancellationEventSchema = z.object({
  eventId: z.string().min(1),
  eventType: eventTypeSchema,

  orderId: id,
  orderItemId: id,
  orderStatus: orderStatusSchema,
  orderIsCancelled: z.boolean(),

  ...locationFields,
  ...tableFields,

  productId: id,
  productName: z.string(),

  previousQuantity: count,
  remainingQuantity: count.nullable(),
  cancelledQuantity: count,

  unitPrice: decimal,
  affectedAmount: decimal,
  reason: z.string(),

  cancelledByMembershipId: id,
  cancelledByName: z.string(),
  cancelledAt: timestamp,
});

export const cancellationReportSchema = z.object({
  ...base,
  period,

  summary: z.object({
    ...cancellationMetrics,
    fullyCancelledProductCount: count,
    partialCancellationCount: count,
  }),

  byLocation: z.array(
    z.object({
      ...locationFields,
      ...cancellationMetrics,
    }),
  ),

  history: z.object({
    cancellations: z.array(cancellationEventSchema),
    pagination: paginationSchema,
  }),

  financialMeaning: z.literal("POTENTIAL_GROSS_AMOUNT_NOT_REFUND"),
  dataSource: z.literal("ORDER_ITEM_CHANGE_LEDGER"),
});

export const timingSchema = z.object({
  sampleSize: count,
  averageMinutes: z.number().nonnegative().nullable(),
});

const kitchenMetrics = z.object({
  orderCount: count,
  ticketCount: count,
  itemCount: count,

  pendingItemCount: count,
  inPreparationItemCount: count,
  readyItemCount: count,
  deliveredItemCount: count,
  cancelledItemCount: count,

  prepareToOrderItemCount: count,
  readyToServeItemCount: count,

  screenTracking: z.object({
    itemCount: count,
    queueTime: timingSchema,
    preparationTime: timingSchema,
    handoffTime: timingSchema,
    totalCycleTime: timingSchema,
  }),

  printOnlyTracking: z.object({
    itemCount: count,
    confirmationToDeliveryTime: timingSchema,
  }),
});

const modeMetrics = z.object({
  workflowMode: kitchenWorkflowModeSchema,
  metrics: kitchenMetrics,
});

export const kitchenReportSchema = z.object({
  ...base,
  period,

  summary: z.object({
    overall: kitchenMetrics,
    byWorkflowMode: z.array(modeMetrics),
  }),

  byLocation: z.array(
    z.object({
      ...locationFields,
      modes: z.array(modeMetrics),
    }),
  ),

  byPreparationArea: z.array(
    z.object({
      preparationAreaId: id,
      preparationAreaName: z.string(),
      modes: z.array(modeMetrics),
    }),
  ),

  periodBasis: z.literal("KITCHEN_ITEM_CREATED_AT"),

  dataLimitations: z.array(
    z.enum([
      "PRINT_ONLY_NO_PREPARATION_TIMESTAMPS",
      "READY_TO_SERVE_NO_PREPARATION_DURATION",
    ]),
  ),
});

const range = z.object({
  from: z.iso.date("Selecciona una fecha válida."),
  to: z.iso.date("Selecciona una fecha válida."),
});

export const filterSchema = range
  .extend({
    serviceType: z.union([serviceTypeSchema, z.literal("")]),
    sourceChannel: z.union([sourceChannelSchema, z.literal("")]).default(""),
    openedByMembershipId: z.union([id, z.literal("")]),
    categoryId: z.union([id, z.literal("")]).default(""),
    productId: z.union([id, z.literal("")]).default(""),
    productSort: productSortSchema.default("QUANTITY"),
    cancelledByMembershipId: z.union([id, z.literal("")]),
    eventType: z.union([eventTypeSchema, z.literal("")]),
    preparationAreaId: z.union([id, z.literal("")]),
    workflowMode: z.union([kitchenWorkflowModeSchema, z.literal("")]),
  })
  .superRefine((value, context) => {
    if (value.from > value.to) {
      context.addIssue({
        code: "custom",
        path: ["to"],
        message: "Hasta debe ser igual o posterior a Desde.",
      });
    } else if (
      (Date.parse(value.to) - Date.parse(value.from)) / 86400000 >
      366
    ) {
      context.addIssue({
        code: "custom",
        path: ["to"],
        message: "El rango no puede superar 366 días.",
      });
    }
  });

export type ReportScope = z.infer<typeof scopeSchema>;
export type Pagination = z.infer<typeof paginationSchema>;
export type KitchenTimingMetric = z.infer<typeof timingSchema>;

export type DashboardResponse = z.infer<typeof overviewSchema>;
export type SalesReportResponse = z.infer<typeof salesReportSchema>;
export type CancellationReportResponse = z.infer<
  typeof cancellationReportSchema
>;
export type KitchenOperationReportResponse = z.infer<
  typeof kitchenReportSchema
>;

export type CancellationEvent = z.infer<typeof cancellationEventSchema>;
export type ReportFilters = z.infer<typeof filterSchema>;

export type SalesFilters = Pick<
  ReportFilters,
  | "from"
  | "to"
  | "serviceType"
  | "sourceChannel"
  | "openedByMembershipId"
  | "categoryId"
  | "productId"
  | "productSort"
>;

export type ProductSalesRow = z.infer<typeof productSalesRowSchema>;
export type ProductSalesDetailRow = z.infer<typeof productSalesDetailSchema>;
export type SalesReportOptions = z.infer<
  typeof salesAnalysisSchema
>["filterOptions"];
export type SalesReportPages = {
  productPage?: number;
  productPageSize?: number;
  detailPage?: number;
  detailPageSize?: number;
  topLimit?: number;
};

export type CancellationFilters = Pick<
  ReportFilters,
  "from" | "to" | "serviceType" | "cancelledByMembershipId" | "eventType"
>;

export type KitchenFilters = Pick<
  ReportFilters,
  "from" | "to" | "serviceType" | "preparationAreaId" | "workflowMode"
>;

export type ReportTab =
  "summary" | "sales" | "cancellations" | "kitchen" | "conversion" | "waste";

const rate = z
  .string()
  .regex(/^\d+(?:\.\d+)?$/)
  .refine((value) => Number(value) <= 100, "Porcentaje fuera de rango.");

export const publicMenuConversionSchema = z.object({
  ...base,
  period,

  serviceType: z.enum(["TAKEAWAY", "DELIVERY"]).nullable(),

  counts: z.object({
    receivedRequests: count,
    contactedRequests: count,
    rejectedRequests: count,
    acceptedRequests: count,
    paidOrders: count,
    confirmedOrders: count,
    deliveredOrders: count,
    createdSales: count,
    completedSales: count,
    voidedSales: count,
    identifiedCustomers: count,
  }),

  rates: z.object({
    contactRate: rate,
    acceptanceRate: rate,
    paymentRate: rate,
    confirmationRate: rate,
    deliveryRate: rate,
    saleRate: rate,
  }),

  amounts: z.object({
    grossSalesTotal: decimal,
    refundedTotal: decimal,
    effectiveSalesTotal: decimal,
  }),

  cohortSource: z.literal("PUBLIC_ORDER_REQUEST_CREATED_AT"),
});

export type PublicMenuConversionReport = z.infer<
  typeof publicMenuConversionSchema
>;
