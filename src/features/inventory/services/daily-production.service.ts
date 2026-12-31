import { z } from "zod";
import { request, requestBlob, ApiError } from "../../../lib/http/client";
import type { AuthSession } from "../../auth/types/auth.types";
import { canAccessLocation, hasPermission } from "../../auth/utils/permissions";

const count = z.number().int().nonnegative();
const recordSchema = z.object({
  id: z.string(),
  productId: z.string(),
  productName: z.string(),
  locationId: z.string(),
  locationName: z.string(),
  date: z.string(),
  presentationName: z.string().nullable(),
  unitsPerPackage: count,
  quantity: count,
  units: count,
  openingQuantity: count.nullable(),
  openingUnits: count.nullable(),
  closingQuantity: count.nullable(),
  closingUnits: count.nullable(),
  notes: z.string(),
  version: count,
});
export type DailyRecord = z.infer<typeof recordSchema>;
const catalogSchema = z.object({
  locations: z.array(
    z.object({ id: z.string(), name: z.string(), code: z.string() }),
  ),
  products: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      sku: z.string().nullable(),
      categoryName: z.string().nullable(),
      presentations: z.array(
        z.object({ name: z.string(), unitsPerPackage: count }),
      ),
    }),
  ),
});
export type DailyCatalog = z.infer<typeof catalogSchema>;
const reportSchema = z.object({
  records: z.array(recordSchema),
  totals: z.object({
    recordCount: count,
    productCount: count,
    dayCount: count,
    units: count,
  }),
  byProduct: z.array(
    z.object({
      productId: z.string(),
      productName: z.string(),
      units: count,
      days: count,
    }),
  ),
  byPeriod: z.array(z.object({ period: z.string(), units: count })),
  page: count,
  pageSize: count,
});
const response = <T>(data: z.ZodType<T>) =>
  z.object({ status: z.literal("success"), data });
export interface DailyFilters {
  from: string;
  to: string;
  locationId: string;
  productId: string;
  groupBy: string;
  page: number;
}
export interface DailyLine {
  productId: string;
  version: number;
  presentationName: string | null;
  unitsPerPackage: string;
  quantity: string;
  openingQuantity: string | null;
  closingQuantity: string | null;
  notes: string;
}
export interface DailySave {
  idempotencyKey: string;
  date: string;
  locationId: string;
  lines: DailyLine[];
}
function guard(session: AuthSession, write = false, locationId?: string) {
  if (
    !hasPermission(
      session,
      write ? "production.quick.create" : "production.reports.read",
    ) ||
    (locationId && !canAccessLocation(session, locationId))
  )
    throw new ApiError(
      403,
      "FORBIDDEN",
      "No tienes permiso para consultar o registrar producción en esta ubicación.",
    );
}
function query(filters: DailyFilters) {
  const q = new URLSearchParams({
    from: filters.from,
    to: filters.to,
    groupBy: filters.groupBy,
    page: String(filters.page),
    pageSize: "20",
  });
  if (filters.locationId) q.set("locationId", filters.locationId);
  if (filters.productId) q.set("productId", filters.productId);
  return q.toString();
}
export async function loadDailyCatalog(
  session: AuthSession,
  signal: AbortSignal,
) {
  guard(session);
  return (
    await request("/daily-production/catalog", response(catalogSchema), {
      accessToken: session.accessToken,
      signal,
    })
  ).data;
}
export async function loadDailyReport(
  session: AuthSession,
  signal: AbortSignal,
  filters: DailyFilters,
) {
  guard(session, false, filters.locationId || undefined);
  return (
    await request(
      "/daily-production?" + query(filters),
      response(reportSchema),
      { accessToken: session.accessToken, signal, cache: "no-store" },
    )
  ).data;
}
export async function saveDailyRecords(
  session: AuthSession,
  input: DailySave,
  signal: AbortSignal,
) {
  guard(session, true, input.locationId);
  return (
    await request(
      "/daily-production",
      response(
        z.object({ records: z.array(recordSchema), replayed: z.boolean() }),
      ),
      { method: "POST", body: input, accessToken: session.accessToken, signal },
    )
  ).data;
}
export async function exportDailyProduction(
  session: AuthSession,
  filters: DailyFilters,
  signal: AbortSignal,
) {
  guard(session, false, filters.locationId || undefined);
  const result = await requestBlob(
    "/daily-production/export?" + query(filters),
    {
      accessToken: session.accessToken,
      signal,
      timeoutMs: 120000,
      cache: "no-store",
    },
  );
  const bytes = new Uint8Array(await result.blob.slice(0, 4).arrayBuffer());
  if (bytes[0] !== 80 || bytes[1] !== 75 || bytes[2] !== 3 || bytes[3] !== 4)
    throw new Error("El servidor no entregó un Excel válido.");
  return {
    blob: result.blob,
    fileName: `produccion-diaria-${filters.from}-${filters.to}.xlsx`,
  };
}
export function bogotaToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  return ["year", "month", "day"]
    .map((type) => parts.find((p) => p.type === type)!.value)
    .join("-");
}
export function dailyDateRange(preset: string, today = bogotaToday()) {
  const d = new Date(today + "T12:00:00Z");
  if (preset === "week")
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  if (preset === "month") d.setUTCDate(1);
  if (preset === "year") {
    d.setUTCMonth(0);
    d.setUTCDate(1);
  }
  return { from: d.toISOString().slice(0, 10), to: today };
}
