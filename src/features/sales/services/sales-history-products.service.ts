import { z } from "zod";
import { ApiError, request } from "../../../lib/http/client";
import type { SalesScope } from "./sales.service";

const response = z.object({
  status: z.literal("success"),
  data: z.object({
    products: z.array(
      z.object({
        id: z.string().regex(/^[1-9]\d*$/),
        name: z.string(),
        isActive: z.boolean(),
      }),
    ),
  }),
});
export type HistoryProduct = z.infer<
  typeof response
>["data"]["products"][number];
export function historyProductIdsQuery(ids: readonly string[]) {
  if (ids.length > 50 || ids.some((id) => !/^[1-9]\d*$/.test(id)))
    throw new ApiError(
      400,
      "INVALID_PRODUCT_FILTER",
      "Selecciona hasta 50 productos válidos.",
    );
  return [...new Set(ids)].join(",");
}
export async function getOrderHistoryProducts(
  token: string,
  scope: SalesScope,
  signal: AbortSignal,
) {
  const query = new URLSearchParams({ locationId: scope.location.id });
  return (
    await request("/orders/history-products?" + query, response, {
      accessToken: token,
      signal,
      cache: "no-store",
    })
  ).data.products;
}
