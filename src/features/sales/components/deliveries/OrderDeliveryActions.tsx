import { useCallback, useState } from "react";

import { useAppShell } from "../../../../app/layout/shell-context";
import { BottomSheet } from "../../../../components/layout/BottomSheet";
import { Button } from "../../../../components/ui/Button";
import { SuccessToast } from "../../../../components/ui/SuccessToast";
import { useOperationsSync } from "../../../../hooks/useOperationsSync";
import { invalidateRelated } from "../../../../lib/operations-sync";

import { useCashResource } from "../../../cash/hooks/useCashResource";
import { hasPermission } from "../../../auth/utils/permissions";
import { useMutation } from "../../hooks/usePublicOrders";

import {
  listDeliveries,
  readDeliveryContext,
  assignDelivery,
  advanceDelivery,
} from "../../services/deliveries.service";

import {
  deliveryLabels,
  deliveryResponsible,
  deliveryPolicy,
  actionLabels,
  deliveryFailure,
} from "../../utils/deliveries";

import type {
  Assignment,
  DeliveryAction,
} from "../../schemas/public-orders.schema";

import { AssignmentForm } from "./AssignmentForm";
import { DeliveryPreparationAction } from "./DeliveryPreparationAction";
import { PickupSaleFinalizeButton } from "../PickupSaleFinalizeButton";

import "../../public-orders.css";

