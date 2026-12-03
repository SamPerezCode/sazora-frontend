import { useId } from "react";
import { Undo2 } from "lucide-react";

import { useAppShell } from "../../../app/layout/shell-context";
import { BottomSheet } from "../../../components/layout/BottomSheet";
import { Button } from "../../../components/ui/Button";
import { cashDate, cashMoney } from "../../cash/utils/cash-format";

import type { PreorderPaymentBatch } from "../services/preorder-payments.service";
import { PaymentBadge } from "./PreorderList";

export function PreorderPaymentDetailDialog({
  orderId,
  batch,
  timeZone,
  busy,
  onClose,
  onRefund,
  refundDisabled = false,
}: {
  orderId: string;
  batch: PreorderPaymentBatch;
  timeZone: string;
  busy: boolean;
  onClose: () => void;
  onRefund?: () => void;
  refundDisabled?: boolean;
}) {
  const id = useId();
  const { session } = useAppShell();

  const responsible = batch.verifiedByMembershipId
    ? batch.verifiedByMembershipId === session.membership.id
      ? session.user.fullName
      : "Membresía #" + batch.verifiedByMembershipId
    : "No informado";

  const observations = Array.from(
    new Set(
      batch.payments
        .map((payment) => payment.notes?.trim() ?? "")
        .filter(Boolean)
    )
  ).join(" · ");

  return (
    <BottomSheet
      id={id}
      open
      variant="modal"
      className="preorder-dialog pp-detail-dialog pp-payment-detail pp-receipt-detail"
      title="Detalle del pago"
      headingContent={
        <div className="pp-receipt-heading">
          <p>Orden #{orderId}</p>
          <PaymentBadge status={batch.status} showIcon />
        </div>
      }
      busy={busy}
      onClose={onClose}
    >
      <div className="pp-content">
        <dl className="pp-facts">
          <div>
            <dt>Verificado</dt>
            <dd>{cashDate(batch.verifiedAt, timeZone)}</dd>
          </div>

          <div>
            <dt>Responsable</dt>
            <dd>{responsible}</dd>
          </div>

          <div>
            <dt>Total pagado</dt>
            <dd>
              <strong>{cashMoney(batch.paidTotal, "COP")}</strong>
            </dd>
          </div>

          <div>
            <dt>Cambio entregado</dt>
            <dd>{cashMoney(batch.changeTotal, "COP")}</dd>
          </div>
        </dl>

        {batch.status === "REFUNDED" && (
          <p className="preorder-banner" data-danger>
            Este pago fue devuelto. Los valores siguientes
            corresponden al pago original.
          </p>
        )}

        <div className="pp-receipt-methods">
          {batch.payments.map((payment) => (
            <section className="pp-payment" key={payment.id}>
              <div className="pp-line">
                <strong>{payment.paymentMethodName}</strong>

                <strong>{cashMoney(payment.amount, "COP")}</strong>
              </div>

              {payment.paymentType === "CASH" &&
                payment.tenderedAmount !== null && (
                  <small>
                    Recibido:{" "}
                    {cashMoney(payment.tenderedAmount, "COP")}
                  </small>
                )}

              {payment.reference && (
                <small>Referencia: {payment.reference}</small>
              )}
            </section>
          ))}
        </div>

        <p className="pp-receipt-observations">
          Observaciones: {observations || "Sin observaciones"}
        </p>
      </div>

      <footer className="pp-footer">
        <div className="sales-form-actions">
          <Button
            variant="secondary"
            disabled={busy}
            onClick={onClose}
          >
            Cerrar
          </Button>

          {onRefund && batch.status === "VERIFIED" && (
            <Button
              variant="danger"
              disabled={busy || refundDisabled}
              onClick={onRefund}
            >
              <Undo2 size={17} aria-hidden="true" />
              Devolver pago
            </Button>
          )}
        </div>
      </footer>
    </BottomSheet>
  );
}
