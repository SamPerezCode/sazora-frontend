import { z } from "zod";

import {
  ApiError,
  request,
  requestBlob,
} from "../../../lib/http/client";

import { exportFilename } from "../utils/sales-export";
import type { AuthSession } from "../../auth/types/auth.types";
import { hasPermission } from "../../auth/utils/permissions";

import {
  publicMenuConversionSchema,
  filterSchema,
  overviewSchema,
  salesReportSchema,
  cancellationReportSchema,
  kitchenReportSchema,
} from "../schemas/reports.schema";

import type {
  ReportFilters,
  ReportScope,
  SalesFilters,
  CancellationFilters,
  KitchenFilters,
  SalesReportPages,
} from "../schemas/reports.schema";

type Params = Record<string, string | number | undefined>;

export function salesReportLocation(
  session: AuthSession,
  requested: string
): string {
  const access = session.authorization.locationAccess;
  if (access.hasGlobalAccess) return requested;
  const assigned = access.locations.filter(
    (location) =>
      location.isActive !== false &&
      location.locationType === "POINT_OF_SALE"
  );
  if (
    requested &&
    !assigned.some((location) => location.id === requested)
  )
    throw new ApiError(
      403,
      "LOCATION_ACCESS_DENIED",
      "No tienes acceso al informe de esta sede."
    );
  const id =
    requested ||
    assigned.find(
      (location) => location.id === access.defaultLocationId
    )?.id ||
    assigned[0]?.id;
  if (!id)
    throw new ApiError(
      403,
      "LOCATION_ACCESS_DENIED",
      "No tienes una sede habilitada para consultar el informe."
    );
  return id;
}

export function reportQuery(params: Params): string {
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      query.set(key, String(value));
    }
  }

  return query.size ? `?${query}` : "";
}

async function read<
  T extends {
    business: { id: string };
    scope: ReportScope;
  },
>(
  path: string,
  schema: z.ZodType<T>,
  session: AuthSession,
  locationId: string,
  params: Params,
  signal: AbortSignal,
  permission?: string
): Promise<T> {
  if (
    !session.accessToken ||
    (permission
      ? !hasPermission(session, permission)
      : !session.authorization.roles.includes("ADMIN"))
  ) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "No tienes permisos para consultar estos informes."
    );
  }

  const response = await request(
    path + reportQuery({ ...params, locationId }),
    z.object({
      status: z.literal("success"),
      data: schema,
    }),
    {
      accessToken: session.accessToken,
      signal,
      cache: "no-store",
    }
  );

  const data = response.data;

  if (
    data.business.id !== session.business.id ||
    (locationId
      ? data.scope.type !== "LOCATION" ||
        data.scope.location.id !== locationId
      : data.scope.type !== "BUSINESS")
  ) {
    throw new ApiError(
      502,
      "SCOPE_MISMATCH",
      "La respuesta no corresponde al alcance seleccionado."
    );
  }

  return data;
}

export const getOverview = (
  session: AuthSession,
  locationId: string,
  signal: AbortSignal
) =>
  read("/dashboard", overviewSchema, session, locationId, {}, signal);

export const getSalesReport = (
  session: AuthSession,
  locationId: string,
  filters: SalesFilters,
  page: number,
  signal: AbortSignal,
  pageSize = 20,
  pages: SalesReportPages = {}
) => {
  const params = salesReportParams(filters);
  const authorizedLocation = salesReportLocation(session, locationId);
  return read(
    "/sales-reports/history",
    salesReportSchema,
    session,
    authorizedLocation,
    {
      ...params,
      page,
      pageSize,
      productPage: pages.productPage ?? 1,
      productPageSize: pages.productPageSize ?? 20,
      detailPage: pages.detailPage ?? 1,
      detailPageSize: pages.detailPageSize ?? 20,
      topLimit: pages.topLimit ?? 10,
    },
    signal,
    "sales.reports.read"
  ).then((data) => {
    if (
      data.period.from !== params.from ||
      data.period.to !== params.to ||
      data.analysis.filters.categoryId !==
        (params.categoryId || null) ||
      data.analysis.filters.productId !==
        (params.productId || null) ||
      data.analysis.filters.productSort !== params.productSort
    ) {
      throw new ApiError(
        502,
        "SCOPE_MISMATCH",
        "El informe no corresponde a los filtros aplicados."
      );
    }
    return data;
  });
};

export async function getSalesReportFilterOptions(
  session: AuthSession,
  locationId: string,
  filters: SalesFilters,
  signal: AbortSignal
) {
  // Solo metadatos históricos del periodo/alcance. No consulta el catálogo actual.
  const report = await getSalesReport(
    session,
    locationId,
    { ...filters, categoryId: "", productId: "" },
    1,
    signal,
    1,
    { productPageSize: 1, detailPageSize: 1, topLimit: 1 }
  );
  return report.analysis.filterOptions;
}

