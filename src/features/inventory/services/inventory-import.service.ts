import { z } from "zod";
import { ApiError, request, requestBlob } from "../../../lib/http/client";
import type { AuthSession } from "../../auth/types/auth.types";
import {
  canAccessLocation,
  hasEveryPermission,
  hasPermission,
} from "../../auth/utils/permissions";

const rowSchema = z.object({
  rowNumber: z.number().int(),
  sku: z.string(),
  name: z.string(),
  itemType: z.string(),
  baseUnit: z.enum([
    "GRAM",
    "KILOGRAM",
    "MILLILITER",
    "LITER",
    "UNIT",
    "PORTION",
    "PACKAGE",
  ]),
  presentationName: z.string(),
  conversionFactor: z.string(),
  presentationQuantity: z.string(),
  openingQuantity: z.string(),
  totalCost: z.string(),
  unitCost: z.string().nullable(),
  minimumStock: z.string(),
  reference: z.string(),
});
const previewSchema = z.object({
  fileHash: z.string(),
  locationId: z.string(),
  valid: z.boolean(),
  rows: z.array(rowSchema),
  errors: z.array(
    z.object({ row: z.number().int(), field: z.string(), message: z.string() }),
  ),
});
export type InventoryImportPreview = z.infer<typeof previewSchema>;
function authorize(session: AuthSession, locationId: string) {
  if (
    !hasEveryPermission(session, [
      "inventory.items.manage",
      "inventory.purchases.create",
    ])
  )
    throw new ApiError(
      403,
      "FORBIDDEN",
      "No tienes permiso para importar artículos y presentaciones.",
    );
  if (!canAccessLocation(session, locationId))
    throw new ApiError(
      403,
      "LOCATION_ACCESS_DENIED",
      "Selecciona una ubicación autorizada.",
    );
}
function form(file: File, locationId: string) {
  if (!file.name.toLowerCase().endsWith(".xlsx") || file.size > 2 * 1024 * 1024)
    throw new ApiError(
      400,
      "INVALID_IMPORT_FILE",
      "Selecciona un Excel .xlsx de máximo 2 MB.",
    );
  const data = new FormData();
  data.set("file", file);
  data.set("locationId", locationId);
  return data;
}
export async function previewInventoryImport(
  session: AuthSession,
  file: File,
  locationId: string,
  signal: AbortSignal,
) {
  authorize(session, locationId);
  const response = await request(
    "/inventory-items/import/preview",
    z.object({ status: z.literal("success"), data: previewSchema }),
    {
      method: "POST",
      body: form(file, locationId),
      accessToken: session.accessToken,
      signal,
      timeoutMs: 120000,
    },
  );
  if (response.data.locationId !== locationId)
    throw new ApiError(
      502,
      "INVALID_RESPONSE",
      "La revisión no corresponde a la ubicación seleccionada.",
    );
  return response.data;
}
export async function saveInventoryImport(
  session: AuthSession,
  file: File,
  preview: InventoryImportPreview,
  key: string,
  signal: AbortSignal,
) {
  authorize(session, preview.locationId);
  if (!preview.valid || preview.errors.length || !preview.rows.length)
    throw new ApiError(
      400,
      "INVALID_IMPORT_ROWS",
      "Corrige los errores antes de importar.",
    );
  const data = form(file, preview.locationId);
  data.set("idempotencyKey", key);
  data.set("expectedHash", preview.fileHash);
  return request(
    "/inventory-items/import",
    z.object({
      status: z.literal("success"),
      data: z.object({
        importId: z.string(),
        created: z.boolean(),
        count: z.number().int(),
        itemIds: z.array(z.string()),
      }),
    }),
    {
      method: "POST",
      body: data,
      accessToken: session.accessToken,
      signal,
      timeoutMs: 120000,
    },
  );
}
export async function downloadInventoryImportTemplate(
  session: AuthSession,
  signal: AbortSignal,
) {
  if (!hasPermission(session, "inventory.items.manage"))
    throw new ApiError(
      403,
      "FORBIDDEN",
      "No tienes permiso para descargar la plantilla.",
    );
  const result = await requestBlob("/inventory-items/import/template", {
    accessToken: session.accessToken,
    signal,
    cache: "no-store",
  });
  if (!result.blob.size)
    throw new ApiError(502, "INVALID_RESPONSE", "La plantilla está vacía.");
  const signature = new Uint8Array(await result.blob.slice(0, 4).arrayBuffer());
  if (
    signature[0] !== 80 ||
    signature[1] !== 75 ||
    signature[2] !== 3 ||
    signature[3] !== 4
  )
    throw new ApiError(
      502,
      "INVALID_RESPONSE",
      "El servidor no entregó una plantilla Excel válida.",
    );
  return result.blob;
}
