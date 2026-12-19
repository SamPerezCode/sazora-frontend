import { z } from "zod";
import type { AuthSession } from "../../auth/types/auth.types";
import { inventoryRequest } from "./inventory-location.service";
import {
  balanceSchema,
  id,
  numeric,
  positive,
  stockQuantity,
  amount,
} from "../schemas/inventory-location.schema";

export const costCorrectionInput = z
  .object({
    idempotencyKey: z.uuid(),
    unitCost: positive,
    expectedQuantity: stockQuantity,
    expectedUnitCost: amount,
    expectedInventoryValue: amount,
    reason: z.string().trim().min(3).max(500),
  })
  .strict();
const eventSchema = z.object({
  id,
  inventoryItemId: id,
  locationId: id,
  eventType: z.enum(["INITIAL_VALUATION", "COST_CORRECTION"]),
  quantitySnapshot: numeric,
  previousAverageUnitCost: numeric.nullable(),
  newAverageUnitCost: numeric,
  previousInventoryValue: numeric.nullable(),
  newInventoryValue: numeric,
  reason: z.string(),
  createdByMembershipId: id,
  createdAt: z.iso.datetime({ offset: true }),
});
export async function correctCost(
  session: AuthSession,
  signal: AbortSignal,
  itemId: string,
  locationId: string,
  input: z.input<typeof costCorrectionInput>
) {
  const data = await inventoryRequest(
    session,
    "/inventory-items/" +
      id.parse(itemId) +
      "/locations/" +
      id.parse(locationId) +
      "/cost-correction",
    z.object({
      created: z.boolean(),
      balance: balanceSchema,
      valuationEvent: eventSchema,
    }),
    signal,
    "PUT",
    costCorrectionInput.parse(input)
  );
  if (
    data.balance.inventoryItemId !== itemId ||
    data.balance.location.id !== locationId ||
    data.valuationEvent.inventoryItemId !== itemId ||
    data.valuationEvent.locationId !== locationId
  )
    throw new Error(
      "La corrección recibida no corresponde al artículo y ubicación seleccionados."
    );
  return data;
}
export async function readCostEvents(
  session: AuthSession,
  signal: AbortSignal,
  itemId: string,
  locationId: string
) {
  if (!locationId) return [];
  const data = await inventoryRequest(
    session,
    "/inventory-items/" +
      id.parse(itemId) +
      "/locations/" +
      id.parse(locationId) +
      "/valuation-events",
    z.object({ valuationEvents: z.array(eventSchema) }),
    signal
  );
  if (
    data.valuationEvents.some(
      (e) =>
        e.inventoryItemId !== itemId || e.locationId !== locationId
    )
  )
    throw new Error(
      "El historial no corresponde a la ubicación seleccionada."
    );
  return data.valuationEvents;
}
