import { useEffect, useId, useRef, useState } from "react";

import { Printer, RefreshCw } from "lucide-react";

import { useAppShell } from "../../../app/layout/shell-context";
import { Button } from "../../../components/ui/Button";
import { BottomSheet } from "../../../components/layout/BottomSheet";
import { hasEveryPermission } from "../../auth/utils/permissions";

import {
  completeSaleAutoPrint,
  readSaleAutoPrint,
  subscribeSaleAutoPrint,
} from "../services/sale-auto-print.service";

import {
  allowedReceiptAction,
  performReceiptPrintAction,
  queryReceiptPrintJob,
  readReceiptPrintActions,
  receiptPrintMessage,
  subscribeReceiptPrintActions,
  type ReceiptPrintActionKind,
  type ReceiptPrintJob,
} from "../services/receipt-print-actions.service";

function read(
  session: Parameters<typeof readSaleAutoPrint>[0],
  locationId: string,
  orderId: string
) {
  try {
    return {
      intention: readSaleAutoPrint(session, locationId, orderId),
      actions: readReceiptPrintActions(session, locationId, orderId),
      error: "",
    };
  } catch {
    return {
      intention: null,
      actions: [] as ReturnType<typeof readReceiptPrintActions>,
      error: "No pudimos consultar la impresión del comprobante.",
    };
  }
}

const activeStates = ["QUEUED", "RESERVED", "DISPATCH_AUTHORIZED"];

