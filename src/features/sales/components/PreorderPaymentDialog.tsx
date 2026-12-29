import { KitchenPrintChoice } from "./KitchenPrintChoice";
import { useKitchenPrintChoice } from "../hooks/useKitchenPrintChoice";
import { ReceiptPrintChoice } from "./ReceiptPrintChoice";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useAppShell } from "../../../app/layout/shell-context";
import { ApiError } from "../../../lib/http/client";

import { BottomSheet } from "../../../components/layout/BottomSheet";
import { Button } from "../../../components/ui/Button";
import { TextField } from "../../../components/forms/TextField";
import { SelectField } from "../../../components/forms/SelectField";

import { useCashResource } from "../../cash/hooks/useCashResource";
import { cashCents, cashMoney } from "../../cash/utils/cash-format";
import { LockKeyhole, Plus } from "lucide-react";
import { PreorderPaymentFields } from "./PreorderPaymentFields";
import { calculateCheckout, newPayment } from "../utils/checkout-calculation";

import type { Order } from "../schemas/sales.schema";
import type { SalesResource } from "../hooks/useSales";

import { getOrder, type SalesScope } from "../services/sales.service";

import {
  readPreorderPayment,
  readPreorderPaymentOptions,
  writePreorderPayment,
} from "../services/preorder-payments.service";

import "../checkout.css";
import {
  advanceMessage,
  discardRejectedAdvance,
  readAdvanceJournal,
  recoverAdvancePayment,
  submitAdvancePayment,
  usesCoordinatedAdvance,
} from "../services/advance-payment.service";

