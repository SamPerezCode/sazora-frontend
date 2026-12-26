import { ApiError, requestBlob } from "../../../lib/http/client";
import type { AuthSession } from "../../auth/types/auth.types";
import { canAccessLocation, hasPermission } from "../../auth/utils/permissions";
export type StockExportMode = "all" | "filtered";
export interface StockExportFilters {
  locationId?: string;
  search?: string;
  type?: string;
  physical?: string;
  valuation?: string;
  activity?: string;
  attention?: boolean;
}
export async function downloadStockExcel(
  session: AuthSession,
  mode: StockExportMode,
  filters: StockExportFilters,
  signal: AbortSignal,
) {
  if (!hasPermission(session, "inventory.reports.read"))
    throw new ApiError(
      403,
      "FORBIDDEN",
      "No tienes permiso para descargar informes de inventario.",
    );
  if (
    mode === "filtered" &&
    filters.locationId &&
    !canAccessLocation(session, filters.locationId)
  )
    throw new ApiError(
      403,
      "LOCATION_ACCESS_DENIED",
      "Selecciona una ubicación autorizada.",
    );
  const query = new URLSearchParams({ mode });
  if (mode === "filtered") {
    for (const key of [
      "locationId",
      "search",
      "type",
      "physical",
      "valuation",
      "activity",
    ] as const) {
      const value = filters[key]?.trim();
      if (value) query.set(key, value);
    }
    if (filters.attention) query.set("attention", "true");
  }
  const result = await requestBlob(
    "/inventory-reports/stock/export?" + query.toString(),
    {
      accessToken: session.accessToken,
      signal,
      cache: "no-store",
      timeoutMs: 120000,
    },
  );
  const bytes = new Uint8Array(await result.blob.slice(0, 4).arrayBuffer());
  if (bytes[0] !== 80 || bytes[1] !== 75 || bytes[2] !== 3 || bytes[3] !== 4)
    throw new ApiError(
      502,
      "INVALID_RESPONSE",
      "El servidor no entregó un Excel válido.",
    );
  const fromHeader =
    result.contentDisposition?.match(/filename="([^"]+)"/)?.[1];
  const fileName =
    fromHeader &&
    /^existencias-(?:general|filtradas)-\d{4}-\d{2}-\d{2}\.xlsx$/.test(
      fromHeader,
    )
      ? fromHeader
      : `existencias-${mode === "all" ? "general" : "filtradas"}.xlsx`;
  return { blob: result.blob, fileName };
}
