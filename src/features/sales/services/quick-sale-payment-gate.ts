import type { AuthSession } from "../../auth/types/auth.types";
import { hasPermission } from "../../auth/utils/permissions";
import { ApiError } from "../../../lib/http/client";
import { cents, type Order } from "../schemas/sales.schema";
import type { SalesScope } from "./sales.service";
import { readPreorderPaymentOptions } from "./preorder-payments.service";

export interface QuickSalePaymentGate {
  locationId: string;
  cashSessionId: string;
  ready: boolean;
  message: string;
}

const permissions = [
  ["orders.read", "consultar órdenes"],
  ["orders.manage", "crear y editar órdenes"],
  ["orders.payments.manage", "registrar pagos"],
  ["orders.payments.read", "consultar pagos"],
  ["cash.sessions.read", "consultar turnos"],
  ["catalog.read", "consultar el catálogo"],
] as const;

export function quickSalePaymentPermissionIssue(
  session: AuthSession
) {
  const missing = permissions
    .filter(([permission]) => !hasPermission(session, permission))
    .map(([, label]) => label);

  return missing.length
    ? "Faltan permisos para " + missing.join(", ") + "."
    : "";
}

export async function assertQuickSalePaymentGate(
  session: AuthSession,
  scope: SalesScope,
  cashSessionId: string,
  signal: AbortSignal
) {
  const issue = quickSalePaymentPermissionIssue(session);

  if (issue) {
    throw new ApiError(403, "FORBIDDEN", issue);
  }

  if (!/^[1-9]\d*$/.test(cashSessionId)) {
    throw new ApiError(
      409,
      "QUICK_SALE_GATE_FAILED",
      "Selecciona un turno abierto antes de continuar."
    );
  }

  const options = await readPreorderPaymentOptions(
    session,
    scope,
    signal,
    false
  );

  if (!options.sessions.some((row) => row.id === cashSessionId)) {
    throw new ApiError(
      409,
      "QUICK_SALE_GATE_FAILED",
      options.sessions.length
        ? "El turno seleccionado ya no está abierto. Actualiza y selecciona otro."
        : "No hay un turno de caja abierto para este punto de venta."
    );
  }
}

export function quickSaleHasPayableTotal(order: Order): boolean {
  return (
    order.serviceType === "TAKEAWAY" &&
    order.sourceChannel === "IN_PERSON" &&
    order.status === "OPEN" &&
    order.paymentStatus === "PENDING" &&
    order.total !== undefined &&
    cents(order.total) > 0n &&
    order.netSubtotal !== undefined &&
    order.taxTotal !== undefined &&
    order.items.some((item) => item.status === "ACTIVE")
  );
}
