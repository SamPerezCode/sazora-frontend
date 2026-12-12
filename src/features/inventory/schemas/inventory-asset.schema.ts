import { z } from "zod";

export const assetCategories = {
  OVEN: "Hornos",
  MACHINERY: "Maquinaria",
  FURNITURE: "Muebles",
  TOOL: "Herramientas",
  OTHER: "Otros",
};
export const assetStatuses = {
  OPERATIONAL: "Operativo",
  MAINTENANCE: "En mantenimiento",
  RETIRED: "Dado de baja",
};
const text = (max: number) => z.string().trim().max(max).nullable();
export const assetFieldsSchema = z.object({
  locationId: z.string().regex(/^[1-9]\d*$/),
  code: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(160),
  category: z.enum([
    "OVEN",
    "MACHINERY",
    "FURNITURE",
    "TOOL",
    "OTHER",
  ]),
  status: z.enum(["OPERATIONAL", "MAINTENANCE", "RETIRED"]),
  acquisitionDate: z.iso.date().nullable(),
  acquisitionCost: z
    .string()
    .regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/)
    .nullable(),
  brand: text(100),
  model: text(100),
  serialNumber: text(120),
  notes: text(1000),
  retirementReason: text(500),
});
const retired = (v: z.infer<typeof assetFieldsSchema>) =>
  v.status !== "RETIRED" || Boolean(v.retirementReason?.trim());
export const createAssetSchema = assetFieldsSchema
  .extend({ idempotencyKey: z.uuid() })
  .strict()
  .refine(retired, {
    message: "Indica el motivo de la baja.",
    path: ["retirementReason"],
  });
export const updateAssetSchema = assetFieldsSchema
  .extend({ version: z.number().int().positive() })
  .strict()
  .refine(retired, {
    message: "Indica el motivo de la baja.",
    path: ["retirementReason"],
  });
export const assetSchema = assetFieldsSchema.extend({
  id: z.uuid(),
  businessId: z.string(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const assetEventSchema = z.object({
  id: z.string(),
  membershipId: z.string(),
  eventType: z.enum(["CREATED", "UPDATED", "TRANSFERRED", "RETIRED"]),
  detail: z
    .object({
      before: assetFieldsSchema.partial().nullable(),
      after: assetFieldsSchema.partial(),
    })
    .passthrough(),
  createdAt: z.string(),
});
export type Asset = z.infer<typeof assetSchema>;
export type AssetFields = z.infer<typeof assetFieldsSchema>;