export function SaleAutoPrintStatus({
  locationId,
  orderId,
}: {
  locationId: string;
  orderId: string;
}) {
  const { session } = useAppShell();
  const dialogId = useId();

  const [snapshot, setSnapshot] = useState(() =>
    read(session, locationId, orderId)
  );

  const [job, setJob] = useState<ReceiptPrintJob | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState("");

  const [mode, setMode] = useState<ReceiptPrintActionKind | null>(
    null
  );

  const [reason, setReason] = useState("");

  const lock = useRef(false);
  const mounted = useRef(false);

  const intention = snapshot.intention;

  const pending = snapshot.actions.find(
    (action) => action.state === "PENDING"
  );

  const latest = snapshot.actions.find(
    (action) => action.state === "DONE"
  );

  const trackedJobId = latest?.resultJobId ?? intention?.jobId;

  const canRead = hasEveryPermission(session, ["print.jobs.read"]);

  const actionKind = allowedReceiptAction(job?.state ?? "");

  const actionPermission =
    actionKind === "REPRINT"
      ? "print.jobs.reprint"
      : "print.jobs.create";

  const canAct =
    !!actionKind &&
    hasEveryPermission(session, [
      "orders.read",
      "print.jobs.read",
      actionPermission,
    ]);

  const canRecover =
    !!pending &&
    hasEveryPermission(session, [
      "orders.read",
      "print.jobs.read",
      pending.kind === "REPRINT"
        ? "print.jobs.reprint"
        : "print.jobs.create",
    ]);

  useEffect(() => {
    mounted.current = true;

    const update = () =>
      setSnapshot(read(session, locationId, orderId));

    const unsubscribeSale = subscribeSaleAutoPrint(update);
    const unsubscribeActions = subscribeReceiptPrintActions(update);

    return () => {
      mounted.current = false;
      unsubscribeSale();
      unsubscribeActions();
    };
  }, [session, locationId, orderId]);

  // Actualización automática: exclusivamente GET.
  useEffect(() => {
    if (!trackedJobId || !canRead) return;

    let live = true;
    let checking = false;
    let failures = 0;

    let timer: ReturnType<typeof setTimeout> | undefined;

    const controller = new AbortController();

    function schedule(delay: number) {
      clearTimeout(timer);

      if (live) {
        timer = setTimeout(() => void poll(), delay);
      }
    }

    async function poll() {
      if (!live) return;

      if (document.hidden || lock.current || checking) {
        schedule(5000);
        return;
      }

      checking = true;

      try {
        const result = await queryReceiptPrintJob(
          session,
          locationId,
          orderId,
          controller.signal
        );

        if (!live) return;

        failures = 0;
        setJob(result);
        setPollError("");

        if (activeStates.includes(result.state)) {
          schedule(3000);
        }
      } catch {
        if (live) {
          failures++;

          setPollError(
            "No pudimos actualizar el estado. La venta sigue registrada."
          );

          if (failures < 3) schedule(15000);
        }
      } finally {
        checking = false;
      }
    }

    const visible = () => {
      if (!document.hidden) schedule(0);
    };

    schedule(0);

    window.addEventListener("focus", visible);
    document.addEventListener("visibilitychange", visible);

    return () => {
      live = false;
      controller.abort();
      clearTimeout(timer);

      window.removeEventListener("focus", visible);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [
    session,
    locationId,
    orderId,
    trackedJobId,
    latest?.id,
    canRead,
  ]);

  async function refresh() {
    if (lock.current) return;

    lock.current = true;
    setBusy(true);
    setError("");

    try {
      if (!trackedJobId) {
        await completeSaleAutoPrint(session, locationId, orderId);
      }

      const next = read(session, locationId, orderId);

      if (mounted.current) setSnapshot(next);

      if (next.intention?.jobId) {
        const result = await queryReceiptPrintJob(
          session,
          locationId,
          orderId
        );

        if (mounted.current) setJob(result);
      }

      if (mounted.current) setPollError("");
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

      if (mounted.current) setBusy(false);
    }
  }

  async function execute(recover = false) {
    if (lock.current) return;

    lock.current = true;
    setBusy(true);
    setError("");

    try {
      const result = await performReceiptPrintAction(
        session,
        locationId,
        orderId,
        recover ? undefined : (mode ?? undefined),
        reason
      );

      if (mounted.current) {
        setJob(result);
        setMode(null);
        setReason("");
      }
    } catch (cause) {
      if (mounted.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : "No pudimos confirmar la solicitud."
        );
      }
    } finally {
      lock.current = false;

      if (mounted.current) {
        setSnapshot(read(session, locationId, orderId));
        setBusy(false);
      }
    }
  }

  if (!intention && !snapshot.error) return null;

  const displayedJob = job?.jobId === trackedJobId ? job : null;

  const displayedMessage = displayedJob
    ? receiptPrintMessage(displayedJob.state)
    : (intention?.message ?? "Consultando impresión.");

  return (
    <>
      <div className="mt-3 space-y-3 rounded-xl border border-outline bg-surface p-3">
        <p role="status" className="text-sm text-heading">
          {snapshot.error || displayedMessage}
        </p>

        {displayedJob?.state === "EXECUTION_FINISHED" && (
          <p className="text-xs text-muted">
            La salida en papel no está confirmada automáticamente.
          </p>
        )}

        {displayedJob?.state === "QUEUED" && (
          <p className="text-xs text-muted">
            Si tarda, comprueba que Sazora Print Agent esté abierto y
            el modo automático activo.
          </p>
        )}

        {displayedJob?.state === "OUTCOME_UNKNOWN" && (
          <p className="text-sm text-muted">
            Revisa el papel y resuelve el resultado antes de solicitar
            otra impresión.
          </p>
        )}

        {pollError && (
          <p className="text-xs text-muted">{pollError}</p>
        )}

        {(error || pending?.error) && (
          <p role="alert" className="text-sm text-danger">
            {error || pending?.error}
          </p>
        )}

        {pending && (
          <p className="text-sm text-muted">
            Hay una solicitud pendiente de confirmar. Recupérala antes
            de solicitar otra.
          </p>
        )}

        <div className="flex flex-wrap justify-center gap-2">
          {intention?.state !== "SKIPPED" && canRead && (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void refresh()}
            >
              <RefreshCw size={16} aria-hidden="true" />

              {trackedJobId
                ? "Actualizar estado"
                : "Recuperar impresión"}
            </Button>
          )}

          {pending && canRecover ? (
            <Button
              size="sm"
              variant="secondary"
              loading={busy}
              onClick={() => void execute(true)}
            >
              Recuperar solicitud
            </Button>
          ) : (
            !pending &&
            displayedJob &&
            canAct &&
            actionKind && (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setError("");
                  setReason("");
                  setMode(actionKind);
                }}
              >
                <Printer size={16} aria-hidden="true" />

                {actionKind === "REPRINT"
                  ? "Reimprimir comprobante"
                  : "Reintentar impresión"}
              </Button>
            )
          )}
        </div>

        {!pending && displayedJob && actionKind && !canAct && (
          <p className="text-xs text-muted">
            Tu usuario no tiene permiso para solicitar esta impresión.
          </p>
        )}
      </div>

      {mode && (
        <BottomSheet
          id={dialogId}
          open
          variant="modal"
          title={
            mode === "REPRINT"
              ? "Reimprimir comprobante"
              : "Reintentar impresión"
          }
          busy={busy}
          onClose={() => setMode(null)}
        >
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();

              if (reason.trim().length >= 3) {
                void execute();
              }
            }}
          >
            <p className="text-sm text-muted">
              {mode === "REPRINT"
                ? "Se solicitará una copia del mismo comprobante."
                : "Se reintentará el trabajo que falló antes del envío."}{" "}
              El agente puede imprimir inmediatamente. No se
              registrará otro cobro.
            </p>

            <label className="block space-y-2">
              <span className="text-sm font-semibold text-heading">
                Motivo
              </span>

              <textarea
                required
                minLength={3}
                maxLength={500}
                rows={3}
                value={reason}
                disabled={busy || !!pending}
                onChange={(event) => setReason(event.target.value)}
                className="w-full rounded-xl border border-input-border bg-surface p-3 text-sm text-heading outline-none focus:border-accent"
                placeholder="Ej. Copia solicitada por el cliente"
              />
            </label>

            {(error || pending?.error) && (
              <p role="alert" className="text-sm text-danger">
                {error || pending?.error}
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => setMode(null)}
              >
                Volver
              </Button>

              {pending ? (
                <Button
                  loading={busy}
                  onClick={() => void execute(true)}
                >
                  Recuperar solicitud
                </Button>
              ) : (
                <Button
                  type="submit"
                  loading={busy}
                  disabled={reason.trim().length < 3}
                >
                  {mode === "REPRINT"
                    ? "Confirmar reimpresión"
                    : "Confirmar reintento"}
                </Button>
              )}
            </div>
          </form>
        </BottomSheet>
      )}
    </>
  );
}
