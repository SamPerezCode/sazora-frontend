import { useCallback, useState } from "react";

import { BottomSheet } from "../../../../components/layout/BottomSheet";
import { Button } from "../../../../components/ui/Button";
import { SuccessToast } from "../../../../components/ui/SuccessToast";
import { useAppShell } from "../../../../app/layout/shell-context";

import { hasEveryPermission } from "../../../auth/utils/permissions";
import { useMutation } from "../../hooks/usePublicOrders";

import {
  confirmDeliveryPreparation,
  manualPreparationState,
  readDeliveryContext,
  type DeliveryContext,
} from "../../services/deliveries.service";

export function DeliveryPreparationAction({
  context,
  disabled,
  onRefresh,
}: {
  context: DeliveryContext;
  disabled: boolean;
  onRefresh: () => void;
}) {
  const { session } = useAppShell();
  const mutation = useMutation();

  const [open, setOpen] = useState(false);
  const [checked, setChecked] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [toast, setToast] = useState(false);

  const closeToast = useCallback(() => setToast(false), []);

  const allowed = hasEveryPermission(session, [
    "deliveries.manage",
    "orders.manage",
    "orders.read",
  ]);

  const state = manualPreparationState(context);

  async function execute(recoverOnly = false) {
    if (
      !allowed ||
      mutation.busy ||
      (!recoverOnly && (disabled || uncertain || !checked))
    ) {
      return;
    }

    let ready = false;

    await mutation.run(
      async (signal) => {
        const fresh = await readDeliveryContext(
          context.delivery.id,
          session.accessToken,
          session.business.id,
          true,
          true,
          signal
        );

        if (
          fresh.delivery.orderId !== context.delivery.orderId ||
          fresh.delivery.publicOrderRequestId !==
            context.delivery.publicOrderRequestId
        ) {
          throw new Error(
            "El domicilio cambió. Consulta el vínculo actualizado."
          );
        }

        if (fresh.orderError || fresh.historyError) {
          throw new Error(fresh.orderError || fresh.historyError);
        }

        const latest = manualPreparationState(fresh);

        if (latest.ready) {
          ready = true;
          return;
        }

        // Recuperar consulta el estado; nunca repite el POST.
        if (recoverOnly) return;

        if (!latest.applicable || !latest.valid) {
          throw new Error(
            "El estado actual no permite confirmar la preparación."
          );
        }

        await confirmDeliveryPreparation(
          fresh.delivery.id,
          fresh.delivery.orderId,
          session.accessToken,
          signal
        );

        ready = true;
      },
      () => {
        setUncertain(false);
        setConfirmed(ready);
        setOpen(false);
        setChecked(false);
        setToast(ready);
        onRefresh();
      },
      () => {
        setUncertain(true);
        onRefresh();
      }
    );
  }

  if (!allowed || (!state.applicable && !open && !uncertain)) {
    return null;
  }

  return (
    <>
      {toast && (
        <SuccessToast
          message="Preparación confirmada"
          onClose={closeToast}
        />
      )}

      <section className="por-order-tracking">
        <strong>Preparación con comandas impresas</strong>

        {state.ready || confirmed ? (
          <p role="status">Preparación confirmada.</p>
        ) : (
          <>
            <p>
              Confirma cuando todos los productos estén preparados.
            </p>

            <Button
              disabled={
                disabled || mutation.busy || uncertain || !state.valid
              }
              onClick={() => {
                setChecked(false);
                setOpen(true);
              }}
            >
              Confirmar preparación
            </Button>
          </>
        )}

        {!state.valid && !confirmed && (
          <small>
            Consulta las comandas y el estado del pedido antes de
            continuar.
          </small>
        )}

        {mutation.error && (
          <p className="por-error" role="alert">
            {mutation.error}
          </p>
        )}

        {uncertain && (
          <Button
            variant="secondary"
            disabled={mutation.busy}
            onClick={() => void execute(true)}
          >
            Consultar resultado
          </Button>
        )}
      </section>

      {open && (
        <BottomSheet
          id={"delivery-preparation-" + context.delivery.id}
          open
          variant="modal"
          className="por-dialog por-request-dialog por-pickup-accept"
          title="Confirmar preparación"
          busy={mutation.busy}
          onClose={() => setOpen(false)}
        >
          <div className="por-dialog-body">
            <p>
              ¿Confirmas que todos los productos del domicilio están
              preparados y disponibles para el repartidor?
            </p>

            <label className="por-check">
              <input
                type="checkbox"
                checked={checked}
                disabled={mutation.busy || uncertain}
                onChange={(event) => setChecked(event.target.checked)}
              />
              Verifiqué físicamente todos los productos.
            </label>

            {mutation.error && (
              <p className="por-error" role="alert">
                {mutation.error}
              </p>
            )}
          </div>

          <div className="por-dialog-footer">
            <Button
              variant="secondary"
              disabled={mutation.busy}
              onClick={() => setOpen(false)}
            >
              Volver
            </Button>

            {uncertain ? (
              <Button
                disabled={mutation.busy}
                loading={mutation.busy}
                onClick={() => void execute(true)}
              >
                Consultar resultado
              </Button>
            ) : (
              <Button
                disabled={
                  disabled ||
                  mutation.busy ||
                  !checked ||
                  !state.valid
                }
                loading={mutation.busy}
                onClick={() => void execute()}
              >
                Confirmar preparación
              </Button>
            )}
          </div>
        </BottomSheet>
      )}
    </>
  );
}
