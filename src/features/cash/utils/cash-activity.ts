import type { CashMovement, CashPaymentActivity } from "../schemas/cash.schema";
import { movementLabels } from "../schemas/cash.schema";
export function cashActivityRows(
  cash: CashMovement[],
  payments: CashPaymentActivity[] = [],
) {
  const entries = cash.map((row) => ({
    ...row,
    key: "CASH:" + row.id,
    label: movementLabels[row.movementType],
    paymentMethodName: "Efectivo",
    automatic: !["MANUAL_INCOME", "WITHDRAWAL", "EXPENSE"].includes(
      row.movementType,
    ),
    originalPayment: false,
  }));
  const others = payments
    .filter((row) => row.paymentType !== "CASH")
    .map((row) => ({
      ...row,
      key: row.id,
      label:
        row.kind === "RECEIPT"
          ? "Cobro"
          : row.kind === "VOID"
            ? "Anulación"
            : "Devolución",
      direction: row.kind === "RECEIPT" ? ("IN" as const) : ("OUT" as const),
      automatic: true,
      originalPayment: row.sessionAttribution === "ORIGINAL_PAYMENT",
    }));
  return [...entries, ...others].sort(
    (a, b) =>
      Date.parse(b.occurredAt) - Date.parse(a.occurredAt) ||
      a.key.localeCompare(b.key),
  );
}
