import { useEffect, useRef, useState } from "react";
import { Printer, RefreshCw } from "lucide-react";

import { useAppShell } from "../../../app/layout/shell-context";
import { Button } from "../../../components/ui/Button";
import { BottomSheet } from "../../../components/layout/BottomSheet";

import { hasEveryPermission } from "../../auth/utils/permissions";
import type { SalesScope } from "../../sales/services/sales.service";

import {
  readInitialKitchenPrint,
  resumeInitialKitchenPrint,
  subscribeInitialKitchenPrint,
} from "../services/kitchen-initial-print.service";

import {
  prepareKitchenWidthCorrection,
  readKitchenWidthCorrection,
  sendOrCheckKitchenWidthCorrection,
} from "../services/kitchen-width-correction.service";

function read(
  session: Parameters<typeof readInitialKitchenPrint>[0],
  locationId: string,
  orderId: string
) {
  try {
    return {
      intention: readInitialKitchenPrint(
        session,
        locationId,
        orderId
      ),
      correction: readKitchenWidthCorrection(
        session,
        locationId,
        orderId
      ),
      error: "",
    };
  } catch {
    return {
      intention: null,
      correction: null,
      error: "No pudimos consultar la impresión de esta comanda.",
    };
  }
}

export function KitchenInitialPrintStatus({
  orderId,
  scope,
}: {
  orderId: string;
  scope: SalesScope;
}) {
  const { session } = useAppShell();

  const [snapshot, setSnapshot] = useState(() =>
    read(session, scope.location.id, orderId)
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmPrint, setConfirmPrint] = useState(false);

  const lock = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;

    const unsubscribe = subscribeInitialKitchenPrint(() => {
      setSnapshot(read(session, scope.location.id, orderId));
    });

    return () => {
      mounted.current = false;
      unsubscribe();
    };
  }, [session, scope.location.id, orderId]);

  const canUsePrinting = hasEveryPermission(session, [
    "print.jobs.read",
    "print.jobs.create",
    "kitchen.tickets.read",
    "orders.read",
  ]);

  const correction = snapshot.correction;
  const hasJob = !!correction?.jobId;

  const target = snapshot.intention?.tickets.find(
    (ticket) =>
      ticket.id === "22" &&
      ticket.printId === "21" &&
      ticket.version === 1 &&
      ticket.outcome === "BLOCKED" &&
      !ticket.jobId
  );

  const canPrepare =
    !correction &&
    session.business.id === "1" &&
    scope.location.id === "1" &&
    orderId === "26" &&
    snapshot.intention?.paperWidth === 58 &&
    snapshot.intention.tickets.length === 1 &&
    !!target;

  async function run(authorized: boolean) {
    if (lock.current || !canUsePrinting) return;

    lock.current = true;
    setBusy(true);
    setError("");

    try {
      if (correction || canPrepare) {
        if (!correction) {
          await prepareKitchenWidthCorrection(
            session,
            scope,
            orderId
          );
        }

        await sendOrCheckKitchenWidthCorrection(
          session,
          scope,
          orderId,
          authorized
        );
      } else {
        await resumeInitialKitchenPrint(session, scope, orderId);
      }
    } catch (cause) {
      if (mounted.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : "No pudimos consultar la impresión."
        );
      }
    } finally {
      lock.current = false;

      if (mounted.current) {
        setConfirmPrint(false);
        setSnapshot(read(session, scope.location.id, orderId));
        setBusy(false);
      }
    }
  }

  if (
    !snapshot.intention &&
    !snapshot.correction &&
    !snapshot.error
  ) {
    return null;
  }

  const waitingForPrint =
    canPrepare || correction?.state === "WAITING_AUTHORIZATION";

  const showAction =
    !!correction ||
    canPrepare ||
    snapshot.intention?.state !== "DONE";

  const statusMessage = correction
    ? waitingForPrint
      ? "La comanda no se imprimió. El tamaño de papel ya fue corregido."
      : (correction.message ??
        "La impresión está pendiente de consultar.")
    : canPrepare
      ? "La comanda no se imprimió. El tamaño de papel ya fue corregido."
      : snapshot.intention?.message;

  return (
    <>
      <div className="mt-3 space-y-3 rounded-xl border border-outline bg-surface p-3">
        <p role="status" className="text-sm text-heading">
          {snapshot.error || statusMessage}
        </p>

        {correction?.jobState === "QUEUED" && (
          <p className="text-xs text-muted">
            Si tarda, comprueba que Sazora Print Agent esté abierto y
            el modo automático activo.
          </p>
        )}

        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}

        {!canUsePrinting && (
          <p className="text-xs text-muted">
            Tu usuario no tiene todos los permisos necesarios para
            gestionar esta impresión.
          </p>
        )}

        {showAction && (
          <Button
            size="sm"
            variant="secondary"
            loading={busy}
            loadingText={hasJob ? "Consultando…" : "Procesando…"}
            disabled={!canUsePrinting}
            onClick={() => {
              if (hasJob) {
                void run(false);
              } else {
                setConfirmPrint(true);
              }
            }}
          >
            {hasJob ? (
              <RefreshCw size={16} aria-hidden="true" />
            ) : (
              <Printer size={16} aria-hidden="true" />
            )}

            {hasJob
              ? "Actualizar estado"
              : correction?.state === "UNKNOWN" ||
                  correction?.state === "SUBMITTING"
                ? "Comprobar solicitud"
                : "Imprimir comanda"}
          </Button>
        )}
      </div>

      {confirmPrint && (
        <BottomSheet
          id={`confirm-kitchen-print-${orderId}`}
          open
          variant="modal"
          title="Imprimir comanda"
          busy={busy}
          onClose={() => setConfirmPrint(false)}
        >
          <div className="space-y-4">
            <p className="text-sm text-heading">
              Se solicitará una comanda para esta área. Con el agente
              automático activo, la impresora puede imprimir
              inmediatamente.
            </p>

            <p className="text-sm text-muted">
              Si ya existe un trabajo, se consultará su estado sin
              solicitar otra impresión.
            </p>

            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => setConfirmPrint(false)}
              >
                Volver
              </Button>

              <Button
                loading={busy}
                loadingText="Procesando…"
                onClick={() => void run(true)}
              >
                Autorizar impresión
              </Button>
            </div>
          </div>
        </BottomSheet>
      )}
    </>
  );
}
