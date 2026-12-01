import { z } from "zod";
import { request } from "../../../lib/http/client";

const id = z.string().regex(/^[1-9]\d*$/);

const availabilityResponse = z.object({
  status: z.literal("success"),
  data: z.object({
    locationId: id,
    products: z.array(
      z.object({
        productId: id,
        locationId: id,
        productName: z.string(),
        currentPrice: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
        isInventoryTracked: z.boolean(),
        maxOrderQuantity: z.number().int().nonnegative().nullable(),
        isAvailable: z.boolean(),
        unavailableReason: z
          .enum(["PRODUCT_INACTIVE", "OUT_OF_STOCK"])
          .nullable(),
      })
    ),
  }),
});

export async function readQuickSaleAvailability(
  accessToken: string,
  locationId: string,
  signal: AbortSignal
) {
  const location = id.parse(locationId);
  const query = new URLSearchParams({ locationId: location });

  const response = await request(
    "/products/availability?" + query,
    availabilityResponse,
    { accessToken, signal, cache: "no-store" }
  );

  const rows = response.data.products;

  if (
    response.data.locationId !== location ||
    rows.some((row) => row.locationId !== location) ||
    new Set(rows.map((row) => row.productId)).size !== rows.length
  ) {
    throw new Error(
      "No fue posible verificar la disponibilidad del punto de venta."
    );
  }

  return rows;
}
