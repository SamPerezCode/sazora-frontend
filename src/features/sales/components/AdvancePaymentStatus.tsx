import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useAppShell } from "../../../app/layout/shell-context";
import { Button } from "../../../components/ui/Button";
import { PdfDocumentPreview } from "../../../components/feedback/PdfDocumentPreview";
import { hasEveryPermission } from "../../auth/utils/permissions";
import type { Order } from "../schemas/sales.schema";
import type { SalesScope } from "../services/sales.service";
import type { AdvanceFlow } from "../schemas/advance-payment.schema";
import {
  advanceMessage,
  advanceJobMessage,
  getAdvancePayment,
  loadAdvancePdf,
  readAdvanceJournal,
  recoverAdvancePayment,
  refreshAdvanceJobs,
  retryAdvancePreparation,
  subscribeAdvancePayment,
} from "../services/advance-payment.service";
import { KitchenAgentCopyButton } from "../../printing/components/KitchenAgentCopyButton";

export function AdvancePaymentStatus({
  order,
  scope,
  onChanged,
  legacyConfirm,
}: {
  order: Order;
  scope: SalesScope;
  onChanged: () => void;
  legacyConfirm?: ReactNode;
}) {
  const { session } = useAppShell();
  const [flow, setFlow] = useState<AdvanceFlow | null>(null);
  const [journal, setJournal] =
    useState<ReturnType<typeof readAdvanceJournal>>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<AdvanceFlow | null>(null);
  const lock = useRef(false);
  const mounted = useRef(false);
  const canRead = hasEveryPermission(session, ["orders.payments.read"]);
  const canManage = hasEveryPermission(session, [
    "orders.payments.manage",
    "orders.manage",
  ]);
  const canPrint = hasEveryPermission(session, [
    "print.jobs.create",
    "orders.read",
  ]);
  const canReadJobs = hasEveryPermission(session, ["print.jobs.read"]);
  const orderId = order.id;
  const locationId = scope.location.id;
  const businessId = scope.businessId;
  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    const context = {
      session,
      scope: { businessId, location: { id: locationId, name: "", code: "" } },
      orderId,
    };
    const updateJournal = () => {
      try {
        setJournal(readAdvanceJournal(context));
      } catch {
        setError("No se pudo leer la solicitud guardada. Requiere revisión.");
      }
    };
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) updateJournal();
    });
    const unsubscribe = subscribeAdvancePayment(updateJournal);
    // Consultar al abrir solo lee. Nunca despacha printTriggers.
    if (canRead) {
      void getAdvancePayment(context, controller.signal)
        .then((result) => {
          if (!controller.signal.aborted) {
            setFlow(result);
            setError("");
          }
        })
        .catch((cause) => {
          if (!controller.signal.aborted)
            setError(
              cause instanceof Error
                ? cause.message
                : "No pudimos consultar el anticipo.",
            );
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }
    return () => {
      mounted.current = false;
      controller.abort();
      unsubscribe();
    };
  }, [
    session,
    orderId,
    locationId,
    businessId,
    canRead,
    order.status,
    order.paymentStatus,
  ]);

  const pendingJobs =
    journal?.tasks
      .filter(
        (task) =>
          task.jobId &&
          ["QUEUED", "RESERVED", "DISPATCH_AUTHORIZED"].includes(
            task.state ?? "",
          ),
      )
      .map((task) => task.jobId)
      .sort()
      .join(":") ?? "";
  useEffect(() => {
    if (!pendingJobs || !canReadJobs) return;
    let live = true;
    let checking = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout>;
    const context = {
      session,
      scope: { businessId, location: { id: locationId, name: "", code: "" } },
      orderId,
    };
    const poll = async () => {
      if (!live || checking) return;
      if (document.visibilityState !== "visible") {
        timer = setTimeout(() => void poll(), 5000);
        return;
      }
      checking = true;
      try {
        // Únicamente GET de trabajos conocidos; nunca solicita impresión.
        await refreshAdvanceJobs(context);
        failures = 0;
        if (live) timer = setTimeout(() => void poll(), 3000);
      } catch {
        if (live && ++failures < 3)
          timer = setTimeout(() => void poll(), 15000);
      } finally {
        checking = false;
      }
    };
    timer = setTimeout(() => void poll(), 3000);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [session, pendingJobs, canReadJobs, orderId, businessId, locationId]);

  const current = flow ?? journal?.flow ?? null;
  const needsRecovery =
    (!!journal && !current) ||
    !!current?.printTriggers.some(
      (body) =>
        !journal?.tasks.some(
          (task) =>
            JSON.stringify(task.body.source) === JSON.stringify(body.source),
        ),
    ) ||
    !!journal?.tasks.some((task) => !task.jobId && !task.outcome);
  const loadPdf = useCallback(
    (width: 58 | 80, signal: AbortSignal) => {
      if (!preview) throw new Error("No hay comprobante seleccionado.");
      return loadAdvancePdf(
        { session, scope, orderId },
        preview,
        width,
        signal,
      );
    },
    [session, scope, orderId, preview],
  );

  async function execute(action: "recover" | "prepare" | "refresh") {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    const context = { session, scope, orderId };
    try {
      const result =
        action === "prepare"
          ? await retryAdvancePreparation(context)
          : action === "recover"
            ? await recoverAdvancePayment(context)
            : await getAdvancePayment(context);
      if (action === "refresh" && canReadJobs)
        await refreshAdvanceJobs(context);
      if (mounted.current) {
        setFlow(result);
        setJournal(readAdvanceJournal(context));
        onChanged();
      }
    } catch (cause) {
      if (mounted.current)
        setError(
          cause instanceof Error
            ? cause.message
            : "No se pudo consultar la operación.",
        );
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  if (!canRead) return <>{legacyConfirm}</>;
  if (!current && !journal && !error)
    return loading ? null : <>{legacyConfirm}</>;
  return (
    <section
      className="mt-3 space-y-3 rounded-xl border border-outline bg-surface p-4"
      aria-label="Pago anticipado e impresión"
    >
      <strong>Pago anticipado e impresión</strong>
      {current && (
        <>
          <p role="status">{advanceMessage(current)}</p>
          {current.receipt.kitchenAutoPrintRequested === false && (
            <p className="text-sm text-muted">
              Pedido enviado sin imprimir comanda por elección al verificar el
              pago.
            </p>
          )}
          {current.receipt.autoPrintRequested === false && (
            <p className="text-sm text-muted">
              Recibo sin impresión por elección al verificar el pago.
            </p>
          )}
          <p className="text-sm text-muted">
            Estado al emitir: pago verificado. Estado actual:{" "}
            {
              {
                VERIFIED: "Verificado",
                CONSUMED: "Aplicado a la venta",
                REFUNDED: "Devuelto",
              }[current.currentDocumentStatus]
            }
            .
          </p>
          {current.finalSaleId && (
            <p>Aplicado a la venta #{current.finalSaleId}.</p>
          )}
        </>
      )}
      {!current && journal && (
        <p role="status">
          Hay una operación pendiente de consultar. No registres otro pago.
        </p>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {journal?.tasks.map((task) => (
        <div
          key={JSON.stringify(task.body.source)}
          className="rounded-lg border border-outline p-3"
        >
          <strong>
            {task.body.trigger === "ADVANCE_PAYMENT"
              ? "Comprobante de pago anticipado"
              : "Comanda de cocina"}
          </strong>
          <p role="status">
            {task.state ? advanceJobMessage(task.state) : task.message}
          </p>
          {task.state === "QUEUED" && (
            <small>
              Si tarda, comprueba que Sazora Print Agent esté abierto y el modo
              automático activo.
            </small>
          )}
        </div>
      ))}
      <div className="sales-form-actions">
        <Button
          size="sm"
          variant="secondary"
          loading={busy}
          onClick={() => void execute("refresh")}
        >
          Actualizar estado
        </Button>
        {current?.confirmation.canRetry && canManage && (
          <Button
            size="sm"
            disabled={busy}
            onClick={() => void execute("prepare")}
          >
            Reintentar preparación
          </Button>
        )}
        {canPrint && needsRecovery && (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => void execute("recover")}
          >
            Recuperar solicitud de impresión
          </Button>
        )}
        {current && (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => setPreview(current)}
          >
            Ver comprobante de pago
          </Button>
        )}
        {current && (
          <KitchenAgentCopyButton
            scope={scope}
            ticketId={orderId}
            printId={current.receipt.id}
            disabled={busy}
            advanceSource={{
              type: "ADVANCE_PAYMENT_RECEIPT",
              orderId,
              paymentBatchId: current.payment.paymentBatchId,
              receiptId: current.receipt.id,
            }}
          />
        )}
      </div>
      {preview && (
        <PdfDocumentPreview
          title="Comprobante de pago anticipado"
          description="Documento del pago anticipado registrado. No es una factura electrónica."
          filenamePrefix={`anticipo-${orderId}`}
          initialPaperWidth={preview.receipt.paperWidth}
          load={loadPdf}
          onClose={() => setPreview(null)}
        />
      )}
    </section>
  );
}
