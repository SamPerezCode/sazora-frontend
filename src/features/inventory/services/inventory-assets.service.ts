import { z } from "zod";
import type { AuthSession } from "../../auth/types/auth.types";
import {
  canAccessLocation,
  hasPermission,
} from "../../auth/utils/permissions";
import { ApiError, request } from "../../../lib/http/client";
import { invalidateInventory } from "../../../lib/inventory-invalidation";
import {
  assetSchema,
  assetFieldsSchema,
  assetEventSchema,
  createAssetSchema,
  updateAssetSchema,
} from "../schemas/inventory-asset.schema";

const response = <T>(schema: z.ZodType<T>) =>
  z.object({ status: z.literal("success"), data: schema });
function guard(
  session: AuthSession,
  write = false,
  locationId?: string
) {
  if (
    !hasPermission(
      session,
      write ? "inventory.assets.manage" : "inventory.assets.read"
    ) ||
    (locationId && !canAccessLocation(session, locationId))
  )
    throw new ApiError(
      403,
      "FORBIDDEN",
      "No tienes permiso para consultar o modificar este equipo."
    );
}
function checked(
  session: AuthSession,
  asset: z.infer<typeof assetSchema>
) {
  if (
    asset.businessId !== session.business.id ||
    !canAccessLocation(session, asset.locationId)
  )
    throw new ApiError(
      502,
      "INVALID_RESPONSE",
      "El equipo no corresponde a una ubicación autorizada del negocio."
    );
  return asset;
}
export async function listAssets(
  session: AuthSession,
  signal: AbortSignal,
  filters: Record<string, string>
) {
  guard(session, false, filters.locationId);
  const query = new URLSearchParams(
    Object.entries(filters).filter(([, v]) => Boolean(v))
  );
  const result = await request(
    "/inventory-assets?" + query,
    response(
      z.object({
        assets: z.array(assetSchema),
        pagination: z.object({
          page: z.number(),
          pageSize: z.number(),
          total: z.number(),
          totalPages: z.number(),
        }),
      })
    ),
    { accessToken: session.accessToken, signal, cache: "no-store" }
  );
  result.data.assets.forEach((asset) => checked(session, asset));
  return result.data;
}
export async function getAsset(
  session: AuthSession,
  signal: AbortSignal,
  id: string
) {
  guard(session);
  const result = await request(
    "/inventory-assets/" + z.uuid().parse(id),
    response(
      z.object({
        asset: assetSchema,
        events: z.array(assetEventSchema),
      })
    ),
    { accessToken: session.accessToken, signal, cache: "no-store" }
  );
  checked(session, result.data.asset);
  return result.data;
}
export async function saveAsset(
  session: AuthSession,
  raw: unknown,
  id?: string
) {
  const body = id
    ? updateAssetSchema.parse(raw)
    : createAssetSchema.parse(raw);
  guard(session, true, body.locationId);
  const result = await request(
    "/inventory-assets" + (id ? "/" + z.uuid().parse(id) : ""),
    response(z.object({ asset: assetSchema })),
    {
      accessToken: session.accessToken,
      method: id ? "PUT" : "POST",
      body,
    }
  );
  const asset = checked(session, result.data.asset);
  invalidateInventory(session.business.id);
  return asset;
}
export const assetDraftKey = (session: AuthSession) =>
  `sazora:asset-create:${session.business.id}:${session.membership.id}`;
export function readPendingAsset(session: AuthSession) {
  const stored = localStorage.getItem(assetDraftKey(session));
  return stored ? createAssetSchema.parse(JSON.parse(stored)) : null;
}
export function prepareAssetCreation(
  session: AuthSession,
  raw: unknown
) {
  const pending = readPendingAsset(session);
  if (pending) return pending;
  const body = createAssetSchema.parse({
    ...assetFieldsForCreate(raw),
    idempotencyKey: crypto.randomUUID(),
  });
  localStorage.setItem(assetDraftKey(session), JSON.stringify(body));
  return body;
}
function assetFieldsForCreate(raw: unknown) {
  const body = assetFieldsSchema.parse(raw);
  const value = body.acquisitionCost;
  return {
    ...body,
    acquisitionCost:
      value === null
        ? null
        : value.includes(".")
          ? value.split(".")[0] +
            "." +
            value.split(".")[1].padEnd(2, "0")
          : value + ".00",
  };
}