export function OrderDeliveryActions({
  orderId,
  requestId,
  disabled,
  onChanged,
}: {
  orderId: string;
  requestId?: string;
  disabled: boolean;
  onChanged: () => void;
}) {
  const { session } = useAppShell();
  const token = session.accessToken;
  const businessId = session.business.id;

  const canRead = hasPermission(session, "deliveries.read");
  const canReadOrder = hasPermission(session, "orders.read");

  const [dialog, setDialog] = useState<
    "assign" | DeliveryAction | null
  >(null);

  const [checked, setChecked] = useState(false);
  const [needsCheck, setNeedsCheck] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const closeToast = useCallback(() => setToast(null), []);
  const mutation = useMutation();

  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!canRead || !canReadOrder) return null;

      const deliveries = await listDeliveries(token, signal);

      const matches = deliveries.filter(
        (row) =>
          row.orderId === orderId &&
          (!requestId || row.publicOrderRequestId === requestId)
      );

      if (matches.length !== 1) {
        throw new Error(
          "No se pudo identificar un único domicilio vinculado."
        );
      }

      const result = await readDeliveryContext(
        matches[0].id,
        token,
        businessId,
        true,
        true,
        signal
      );

      if (
        result.delivery.orderId !== orderId ||
        (requestId &&
          result.delivery.publicOrderRequestId !== requestId)
      ) {
        throw new Error("El domicilio no corresponde a este pedido.");
      }

      return result;
    },
    [canRead, canReadOrder, token, businessId, orderId, requestId]
  );

  const resource = useCashResource(load, {
    keepPreviousData: true,
    scopeKey: JSON.stringify([
      businessId,
      session.membership.id,
      [...session.authorization.permissions].sort(),
      session.authorization.locationAccess,
      orderId,
      requestId,
    ]),
  });

  useOperationsSync(
    token,
    ["deliveries", "orders:" + orderId, "kitchen:" + orderId],
    resource.reload,
    mutation.busy || dialog !== null,
    15000
  );

  const context = resource.data;
  const row = context?.delivery;

  const access = {
    manage: hasPermission(session, "deliveries.manage"),
    execute: hasPermission(session, "deliveries.execute"),
    membershipId: session.membership.id,
  };

  const policy =
    context &&
    deliveryPolicy(
      context.delivery,
      access,
      context.order,
      context.history,
      context.orderError
    );

  const blocked =
    disabled ||
    mutation.busy ||
    resource.loading ||
    !!resource.error ||
    needsCheck ||
    !!context?.orderError;

  function refresh() {
    resource.reload();
    onChanged();
  }

  function ask(next: "assign" | DeliveryAction) {
    setChecked(false);
    setDialog(next);
  }

  function perform(
    action: "assign" | DeliveryAction,
    body?: Assignment
  ) {
    if (!row || blocked || (action !== "assign" && !checked)) {
      return;
    }

    void mutation.run(
      async (signal) => {
        try {
          const fresh = await load(signal);

          if (
            !fresh ||
            fresh.orderError ||
            fresh.delivery.id !== row.id
          ) {
            throw new Error(
              fresh?.orderError ||
                "Consulta el domicilio actualizado."
            );
          }

          const current = deliveryPolicy(
            fresh.delivery,
            access,
            fresh.order,
            fresh.history,
            fresh.orderError
          );

          if (action === "assign") {
            if (!current.assign || !body) {
              throw new Error("La asignación ya no está disponible.");
            }

            await assignDelivery(
              fresh.delivery.publicOrderRequestId,
              body,
              token,
              signal
            );
          } else {
            if (!current.advance || current.next !== action) {
              throw new Error(
                "El estado o los permisos no permiten esta acción."
              );
            }

            await advanceDelivery(
              fresh.delivery.id,
              action,
              token,
              signal
            );
          }
        } catch (cause) {
          throw deliveryFailure(cause);
        }
      },
      () => {
        setDialog(null);
        setChecked(false);
        setNeedsCheck(false);

        setToast(
          action === "assign"
            ? "Asignación guardada"
            : "Estado del domicilio actualizado"
        );

        invalidateRelated(token, {
          orderId,
          deliveryId: row.id,
          requestId: row.publicOrderRequestId,
        });

        refresh();
      },
      () => {
        setNeedsCheck(true);
        refresh();
      }
    );
  }

  if (!canRead || !canReadOrder) return null;

  return (
    <section className="order-delivery-actions">
      {toast && <SuccessToast message={toast} onClose={closeToast} />}

      <strong>Preparación y reparto</strong>

      {!context && resource.loading && (
        <p role="status">Consultando domicilio…</p>
      )}

      {resource.error && <p role="alert">{resource.error}</p>}

      {context?.orderError && (
        <p role="alert">{context.orderError}</p>
      )}

      {context?.historyError && (
        <p role="alert">{context.historyError}</p>
      )}

      {mutation.error && <p role="alert">{mutation.error}</p>}

      {needsCheck || resource.error ? (
        <Button
          variant="secondary"
          disabled={mutation.busy || resource.loading}
          onClick={() => {
            setNeedsCheck(false);
            resource.reload();
          }}
        >
          Consultar estado del domicilio
        </Button>
      ) : null}

      {row && context && policy && (
        <>
          <div className="por-toolbar">
            <span className="por-badge" data-status={row.status}>
              {deliveryLabels[row.status]}
            </span>
            {row.deliveryMode && (
              <span>{deliveryResponsible(row)}</span>
            )}{" "}
          </div>

          <DeliveryPreparationAction
            key={row.id}
            context={context}
            disabled={blocked}
            onRefresh={refresh}
          />

          <div className="por-actions">
            {policy.assign && (
              <Button
                disabled={blocked}
                variant="soft"
                onClick={() => ask("assign")}
              >
                {row.status === "ASSIGNED"
                  ? "Cambiar asignación"
                  : "Asignar domiciliario"}
              </Button>
            )}

            {policy.next && (
              <Button
                disabled={blocked || !policy.advance}
                onClick={() => policy.next && ask(policy.next)}
              >
                {actionLabels[policy.next]}
              </Button>
            )}
          </div>

          {row.status === "ASSIGNED" && !policy.ready && (
            <p>
              La recogida estará disponible cuando todos los productos
              estén listos.
            </p>
          )}

          {context.order && (
            <PickupSaleFinalizeButton
              order={context.order}
              scope={{
                businessId,
                location: context.order.location,
              }}
              disabled={blocked}
              refresh={refresh}
              onFinalized={() => {
                setToast("Venta finalizada");

                invalidateRelated(token, {
                  orderId,
                  deliveryId: row.id,
                  requestId: row.publicOrderRequestId,
                });
              }}
            />
          )}
        </>
      )}

      {dialog && row && (
        <BottomSheet
          id={"order-delivery-action-" + row.id}
          open
          variant="modal"
          className="por-dialog por-request-dialog por-pickup-accept"
          title={
            dialog === "assign"
              ? "Asignar domiciliario"
              : actionLabels[dialog]
          }
          busy={mutation.busy}
          onClose={() => setDialog(null)}
        >
          <div className="por-dialog-body">
            {dialog === "assign" ? (
              <AssignmentForm
                busy={blocked}
                submit={(body) => perform("assign", body)}
              />
            ) : (
              <>
                <p>
                  {dialog === "deliver"
                    ? "Confirma únicamente cuando el cliente haya recibido todos los productos."
                    : dialog === "pick-up"
                      ? "Confirma que el responsable recogió todos los productos."
                      : "Confirma que el pedido salió a reparto."}
                </p>

                <label className="por-check">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={mutation.busy}
                    onChange={(event) =>
                      setChecked(event.target.checked)
                    }
                  />
                  Confirmo que esta acción ya ocurrió.
                </label>
              </>
            )}

            {mutation.error && (
              <p className="por-error" role="alert">
                {mutation.error}
              </p>
            )}

            {needsCheck && (
              <Button
                disabled={mutation.busy || resource.loading}
                onClick={() => {
                  setNeedsCheck(false);
                  resource.reload();
                }}
              >
                Consultar estado del domicilio
              </Button>
            )}
          </div>

          <div className="por-dialog-footer">
            <Button
              variant="secondary"
              disabled={mutation.busy}
              onClick={() => setDialog(null)}
            >
              Volver
            </Button>

            {dialog !== "assign" && (
              <Button
                disabled={
                  blocked ||
                  !checked ||
                  !policy?.advance ||
                  policy.next !== dialog
                }
                loading={mutation.busy}
                onClick={() => perform(dialog)}
              >
                Confirmar
              </Button>
            )}
          </div>
        </BottomSheet>
      )}
    </section>
  );
}
