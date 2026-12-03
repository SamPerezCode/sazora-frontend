import { useCallback, useEffect, useRef, useState } from "react";

import type { AuthSession } from "../../auth/types/auth.types";
import { hasPermission } from "../../auth/utils/permissions";
import { useOperationsSync } from "../../../hooks/useOperationsSync";
import { listRequests } from "../services/public-orders.service";

export function useNewPublicRequestCount(session: AuthSession) {
  const allowed = hasPermission(session, "public_orders.read");
  const token = allowed ? session.accessToken : "";
  const access = session.authorization.locationAccess;

  const reader = useRef<AbortController | null>(null);

  const [snapshot, setSnapshot] = useState<{
    token: string;
    access: typeof access;
    count: number;
  } | null>(null);

  const reload = useCallback(async () => {
    if (!token) return;

    reader.current?.abort();

    const controller = new AbortController();
    reader.current = controller;

    try {
      const rows = await listRequests(token, controller.signal);

      if (controller.signal.aborted) return;

      const count = rows.filter(
        (row) =>
          row.status === "NEW" &&
          (access.hasGlobalAccess ||
            access.locations.some(
              (location) => location.id === row.locationId
            ))
      ).length;

      setSnapshot({ token, access, count });
    } catch {
      // Un fallo de consulta conserva el último contador confirmado.
    }
  }, [token, access]);

  useEffect(() => {
    const timer = window.setTimeout(() => void reload(), 0);

    return () => {
      window.clearTimeout(timer);
      reader.current?.abort();
    };
  }, [reload]);

  useOperationsSync(token, ["requests"], reload, !allowed, 15000);

  return allowed &&
    snapshot?.token === token &&
    snapshot.access === access
    ? snapshot.count
    : 0;
}
