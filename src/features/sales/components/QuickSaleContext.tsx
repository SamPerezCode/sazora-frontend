import { useCallback, useEffect } from "react";

import { useAppShell } from "../../../app/layout/shell-context";
import { SelectField } from "../../../components/forms/SelectField";
import { Button } from "../../../components/ui/Button";
import { hasPermission } from "../../auth/utils/permissions";
import { useRemote } from "../hooks/usePublicOrders";

import {
  readPreorderPayment,
  readPreorderPaymentOptions,
} from "../services/preorder-payments.service";

import {
  quickSalePaymentPermissionIssue,
  type QuickSalePaymentGate,
} from "../services/quick-sale-payment-gate";

import type { SalesScope } from "../services/sales.service";
import type { Order } from "../schemas/sales.schema";

export function QuickSaleContext({
  scope,
  order,
  value,
  onChange,
  disabled,
  onGateChange,
}: {
  scope: SalesScope;
  order: Order | null;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  onGateChange: (gate: QuickSalePaymentGate) => void;
}) {
  const { session } = useAppShell();

  const paid = !!order && order.paymentStatus !== "PENDING";
  const orderId = order?.id;
  const permissionIssue = quickSalePaymentPermissionIssue(session);

  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!paid && permissionIssue) {
        return { sessions: [], batch: null };
      }

      const options = await readPreorderPaymentOptions(
        session,
        scope,
        signal,
        false
      );

      const batch =
        paid &&
        orderId &&
        hasPermission(session, "orders.payments.read")
          ? await readPreorderPayment(session, orderId, signal)
          : null;

      return { ...options, batch };
    },
    [session, scope, paid, orderId, permissionIssue]
  );

  const resource = useRemote(load, {
    token: !paid && !permissionIssue ? session.accessToken : "",
    keys: ["orders:*"],
    paused: disabled || paid,
    pollMs: 15_000,
    keepPreviousData: true,
  });

  const sessions = resource.data?.sessions ?? [];
  const savedSession = resource.data?.batch?.cashSessionId;
  const original = sessions.find((row) => row.id === savedSession);

  const singleSession =
    sessions.length === 1 ? sessions[0] : undefined;

  const selectedSessionId = singleSession
    ? singleSession.id
    : sessions.some((row) => row.id === value)
      ? value
      : "";

  useEffect(() => {
    if (
      paid ||
      disabled ||
      resource.loading ||
      resource.error ||
      permissionIssue
    ) {
      return;
    }

    if (value !== selectedSessionId) {
      onChange(selectedSessionId);
    }
  }, [
    paid,
    disabled,
    resource.loading,
    resource.error,
    permissionIssue,
    value,
    selectedSessionId,
    onChange,
  ]);

  const message = paid
    ? ""
    : permissionIssue ||
      (resource.loading
        ? "Consultando turnos de caja…"
        : resource.error ||
          (!sessions.length
            ? "No hay un turno de caja abierto para este punto de venta."
            : !selectedSessionId
              ? "Selecciona caja y turno para continuar al pago."
              : ""));

  useEffect(() => {
    onGateChange({
      locationId: scope.location.id,
      cashSessionId: selectedSessionId,
      ready: !paid && !message,
      message,
    });
  }, [
    scope.location.id,
    selectedSessionId,
    paid,
    message,
    onGateChange,
  ]);

  return (
    <div className="quick-sale-context">
      <p>
        {scope.location.name} · Responsable: {session.user.fullName}
      </p>

      {paid ? (
        <p>
          {original?.cashRegister.name ?? "Caja del pago registrado"}
          {" · "}
          Turno #{savedSession ?? "por consultar"}
        </p>
      ) : hasPermission(session, "cash.sessions.read") ? (
        singleSession ? (
          <div>
            <small>Caja y turno</small>
            <p>
              {singleSession.cashRegister.name}
              {" · Turno #"}
              {singleSession.id}
            </p>
          </div>
        ) : (
          <SelectField
            label="Caja y turno"
            value={selectedSessionId}
            disabled={
              disabled ||
              resource.loading ||
              !!permissionIssue ||
              !sessions.length
            }
            placeholder="Selecciona un turno"
            options={sessions.map((row) => ({
              value: row.id,
              label: row.cashRegister.name + " · Turno #" + row.id,
            }))}
            onValueChange={onChange}
          />
        )
      ) : (
        <p>No tienes permiso para consultar turnos de caja.</p>
      )}

      {(!paid || resource.error) && (
        <div
          className="col-span-full flex flex-wrap items-center gap-2 text-sm"
          role={
            resource.error || permissionIssue ? "alert" : "status"
          }
        >
          {(message || resource.error) && (
            <p
              className={
                resource.loading && resource.data
                  ? "sr-only"
                  : undefined
              }
            >
              {message || resource.error}
            </p>
          )}

          <Button
            size="sm"
            variant="soft"
            disabled={disabled || resource.loading}
            onClick={resource.reload}
          >
            Actualizar turnos
          </Button>
        </div>
      )}
    </div>
  );
}