export const getCancellationReport = (
  session: AuthSession,
  locationId: string,
  filters: CancellationFilters,
  page: number,
  signal: AbortSignal,
  pageSize = 20
) =>
  read(
    "/sales-reports/cancellations",
    cancellationReportSchema,
    session,
    locationId,
    {
      from: filters.from,
      to: filters.to,
      serviceType: filters.serviceType,
      cancelledByMembershipId: filters.cancelledByMembershipId,
      eventType: filters.eventType,
      page,
      pageSize,
    },
    signal
  );

export const getKitchenReport = (
  session: AuthSession,
  locationId: string,
  filters: KitchenFilters,
  signal: AbortSignal
) =>
  read(
    "/sales-reports/kitchen-operations",
    kitchenReportSchema,
    session,
    locationId,
    {
      from: filters.from,
      to: filters.to,
      serviceType: filters.serviceType,
      preparationAreaId: filters.preparationAreaId,
      workflowMode: filters.workflowMode,
    },
    signal
  );

export function reportError(error: ApiError): string {
  if (error.status === 403) {
    return "No tienes permisos para consultar estos informes.";
  }

  switch (error.code) {
    case "LOCATION_NOT_FOUND":
      return "La ubicación seleccionada ya no está disponible.";

    case "LOCATION_INACTIVE":
      return "La ubicación seleccionada está inactiva.";

    case "LOCATION_NOT_POINT_OF_SALE":
      return "Los informes operativos solo aplican a puntos de venta.";

    case "PREPARATION_AREA_NOT_FOUND":
      return "El área ya no pertenece a la ubicación seleccionada.";

    default:
      return error.message;
  }
}

export async function getPublicMenuConversion(
  session: AuthSession,
  locationId: string,
  filters: ReportFilters,
  signal: AbortSignal
) {
  if (!hasPermission(session, "sales.reports.read")) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "No tienes permiso para consultar la conversión."
    );
  }

  const valid = filterSchema.parse(filters);

  if (
    valid.serviceType &&
    valid.serviceType !== "TAKEAWAY" &&
    valid.serviceType !== "DELIVERY"
  ) {
    throw new Error("Selecciona para recoger, domicilio o todos.");
  }

  const response = await request(
    "/sales-reports/public-menu-conversion" +
      reportQuery({
        from: valid.from,
        to: valid.to,
        locationId,
        serviceType: valid.serviceType,
      }),
    z.object({
      status: z.literal("success"),
      data: publicMenuConversionSchema,
    }),
    {
      accessToken: session.accessToken,
      signal,
      cache: "no-store",
    }
  );

  const data = response.data;

  if (
    data.business.id !== session.business.id ||
    (locationId
      ? data.scope.type !== "LOCATION" ||
        data.scope.location.id !== locationId
      : data.scope.type !== "BUSINESS") ||
    data.period.from !== valid.from ||
    data.period.to !== valid.to ||
    data.serviceType !== (valid.serviceType || null)
  ) {
    throw new ApiError(
      502,
      "SCOPE_MISMATCH",
      "El informe no corresponde a los filtros seleccionados."
    );
  }

  return data;
}

function salesReportParams(filters: SalesFilters) {
  const valid = filterSchema.parse({
    ...filters,
    cancelledByMembershipId: "",
    eventType: "",
    preparationAreaId: "",
    workflowMode: "",
  });

  return {
    from: valid.from,
    to: valid.to,
    serviceType: valid.serviceType,
    sourceChannel: valid.sourceChannel,
    openedByMembershipId: valid.openedByMembershipId,
    categoryId: valid.categoryId,
    productId: valid.productId,
    productSort: valid.productSort,
  };
}

export async function downloadSalesReport(
  session: AuthSession,
  locationId: string,
  filters: SalesFilters,
  signal: AbortSignal
) {
  if (!hasPermission(session, "sales.reports.read")) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "No tienes permiso para descargar este informe."
    );
  }

  const params = salesReportParams(filters);
  const authorizedLocation = salesReportLocation(session, locationId);

  const file = await requestBlob(
    "/sales-reports/history/export" +
      reportQuery({
        ...params,
        locationId: authorizedLocation,
      }),
    {
      accessToken: session.accessToken,
      signal,
      cache: "no-store",
      timeoutMs: 120_000,
    }
  );

  if (!file.blob.size) {
    throw new ApiError(
      502,
      "INVALID_RESPONSE",
      "El servidor devolvió un archivo vacío."
    );
  }

  const signature = new Uint8Array(
    await file.blob.slice(0, 4).arrayBuffer()
  );
  if (
    signature[0] !== 0x50 ||
    signature[1] !== 0x4b ||
    signature[2] !== 0x03 ||
    signature[3] !== 0x04
  ) {
    throw new ApiError(
      502,
      "INVALID_RESPONSE",
      "El servidor no devolvió un archivo Excel válido. Intenta nuevamente."
    );
  }

  return {
    blob: file.blob,
    filename: exportFilename(
      file.contentDisposition,
      `ventas-${params.from}-a-${params.to}.xlsx`
    ),
  };
}
