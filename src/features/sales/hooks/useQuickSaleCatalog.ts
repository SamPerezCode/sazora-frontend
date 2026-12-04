import { useCallback, useEffect } from "react";
import { useAppShell } from "../../../app/layout/shell-context";
import { subscribeInventoryInvalidation } from "../../../lib/inventory-invalidation";
import { hasPermission } from "../../auth/utils/permissions";
import { readQuickSaleAvailability } from "../services/quick-sale-catalog.service";
import { useRemote } from "./usePublicOrders";

export function useQuickSaleCatalog(
  enabled: boolean,
  locationId: string,
  paused: boolean,
  keepPreviousData = false
) {
  const { session } = useAppShell();
  const allowed = enabled && hasPermission(session, "catalog.read");

  const load = useCallback(
    (signal: AbortSignal) =>
      allowed
        ? readQuickSaleAvailability(
            session.accessToken,
            locationId,
            signal
          )
        : Promise.resolve(null),
    [allowed, session.accessToken, locationId]
  );

  const resource = useRemote(load, {
    token: allowed ? session.accessToken : "",
    keys: ["orders:*"],
    paused: paused || !allowed,
    pollMs: 15_000,
    keepPreviousData,
  });

  const reload = resource.reload;
  const businessId = session.business.id;

  useEffect(() => {
    if (!allowed) return;

    return subscribeInventoryInvalidation(businessId, reload);
  }, [allowed, businessId, reload]);

  return {
    data: allowed ? resource.data : null,
    loading: allowed && resource.loading,
    error:
      enabled && !allowed
        ? "No tienes permiso para consultar la disponibilidad."
        : allowed
          ? resource.error
          : undefined,
    reload,
  };
}