export function PreorderPaymentDialog({
  mode,
  order,
  scope,
  resource,
  onClose: close,
  initialCashSessionId = "",
  quickSale = false,
}: {
  mode: "pay" | "refund";
  initialCashSessionId?: string;
  quickSale?: boolean;
  order: Order;
  scope: SalesScope;
  resource: Pick<SalesResource, "busy" | "paymentOperation">;
  onClose: () => void;
}) {
  const { session } = useAppShell();
  const kitchenChoice = useKitchenPrintChoice(
    session,
    scope.location.id,
    order.id,
  );
  const id = useId();
  const coordinatedPay =
    mode === "pay" && usesCoordinatedAdvance(order, quickSale);
  const advanceContext = { session, scope, orderId: order.id };
  const [savedAdvance] = useState(() => {
    try {
      return coordinatedPay ? readAdvanceJournal(advanceContext) : null;
    } catch {
      return null;
    }
  });
  const [printReceipt, setPrintReceipt] = useState(
    savedAdvance?.body?.printReceipt ?? true,
  );
  const [deliveryAddress, setDeliveryAddress] = useState(
    savedAdvance?.body?.deliveryAddress ?? "",
  );
  const [journalError] = useState(() => {
    try {
      if (coordinatedPay) readAdvanceJournal(advanceContext);
      return "";
    } catch {
      return "No se pudo leer el pago guardado. Requiere revisión antes de registrar otro pago.";
    }
  });
  const [canCorrect, setCanCorrect] = useState(() => {
    try {
      return coordinatedPay && !!readAdvanceJournal(advanceContext)?.rejected;
    } catch {
      return false;
    }
  });

  const styledPay =
    mode === "pay" &&
    (order.serviceType === "TAKEAWAY" || order.serviceType === "DELIVERY");

  const pickupPay = styledPay && order.sourceChannel !== "IN_PERSON";

  const load = useCallback(
    async (signal: AbortSignal) => {
      const [options, batch] = await Promise.all([
        readPreorderPaymentOptions(session, scope, signal, mode === "pay"),
        mode === "refund"
          ? readPreorderPayment(session, order.id, signal)
          : null,
      ]);

      return { ...options, batch };
    },
    [session, scope, mode, order.id],
  );

  const result = useCashResource(load, {
    keepPreviousData: true,
    scopeKey: JSON.stringify([
      session.business.id,
      session.membership.id,
      [...session.authorization.permissions].sort(),
      session.locationAccess,
      scope.businessId,
      scope.location.id,
      order.id,
      mode,
    ]),
  });
  const [payments, setPayments] = useState(
    () =>
      savedAdvance?.body?.payments.map((payment) => ({
        ...newPayment(),
        paymentMethodId: payment.paymentMethodId,
        amount: payment.amount,
        tenderedAmount: payment.tenderedAmount ?? "",
        reference: payment.reference ?? "",
        notes: payment.notes ?? "",
      })) ?? [
        {
          ...newPayment(),
          amount: order.total ?? "",
        },
      ],
  );

  const [observations, setObservations] = useState(
    savedAdvance?.body?.payments[0]?.notes ?? "",
  );

  const [refundNotes, setRefundNotes] = useState<Record<string, string>>({});

  const [confirmedRefund, setConfirmedRefund] = useState(false);

  const [selectedCashSessionId, setCashSessionId] = useState(
    mode === "pay"
      ? (savedAdvance?.body?.cashSessionId ?? initialCashSessionId)
      : "",
  );
  const [reason, setReason] = useState("");

  const [references, setReferences] = useState<Record<string, string>>({});

  const [error, setErrorState] = useState("");
  const [intent, setIntentState] = useState<{
    body: unknown;
    total: string;
  } | null>(() => {
    if (!coordinatedPay) return null;
    try {
      const saved = readAdvanceJournal(advanceContext);
      return saved?.body && saved.paymentSubmitted !== false
        ? { body: saved.body, total: order.total ?? "" }
        : null;
    } catch {
      return null;
    }
  });

  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  function setError(value: string) {
    if (mounted.current) {
      setErrorState(value);
    }
  }

  function setIntent(value: typeof intent) {
    if (mounted.current) {
      setIntentState(value);
    }
  }

  function onClose() {
    if (mounted.current) {
      close();
    }
  }

  const lock = useRef(false);
  const data = result.data;

  const singleCashSession =
    data?.sessions.length === 1 ? data.sessions[0] : undefined;

  const cashSessionId = singleCashSession
    ? singleCashSession.id
    : data?.sessions.some((row) => row.id === selectedCashSessionId)
      ? selectedCashSessionId
      : "";

  const preview = calculateCheckout(
    payments.map((payment) => ({
      ...payment,
      notes: observations,
    })),
    data?.methods ?? [],
    order.total ?? "0",
  );

  const cashRequired =
    mode === "pay" ||
    !!data?.batch?.payments.some((payment) => payment.affectsCash);

  const frozen = resource.busy || !!intent;

  async function check() {
    if (lock.current || resource.busy) return;

    if (coordinatedPay) {
      lock.current = true;
      try {
        await resource.paymentOperation(async () => {
          try {
            const flow = await recoverAdvancePayment(advanceContext);
            if (!flow) {
              setError(
                "El pago todavía no figura registrado. Puedes recuperar la misma solicitud, sin cambiar sus datos.",
              );
              return "Resultado consultado. No se registró otro cobro.";
            }
            setIntent(null);
            onClose();
            return advanceMessage(flow);
          } catch (cause) {
            setError(
              cause instanceof Error
                ? cause.message
                : "No se pudo consultar el anticipo.",
            );
            return "Pago pendiente de consultar. No vuelvas a cobrar.";
          }
        });
      } finally {
        lock.current = false;
      }
      return;
    }

    lock.current = true;

    try {
      await resource.paymentOperation(async () => {
        try {
          const current = await getOrder(session.accessToken, order.id, scope);

          const complete =
            mode === "pay"
              ? ["VERIFIED", "CONSUMED"].includes(current.paymentStatus ?? "")
              : current.paymentStatus === "REFUNDED";

          if (complete) {
            setIntent(null);
            onClose();

            return mode === "pay" ? "Pago verificado." : "Pago devuelto.";
          }

          if (mode === "refund" && current.paymentStatus === "VERIFIED") {
            const batch = await readPreorderPayment(
              session,
              order.id,
              new AbortController().signal,
            );

            if (batch?.status === "VERIFIED") {
              setIntent(null);
            }
          }

          setError(
            "La operación todavía no figura aplicada. Revisa el estado antes de volver a intentarla.",
          );

          return "Estado del pago consultado.";
        } catch (cause) {
          setError(
            cause instanceof Error
              ? cause.message
              : "No se pudo consultar el pago.",
          );

          return "No se pudo verificar la operación.";
        }
      });
    } finally {
      lock.current = false;
    }
  }

  async function submit() {
    if (journalError) {
      setError(journalError);
      return;
    }
    if (
      !data ||
      lock.current ||
      resource.busy ||
      !order.total ||
      (!intent && (result.loading || !!result.error))
    ) {
      return;
    }

    let attempt = intent;

    if (!attempt) {
      if (
        cashRequired &&
        !data.sessions.some((row) => row.id === cashSessionId)
      ) {
        setError("Selecciona un turno abierto de esta ubicación.");

        return;
      }

      if (mode === "pay") {
        if (!preview.valid) {
          setError(preview.error);
          return;
        }

        if (
          coordinatedPay &&
          order.serviceType === "DELIVERY" &&
          order.sourceChannel !== "PUBLIC_MENU" &&
          !deliveryAddress.trim()
        ) {
          setError(
            "Escribe la dirección del domicilio antes de verificar el pago.",
          );
          return;
        }

        attempt = {
          total: order.total,
          body: {
            cashSessionId,
            idempotencyKey: crypto.randomUUID(),
            payments: preview.payments,
            ...(coordinatedPay
              ? { printReceipt, printKitchen: kitchenChoice.checked }
              : {}),
            ...(coordinatedPay && deliveryAddress.trim()
              ? { deliveryAddress: deliveryAddress.trim() }
              : {}),
          },
        };
      } else {
        if (
          !data.batch ||
          data.batch.status !== "VERIFIED" ||
          !data.batch.payments.length
        ) {
          setError("No se encontró un pago verificado para devolver.");

          return;
        }

        if (!confirmedRefund) {
          setError(
            "Confirma que verificaste los medios y valores que serán devueltos.",
          );
          return;
        }

        if (reason.trim().length < 5 || reason.trim().length > 500) {
          setError("El motivo debe tener entre 5 y 500 caracteres.");

          return;
        }

        if (
          data.batch.payments.some(
            (payment) =>
              payment.requiresReference && !references[payment.id]?.trim(),
          )
        ) {
          setError("Completa las referencias obligatorias de devolución.");

          return;
        }

        attempt = {
          total: order.total,
          body: {
            ...(cashRequired ? { cashSessionId } : {}),
            reason: reason.trim(),
            payments: data.batch.payments.map((payment) => ({
              orderPaymentId: payment.id,
              reference: references[payment.id]?.trim() || null,
              notes: refundNotes[payment.id]?.trim() || null,
            })),
          },
        };
      }

      setIntent(attempt);
    }

    const pending = attempt;

    if (coordinatedPay) {
      lock.current = true;
      setError("");
      try {
        await resource.paymentOperation(async () => {
          try {
            if (!readAdvanceJournal(advanceContext)?.body) {
              const current = await getOrder(
                session.accessToken,
                order.id,
                scope,
              );
              if (
                !current.total ||
                cashCents(current.total) !== cashCents(pending.total)
              ) {
                throw new Error(
                  "El total cambió. Actualiza el pedido antes de verificar el pago.",
                );
              }
            }
            const flow = await submitAdvancePayment(
              advanceContext,
              pending.body,
            );
            setIntent(null);
            onClose();
            return advanceMessage(flow);
          } catch (cause) {
            setError(
              cause instanceof Error
                ? cause.message
                : "No se pudo confirmar la operación.",
            );
            try {
              const saved = readAdvanceJournal(advanceContext);
              setCanCorrect(!!saved?.rejected);
              if (saved?.paymentSubmitted === false) {
                setIntent(null);
                return "El pago no se envió. La API de anticipos debe estar disponible para continuar.";
              }
            } catch {
              /* Conservar el resultado incierto. */
            }
            return "Consulta el resultado del anticipo antes de continuar.";
          }
        });
      } finally {
        lock.current = false;
      }
      return;
    }

    lock.current = true;
    setError("");

    try {
      await resource.paymentOperation(async () => {
        try {
          const current = await getOrder(session.accessToken, order.id, scope);

          const alreadyDone =
            mode === "pay"
              ? ["VERIFIED", "CONSUMED"].includes(current.paymentStatus ?? "")
              : current.paymentStatus === "REFUNDED";

          if (!alreadyDone) {
            if (
              !current.total ||
              cashCents(current.total) !== cashCents(pending.total)
            ) {
              setIntent(null);

              throw new Error(
                "El total cambió. Revisa la orden y los valores antes de pagar.",
              );
            }

            await writePreorderPayment(
              session,
              scope,
              order.id,
              mode,
              pending.body,
            );

            const updated = await getOrder(
              session.accessToken,
              order.id,
              scope,
            );

            if (
              mode === "refund"
                ? updated.paymentStatus !== "REFUNDED"
                : !["VERIFIED", "CONSUMED"].includes(
                    updated.paymentStatus ?? "",
                  )
            ) {
              throw new Error(
                "La operación fue recibida. Falta verificar el estado actualizado del pago.",
              );
            }
          }

          setIntent(null);
          onClose();

          return mode === "pay" ? "Pago verificado." : "Pago devuelto.";
        } catch (cause) {
          if (
            cause instanceof ApiError &&
            cause.code === "ORDER_ALREADY_PAID"
          ) {
            try {
              const current = await getOrder(
                session.accessToken,
                order.id,
                scope,
              );

              if (
                ["VERIFIED", "CONSUMED"].includes(current.paymentStatus ?? "")
              ) {
                setIntent(null);
                onClose();

                return "El pago ya estaba registrado. Orden actualizada.";
              }
            } catch {
              // Conserva la intención hasta consultar el resultado.
            }
          }

          const uncertain =
            !(cause instanceof ApiError) ||
            cause.status === 0 ||
            cause.status >= 500 ||
            ["ORDER_ALREADY_PAID", "IDEMPOTENCY_KEY_CONFLICT"].includes(
              cause.code,
            );

          if (!uncertain) {
            setIntent(null);
          }

          setError(
            cause instanceof Error
              ? cause.message
              : "No se pudo completar la operación.",
          );

          return "Revisa el resultado del pago antes de continuar.";
        }
      });
    } finally {
      lock.current = false;
    }
  }

  return (
    <BottomSheet
      id={id}
      open
      variant="modal"
      className={
        styledPay
          ? `preorder-dialog pp-operation-dialog pp-quick-pay pp-lovable-pay${
              pickupPay ? " pp-pickup-pay" : ""
            }${order.sourceChannel === "PUBLIC_MENU" ? " pp-request-pay" : ""}`
          : mode === "refund"
            ? "preorder-dialog pp-operation-dialog pp-refund-dialog"
            : "preorder-dialog pp-operation-dialog"
      }
      headingContent={
        mode === "refund" ? (
          <p className="pp-refund-caption">
            Orden #{order.id} · Devolución completa
          </p>
        ) : styledPay ? (
          <p className="pp-pay-caption">
            Orden #{order.id} · El pago debe cubrir el total completo.
          </p>
        ) : undefined
      }
      title={
        mode === "pay"
          ? "Registrar y verificar pago"
          : "Devolver pago anticipado"
      }
      busy={coordinatedPay ? resource.busy : frozen}
      onClose={onClose}
    >
      <div className="pp-content">
        {journalError && <p role="alert">{journalError}</p>}
        {coordinatedPay && order.serviceType === "DELIVERY" && (
          <TextField
            label={
              order.sourceChannel === "PUBLIC_MENU"
                ? "Dirección del domicilio (opcional si ya está en la solicitud)"
                : "Dirección del domicilio"
            }
            value={deliveryAddress}
            maxLength={300}
            disabled={frozen}
            onChange={(event) => setDeliveryAddress(event.target.value)}
          />
        )}
        <p className="pp-subtitle">
          Orden #{order.id} ·{" "}
          {mode === "pay"
            ? "El pago debe cubrir el total completo."
            : "Devolución completa"}
        </p>

        {result.loading && !data && (
          <p role="status">Consultando medios de pago y turnos…</p>
        )}

        {result.error && (
          <div role="alert">
            <p>{result.error}</p>

            <Button variant="secondary" onClick={result.reload}>
              Reintentar consulta
            </Button>
          </div>
        )}

        {data && (
          <>
            {mode === "refund" && (
              <p className="pp-warning">
                <LockKeyhole size={16} aria-hidden="true" />
                Después de devolver el pago, la orden no podrá editarse y deberá
                cancelarse completamente.
              </p>
            )}

            <div className={mode === "pay" ? "pp-grid" : "pp-stack"}>
              <div className="pp-total">
                <small>
                  {mode === "pay"
                    ? "Total de la orden"
                    : "Total que se devolverá"}
                </small>

                <strong>
                  {cashMoney(
                    mode === "refund"
                      ? (data.batch?.paidTotal ?? null)
                      : (order.total ?? null),
                    "COP",
                  )}
                </strong>
              </div>

              {cashRequired &&
                (singleCashSession ? (
                  <div className="pp-session-summary">
                    <small>
                      {mode === "pay"
                        ? "Caja y turno"
                        : "Turno de caja para el efectivo"}
                    </small>

                    <span>
                      {singleCashSession.cashRegister.name}
                      {" · Turno #"}
                      {singleCashSession.id}
                    </span>

                    {mode === "refund" &&
                      singleCashSession.expectedCashAmount !== null && (
                        <small>
                          Efectivo esperado:{" "}
                          {cashMoney(
                            singleCashSession.expectedCashAmount,
                            singleCashSession.currencyCode,
                          )}
                        </small>
                      )}
                  </div>
                ) : (
                  <SelectField
                    label={
                      mode === "pay"
                        ? "Turno de caja"
                        : "Turno de caja para el efectivo"
                    }
                    value={cashSessionId}
                    required
                    disabled={frozen || !data.sessions.length}
                    options={data.sessions.map((row) => ({
                      value: row.id,
                      label:
                        row.cashRegister.name +
                        " · Turno #" +
                        row.id +
                        (mode === "refund" && row.expectedCashAmount !== null
                          ? " · efectivo esperado " +
                            cashMoney(row.expectedCashAmount, row.currencyCode)
                          : ""),
                    }))}
                    onValueChange={setCashSessionId}
                    placeholder="Selecciona un turno"
                  />
                ))}
            </div>

            {cashRequired && !data.sessions.length && (
              <p role="alert">
                Necesitas un turno abierto accesible en esta ubicación.
              </p>
            )}

            {mode === "pay" ? (
              <>
                {payments.map((payment, index) => (
                  <PreorderPaymentFields
                    key={payment.key}
                    payment={payment}
                    index={index}
                    methods={data.methods.filter((method) => method.isActive)}
                    disabled={frozen}
                    removable={payments.length > 1}
                    onChange={(next) =>
                      setPayments((rows) =>
                        rows.map((row) => (row.key === next.key ? next : row)),
                      )
                    }
                    onRemove={() =>
                      setPayments((rows) =>
                        rows.filter((row) => row.key !== payment.key),
                      )
                    }
                  />
                ))}

                <Button
                  variant="soft"
                  size="compact"
                  disabled={frozen || payments.length >= 20}
                  onClick={() => setPayments((rows) => [...rows, newPayment()])}
                >
                  <Plus size={16} aria-hidden="true" />
                  Agregar otra forma de pago
                </Button>

                <label className="sales-label">
                  Observaciones (opcional)
                  <textarea
                    rows={2}
                    maxLength={500}
                    disabled={frozen}
                    value={observations}
                    onChange={(event) => setObservations(event.target.value)}
                  />
                </label>
              </>
            ) : (
              <>
                {!data.batch && (
                  <p role="alert">No hay un lote de pago disponible.</p>
                )}

                {data.batch?.payments.map((payment) => {
                  const required = payment.requiresReference;

                  return (
                    <section className="pp-payment" key={payment.id}>
                      <div className="pp-line">
                        <strong>{payment.paymentMethodName}</strong>

                        <strong>{cashMoney(payment.amount, "COP")}</strong>
                      </div>

                      {required && (
                        <TextField
                          label="Referencia de devolución"
                          required
                          disabled={frozen}
                          maxLength={120}
                          value={references[payment.id] ?? ""}
                          onChange={(event) =>
                            setReferences((current) => ({
                              ...current,
                              [payment.id]: event.target.value,
                            }))
                          }
                        />
                      )}

                      <TextField
                        label="Observaciones (opcional)"
                        disabled={frozen}
                        maxLength={500}
                        value={refundNotes[payment.id] ?? ""}
                        onChange={(event) =>
                          setRefundNotes((current) => ({
                            ...current,
                            [payment.id]: event.target.value,
                          }))
                        }
                      />
                    </section>
                  );
                })}

                <label className="sales-label">
                  Motivo general *
                  <textarea
                    rows={2}
                    required
                    minLength={5}
                    maxLength={500}
                    disabled={frozen}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </label>

                <label className="pp-check">
                  <input
                    type="checkbox"
                    disabled={frozen}
                    checked={confirmedRefund}
                    onChange={(event) =>
                      setConfirmedRefund(event.target.checked)
                    }
                  />

                  <span>
                    He verificado los medios y valores que serán devueltos.
                  </span>
                </label>
              </>
            )}
          </>
        )}

        {error && (
          <p className="pp-error" role="alert">
            {error}
          </p>
        )}

        {intent && !resource.busy && (
          <p role="status">
            {coordinatedPay
              ? "No pudimos verificar el resultado del intento anterior. Consulta el pago; si reintentas, conservaremos la misma solicitud para evitar duplicados."
              : "Hay una operación por verificar. Conservamos sus datos para evitar duplicados."}
          </p>
        )}
      </div>

      <footer className="pp-footer">
        {mode === "pay" && data && (
          <dl className="pp-summary" aria-live="polite">
            <div>
              <dt>Total distribuido</dt>
              <dd>{cashMoney(preview.paid, "COP")}</dd>
            </div>

            <div>
              <dt>
                {preview.remaining < 0n ? "Exceso aplicado" : "Saldo pendiente"}
              </dt>

              <dd>
                {cashMoney(
                  preview.remaining < 0n
                    ? -preview.remaining
                    : preview.remaining,
                  "COP",
                )}
              </dd>
            </div>

            <div>
              <dt>Cambio</dt>
              <dd>{cashMoney(preview.change, "COP")}</dd>
            </div>
          </dl>
        )}

        {coordinatedPay && (
          <KitchenPrintChoice
            {...kitchenChoice}
            checked={
              intent
                ? (intent.body as { printKitchen?: boolean }).printKitchen !==
                  false
                : kitchenChoice.checked
            }
            disabled={frozen || !!intent}
          />
        )}
        {coordinatedPay && (
          <ReceiptPrintChoice
            checked={printReceipt}
            onChange={setPrintReceipt}
            disabled={frozen || !!intent}
          />
        )}
        <div className="sales-form-actions">
          <Button
            variant="secondary"
            disabled={coordinatedPay ? resource.busy : frozen}
            onClick={onClose}
          >
            {mode === "pay" ? "Cancelar" : "Volver"}
          </Button>

          {intent && (
            <Button
              variant="secondary"
              disabled={resource.busy}
              onClick={() => void check()}
            >
              Consultar resultado
            </Button>
          )}
          {coordinatedPay && canCorrect && (
            <Button
              variant="secondary"
              disabled={resource.busy}
              onClick={() => {
                if (lock.current) return;
                lock.current = true;
                void resource.paymentOperation(async () => {
                  try {
                    await discardRejectedAdvance(advanceContext);
                    setIntent(null);
                    setCanCorrect(false);
                    setError("");
                    return "La solicitud fue rechazada sin registrar el pago. Puedes corregir sus datos.";
                  } catch (cause) {
                    setError(
                      cause instanceof Error
                        ? cause.message
                        : "No se pudo verificar el rechazo.",
                    );
                    return "Consulta el estado antes de cambiar datos del pago.";
                  } finally {
                    lock.current = false;
                  }
                });
              }}
            >
              Corregir datos del pago
            </Button>
          )}

          <Button
            variant={mode === "refund" ? "danger" : "primary"}
            loading={resource.busy}
            disabled={
              !!journalError ||
              !data ||
              !order.total ||
              (pickupPay &&
                !intent &&
                (result.loading ||
                  !!result.error ||
                  !cashSessionId ||
                  !preview.valid ||
                  order.status !== "OPEN" ||
                  order.paymentStatus !== "PENDING")) ||
              (mode === "refund" && (!!intent || !confirmedRefund))
            }
            onClick={() => void submit()}
          >
            {intent
              ? coordinatedPay
                ? "Reintentar solicitud"
                : "Reintentar el mismo pago"
              : mode === "pay"
                ? coordinatedPay && !printReceipt
                  ? "Confirmar pago sin imprimir recibo"
                  : "Confirmar pago"
                : "Devolver pago completo"}
          </Button>
        </div>
      </footer>
    </BottomSheet>
  );
}
