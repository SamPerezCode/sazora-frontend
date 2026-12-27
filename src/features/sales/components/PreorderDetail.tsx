import { useCallback, useState } from "react";
import {
  ArrowLeft,
  Eye,
  MessageCircle,
  Info,
  LockKeyhole,
  Undo2,
  TriangleAlert,
} from "lucide-react";
import { PreorderProducts } from "./PreorderProducts";
import { useAppShell } from "../../../app/layout/shell-context";
import { BottomSheet } from "../../../components/layout/BottomSheet";
import { Button } from "../../../components/ui/Button";
import { buildWhatsAppUrl } from "../../../lib/whatsapp";

import { QuickSaleActions } from "./QuickSaleActions";
import { OrderRelations } from "./OrderRelations";
import { hasPermission } from "../../auth/utils/permissions";
import { cashDate, cashMoney } from "../../cash/utils/cash-format";
import { useCashResource } from "../../cash/hooks/useCashResource";
import { OrderPrintPanel } from "../../kitchen-flow/OrderPrintPanel";
import { preciseOrderMoney } from "../schemas/sales.schema";
import { QuickSaleCompletedSummary } from "./QuickSaleCompletedSummary";
import { PickupSaleFinalizeButton } from "./PickupSaleFinalizeButton";
import { SuccessToast } from "../../../components/ui/SuccessToast";
import { OrderDeliveryActions } from "./deliveries/OrderDeliveryActions";

import { PublicRequestNotes } from "./public-orders/PublicRequestNotes";
import {
  quickSaleHasPayableTotal,
  quickSalePaymentPermissionIssue,
} from "../services/quick-sale-payment-gate";

import { cents, money, type Order } from "../schemas/sales.schema";

import type { SalesResource } from "../hooks/useSales";
import type { SalesScope } from "../services/sales.service";

import { getOrderKitchenHistory } from "../services/sales-history.service";

import {
  readPreorderPayment,
  type PreorderPaymentBatch,
} from "../services/preorder-payments.service";

import { CHANNELS, canEditPreorder } from "../utils/preorders";

import { PaymentBadge } from "./PreorderList";
import { PreorderPaymentDialog } from "./PreorderPaymentDialog";
import { PreorderPaymentDetailDialog } from "./PreorderPaymentDetailDialog";

import { PrebillButton } from "./PrebillButton";
import { AdvancePaymentStatus } from "./AdvancePaymentStatus";
import { isPublicPrintOrder } from "../../printing/services/print-order-policy";

const STATES = {
  OPEN: "Abierta · sin enviar",
  CONFIRMED: "Confirmada · en cocina",
  DELIVERED: "Entregada · pendiente de cierre",
  CLOSED: "Cerrada",
  CANCELLED: "Cancelada",
};

const PREPARATION = {
  PENDING: "Pendiente",
  PREPARING: "En preparación",
  IN_PREPARATION: "En preparación",
  READY: "Listo",
  DELIVERED: "Entregado",
  CANCELLED: "Cancelado",
};

export function PreorderDetail({
  order,
  resource,
  scope,
  onEdit,
  onClose,
  quick,
}: {
  order: Order;
  resource: SalesResource;
  scope: SalesScope;
  onEdit: () => void;
  onClose: () => void;
  quick?: {
    autoPay: boolean;
    cashSessionId: string;
    onPaymentClose: () => void;
    onNew: () => void;
  };
}) {
  const { session, settings } = useAppShell();

  const [paymentMode, setPaymentMode] = useState<
    "pay" | "refund" | null
  >(() =>
    quick?.autoPay &&
    quickSaleHasPayableTotal(order) &&
    !quickSalePaymentPermissionIssue(session) &&
    order.status === "OPEN" &&
    order.paymentStatus === "PENDING" &&
    hasPermission(session, "orders.payments.manage")
      ? "pay"
      : null
  );

  const [saleToast, setSaleToast] = useState(false);

  const closeSaleToast = useCallback(() => {
    setSaleToast(false);
  }, []);

  const [paymentDetail, setPaymentDetail] =
    useState<PreorderPaymentBatch | null>(null);

  const [confirmation, setConfirmation] = useState<
    "cancel" | "deliver" | null
  >(null);

  const [quickActionsTarget, setQuickActionsTarget] =
    useState<HTMLDivElement | null>(null);

  const [deliveryChecked, setDeliveryChecked] = useState(false);

  const [reason, setReason] = useState("");
  const [actionError, setActionError] = useState("");

  const canManage = hasPermission(session, "orders.manage");

  const canReadKitchen = hasPermission(session, "orders.read");
  const canReadPayment = hasPermission(
    session,
    "orders.payments.read"
  );

  const canPay = hasPermission(session, "orders.payments.manage");

  const canRefund =
    hasPermission(session, "orders.payments.refund") &&
    canReadPayment;

  const canCancel = hasPermission(session, "orders.cancel");

  const zone = settings.data?.timezone ?? "America/Bogota";

  const load = useCallback(
    async (signal: AbortSignal) => {
      const [payment, history] = await Promise.allSettled([
        canReadPayment &&
        order.paymentStatus &&
        order.paymentStatus !== "PENDING"
          ? readPreorderPayment(session, order.id, signal)
          : Promise.resolve(null),

        order.status !== "OPEN" && canReadKitchen
          ? getOrderKitchenHistory(
              session.accessToken,
              scope,
              order.id,
              signal
            )
          : Promise.resolve(null),
      ]);

      const message = (result: PromiseRejectedResult) =>
        result.reason instanceof Error
          ? result.reason.message
          : "No fue posible consultar.";

      return {
        payment:
          payment.status === "fulfilled" ? payment.value : null,

        paymentError:
          payment.status === "rejected" ? message(payment) : "",

        history:
          history.status === "fulfilled" ? history.value : null,

        historyError:
          history.status === "rejected" ? message(history) : "",
      };
    },
    [session, scope, order, canReadPayment, canReadKitchen]
  );

  const related = useCashResource(load, {
    keepPreviousData: true,
    scopeKey: JSON.stringify([
      session.business.id,
      session.membership.id,
      [...session.authorization.permissions].sort(),
      session.authorization.locationAccess,
      scope.businessId,
      scope.location.id,
      order.id,
      canReadPayment,
      canReadKitchen,
    ]),
  });
  const batch = related.data?.payment;
  const history = related.data?.history;

  const terminal =
    order.status === "CLOSED" ||
    order.status === "CANCELLED" ||
    order.paymentStatus === "CONSUMED";

  const pendingPayment = canEditPreorder(order);
  const pickupDetail = order.serviceType === "TAKEAWAY" && !quick;

  const deliveryDetail = order.serviceType === "DELIVERY" && !quick;

  const compact = !!quick || pickupDetail || deliveryDetail;

  const editable = pendingPayment && canManage;

  const verified = order.paymentStatus === "VERIFIED";
  const refunded = order.paymentStatus === "REFUNDED";

  const pending = Object.values(
    resource.drafts[order.id] ?? {}
  ).reduce((sum, item) => sum + item.quantity, 0);

  const blocked =
    resource.busy ||
    resource.loading ||
    resource.uncertain ||
    !!resource.error ||
    resource.accessLost;

  const cancelling = !!resource.cancellationIds[order.id];

  const hasDelivered =
    !!resource.deliveredIds[order.id] ||
    !!history?.tickets.some((ticket) =>
      ticket.items.some(
        (item) => item.preparationStatus === "DELIVERED"
      )
    );

  const cancellable =
    !terminal &&
    canCancel &&
    (pendingPayment ||
      (refunded &&
        (order.status === "OPEN" ||
          (order.status === "CONFIRMED" &&
            !!history &&
            !hasDelivered))));

  const refundable =
    !terminal &&
    verified &&
    canRefund &&
    (order.status === "OPEN" ||
      (deliveryDetail && order.status === "CONFIRMED") ||
      (!!quick &&
        order.status === "CONFIRMED" &&
        !!history &&
        !hasDelivered));

  const printable =
    !terminal &&
    (order.status === "CONFIRMED" || order.status === "DELIVERED");

  const directDelivery =
    order.serviceType === "TAKEAWAY" &&
    !terminal &&
    canManage &&
    verified &&
    order.status === "CONFIRMED" &&
    order.kitchenWorkflowMode === "PRINT_ONLY";

  const items = terminal
    ? order.items
    : order.items.filter((item) => item.status === "ACTIVE");

  const whatsapp = buildWhatsAppUrl(
    order.customerPhone,
    "Hola, te contactamos sobre tu pedido #" + order.id + "."
  );

  function update() {
    resource.clearNotice();
    resource.retry();
    related.reload();
  }

  async function submitConfirmation() {
    if (blocked) return;

    setActionError("");

    if (confirmation === "deliver") {
      if (!directDelivery || (pickupDetail && !deliveryChecked))
        return;

      let deliveryError = "";

      const ok = await resource.deliver((message) => {
        deliveryError = message;
      });

      if (ok) {
        setConfirmation(null);
      } else {
        setActionError(
          deliveryError
            ? deliveryError +
                ". Consulta el estado del pedido antes de volver a intentar la entrega."
            : "No se pudo confirmar la entrega. Consulta el estado del pedido antes de volver a intentarlo."
        );
      }

      return;
    }

    if (
      !cancellable ||
      cancelling ||
      (order.status !== "OPEN" && order.status !== "CONFIRMED")
    ) {
      return;
    }

    const clean = reason.trim();

    if (clean.length < 3 || clean.length > 500) {
      setActionError(
        "El motivo debe contener entre 3 y 500 caracteres."
      );
      return;
    }

    const result = await resource.cancelOrder(
      order.id,
      clean,
      order.status
    );

    if (result.ok) {
      setConfirmation(null);
      onClose();
    } else {
      setActionError(
        result.reason ??
          result.message ??
          "Revisa el estado actualizado antes de reintentar."
      );
    }
  }

  return (
    <>
      <div className="preorder-content">
        {saleToast && (
          <SuccessToast
            message="Venta finalizada"
            onClose={closeSaleToast}
          />
        )}

        {(pickupDetail || deliveryDetail) &&
          order.status === "CLOSED" && (
            <QuickSaleCompletedSummary
              order={order}
              scope={scope}
              pickup
            />
          )}
        {quick && order.status === "CLOSED" && (
          <QuickSaleCompletedSummary order={order} scope={scope} />
        )}
        <p className="sales-price-note">
          {order.location.name}
          {" · "}
          {order.serviceType === "DELIVERY"
            ? "A domicilio"
            : "Para recoger en sitio"}
          {" · "}
          {STATES[order.status]}
        </p>

        <PaymentBadge status={order.paymentStatus} />

        {pendingPayment && (
          <p className="preorder-banner">
            {compact && <Info size={17} aria-hidden="true" />}
            {quick
              ? "Verifica el pago antes de entregar o enviar a preparación."
              : "Esta orden debe pagarse antes de enviarse a cocina."}{" "}
          </p>
        )}

        {verified && order.status === "OPEN" && (
          <p className="preorder-banner" data-warning>
            {compact && <LockKeyhole size={17} aria-hidden="true" />}
            La orden está bloqueada porque el pago ya fue verificado.
            Para cancelarla debes devolver primero el pago.
          </p>
        )}

        {refunded && (
          <p className="preorder-banner" data-danger>
            {compact && (
              <TriangleAlert size={17} aria-hidden="true" />
            )}

            {order.status === "CANCELLED"
              ? "El pago fue devuelto y la orden está cancelada."
              : "Pago devuelto · Pendiente de cancelar. El pago fue devuelto. La orden ya no puede editarse ni enviarse a cocina; solo puede cancelarse completamente."}
          </p>
        )}
        {order.status === "CONFIRMED" && !refunded && (
          <p className="preorder-banner">
            {quick
              ? "Orden confirmada. El pago sigue verificado."
              : deliveryDetail &&
                  order.kitchenWorkflowMode === "PRINT_ONLY"
                ? "Orden confirmada · Preparación con comandas impresas."
                : "Orden confirmada y enviada a cocina."}
          </p>
        )}

        {order.status === "DELIVERED" && (
          <p className="preorder-banner">
            Orden entregada. Conserva el pago anticipado registrado;
            no requiere un nuevo cobro.
          </p>
        )}

        {terminal && !(compact && order.status === "CLOSED") && (
          <p className="preorder-banner">
            Consulta histórica. Esta orden no admite nuevas
            operaciones desde este detalle.
          </p>
        )}

        {resource.notice && <p role="status">{resource.notice}</p>}
        {!quick && <AdvancePaymentStatus order={order} scope={scope} onChanged={update}
          legacyConfirm={order.status === "OPEN" && verified && canManage ? (
            <Button disabled={blocked || pending > 0 || cancelling} loading={resource.sending}
              onClick={() => void resource.retryConfirmation()}>Confirmar y enviar a cocina</Button>
          ) : null} />}

        {resource.error && <p role="alert">{resource.error}</p>}

        {resource.uncertain && (
          <div role="alert">
            <p>Hay una operación pendiente de verificar.</p>

            <Button
              variant="secondary"
              disabled={resource.busy}
              onClick={() => void resource.reconcile()}
            >
              Verificar operación
            </Button>

            {resource.uncertainAdditions && (
              <div className="sales-form-actions">
                <Button
                  disabled={resource.busy}
                  onClick={() => void resource.reconcile("applied")}
                >
                  Las adiciones ya aparecen
                </Button>

                <Button
                  disabled={resource.busy}
                  onClick={() =>
                    void resource.reconcile("not-applied")
                  }
                >
                  Las adiciones no se guardaron
                </Button>
              </div>
            )}
          </div>
        )}

        {pickupDetail && order.sourceChannel === "PUBLIC_MENU" && (
          <div
            className="pickup-order-relations"
            inert={resource.busy || undefined}
          >
            <OrderRelations order={order} />
          </div>
        )}

        <details
          className="quick-disclosure"
          open={!quick || compact}
        >
          <summary>
            Cliente y notas ·{" "}
            {order.customerName?.trim() || "Cliente ocasional"}
          </summary>
          <section className="preorder-customer">
            <small>CLIENTE</small>

            <strong>
              {order.customerName?.trim() || "Cliente ocasional"}
            </strong>

            {order.customerPhone && <p>{order.customerPhone}</p>}

            {order.customerEmail && <p>{order.customerEmail}</p>}

            <small>
              Origen:{" "}
              {order.sourceChannel
                ? CHANNELS[order.sourceChannel]
                : "No informado"}
            </small>

            {order.notes &&
              (deliveryDetail ? (
                <div className="delivery-customer-notes">
                  <PublicRequestNotes notes={order.notes} delivery />
                </div>
              ) : (
                <p>{order.notes}</p>
              ))}
            {whatsapp && !terminal && (
              <a
                className="preorder-contact"
                href={whatsapp}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle size={16} aria-hidden="true" />
                Contactar por WhatsApp
              </a>
            )}
          </section>
        </details>

        <PreorderProducts
          order={order}
          items={items}
          resource={resource}
          editable={editable}
          blocked={blocked}
          compact={compact}
          onEdit={onEdit}
        />

        <details
          className="quick-disclosure"
          open={!quick || compact}
        >
          <summary>Ver desglose de impuestos</summary>

          <dl className="preorder-totals">
            <div>
              <dt>Subtotal</dt>
              <dd>
                {pickupDetail || deliveryDetail
                  ? cashMoney(order.netSubtotal ?? null, "COP")
                  : quick
                    ? order.netSubtotal
                      ? preciseOrderMoney(order.netSubtotal)
                      : "Por consultar"
                    : money(cents(order.subtotal))}
              </dd>
            </div>

            <div>
              <dt>Impuestos</dt>
              <dd>
                {pickupDetail || deliveryDetail
                  ? cashMoney(order.taxTotal ?? null, "COP")
                  : quick && order.taxTotal
                    ? preciseOrderMoney(order.taxTotal)
                    : "No desglosados"}
              </dd>
            </div>

            <div>
              <dt>Total</dt>
              <dd>
                {order.total
                  ? money(cents(order.total))
                  : "No disponible"}
              </dd>
            </div>
          </dl>
        </details>

        {pending > 0 && !terminal && (
          <p role="alert">
            Hay {pending} unidades locales sin guardar.
            {editable
              ? " Edita la orden antes de pagar."
              : " Revisa los cambios pendientes."}
          </p>
        )}

        {canReadPayment &&
          !(compact && order.status === "CLOSED") &&
          order.paymentStatus &&
          order.paymentStatus !== "PENDING" && (
            <section className="preorder-customer quick-payment-summary">
              <div className="pp-line">
                <strong>
                  {refunded
                    ? "DEVOLUCIÓN"
                    : verified
                      ? "PAGO VERIFICADO"
                      : "PAGO REGISTRADO"}
                </strong>

                <Button
                  size="sm"
                  variant="soft"
                  disabled={resource.busy || !batch}
                  onClick={() => batch && setPaymentDetail(batch)}
                >
                  <Eye size={15} aria-hidden="true" />
                  Ver detalle del pago
                </Button>
              </div>

              {related.loading && !related.data && (
                <p role="status">Consultando pago…</p>
              )}

              {related.error && <p role="alert">{related.error}</p>}

              {related.data?.paymentError && (
                <p role="alert">{related.data.paymentError}</p>
              )}

              {batch && (
                <div className="quick-payment-summary-values">
                  <p>
                    {refunded ? (
                      <>
                        Total devuelto{" "}
                        <strong>
                          {money(cents(batch.paidTotal))}
                        </strong>
                        {batch.refundedAt && (
                          <>
                            {" · "}
                            {cashDate(batch.refundedAt, zone)}
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        {batch.verifiedAt && (
                          <>
                            Verificado{" "}
                            {cashDate(batch.verifiedAt, zone)}
                            {" · "}
                          </>
                        )}
                        Total pagado{" "}
                        <strong>
                          {money(cents(batch.paidTotal))}
                        </strong>
                      </>
                    )}
                  </p>

                  <small>
                    {batch.payments
                      .map(
                        (row) =>
                          row.paymentMethodName +
                          " " +
                          money(cents(row.amount))
                      )
                      .join(" · ")}
                  </small>
                </div>
              )}

              {!related.loading &&
                !batch &&
                !related.data?.paymentError && (
                  <p>No hay un lote de pago disponible.</p>
                )}

              {related.data?.paymentError && (
                <Button
                  size="sm"
                  variant="soft"
                  onClick={related.reload}
                >
                  Reintentar consulta
                </Button>
              )}
            </section>
          )}

        {order.status !== "OPEN" &&
          !(deliveryDetail && order.status === "CONFIRMED") &&
          !(compact && order.status === "CLOSED") &&
          (!quick ||
            order.kitchenWorkflowMode === "PRINT_AND_SCREEN") && (
            <section className="preorder-customer">
              <strong>Seguimiento de preparación</strong>

              {related.loading && (
                <p role="status">Consultando preparación…</p>
              )}

              {related.data?.historyError && (
                <p role="alert">{related.data.historyError}</p>
              )}

              {history?.tickets.map((ticket) => (
                <div className="preorder-ticket" key={ticket.id}>
                  <strong>
                    {ticket.preparationAreaName}
                    {" · "}
                    {PREPARATION[ticket.status]}
                  </strong>

                  {ticket.items.map((item) => (
                    <div className="pp-line" key={item.id}>
                      <span>
                        {item.quantity} × {item.productName}
                      </span>

                      <small>
                        {PREPARATION[item.preparationStatus]}
                      </small>
                    </div>
                  ))}
                </div>
              ))}

              {history && !history.tickets.length && (
                <p>No hay comandas disponibles para esta orden.</p>
              )}

              {related.data?.historyError && (
                <Button
                  size="sm"
                  variant="soft"
                  onClick={related.reload}
                >
                  Reintentar seguimiento
                </Button>
              )}
            </section>
          )}

        {quick &&
          !pendingPayment &&
          !refunded &&
          order.status !== "CLOSED" && (
            <QuickSaleActions
              key={`${order.id}:${order.status}:${order.paymentStatus ?? ""}`}
              order={order}
              resource={resource}
              scope={scope}
              onNew={quick.onNew}
              actionsTarget={quickActionsTarget}
            />
          )}

        {printable && !(compact && order.status === "CLOSED") && (
          <OrderPrintPanel
            orderId={order.id}
            printing={resource.printing}
            disabled={blocked}
            pdfEnabled={!!quick || isPublicPrintOrder(order)}
            agentCopies={isPublicPrintOrder(order)}
            scope={scope}
          />
        )}

        {deliveryDetail && !terminal && (
          <OrderDeliveryActions
            key={order.id}
            orderId={order.id}
            disabled={
              resource.busy ||
              resource.uncertain ||
              !!resource.error ||
              resource.accessLost ||
              paymentMode !== null ||
              paymentDetail !== null ||
              confirmation !== null
            }
            onChanged={update}
          />
        )}
      </div>

      <footer className="preorder-footer">
        {quick && order.status === "CLOSED" && canManage && (
          <Button
            className="quick-back-to-menu"
            variant="secondary"
            disabled={blocked}
            onClick={quick.onNew}
          >
            <ArrowLeft size={17} aria-hidden="true" />
            Volver al menú
          </Button>
        )}
        <strong>
          <span>Total</span>{" "}
          <span>
            {order.total
              ? money(cents(order.total))
              : "por consultar"}
          </span>
        </strong>

        <div className="sales-form-actions">
          {(!compact ||
            resource.error ||
            resource.uncertain ||
            (!!quick &&
              pendingPayment &&
              !quickSaleHasPayableTotal(order))) && (
            <Button
              className="pending-refresh"
              variant="secondary"
              disabled={resource.busy}
              onClick={update}
            >
              Actualizar orden
            </Button>
          )}

          {!pickupDetail && <OrderRelations order={order} />}
          {editable && (
            <Button
              className="pending-edit"
              variant="soft"
              disabled={blocked}
              onClick={onEdit}
            >
              Editar orden
            </Button>
          )}

          {compact && pendingPayment && canManage && (
            <Button className="pending-send" variant="soft" disabled>
              <LockKeyhole size={17} aria-hidden="true" />
              Enviar a cocina
            </Button>
          )}
          {quick &&
            pendingPayment &&
            !quickSaleHasPayableTotal(order) && (
              <p role="alert">
                Falta verificar el total y el desglose de la API.
                Actualiza la orden.
              </p>
            )}

          {!!quick &&
            order.serviceType === "TAKEAWAY" &&
            pendingPayment &&
            canPay &&
            canManage &&
            hasPermission(session, "orders.read") && (
              <PrebillButton
                key={JSON.stringify([
                  session.business.id,
                  session.membership.id,
                  session.accessToken,
                  order.id,
                ])}
                className="pending-prebill"
                accessToken={session.accessToken}
                orderId={order.id}
                locationId={order.locationId}
                revision={JSON.stringify(order)}
                disabled={
                  blocked ||
                  resource.sending ||
                  resource.uncertainAdditions ||
                  resource.creationUncertain ||
                  resource.needsWriteVerification ||
                  cancelling ||
                  pending > 0 ||
                  !order.items.some(
                    (item) => item.status === "ACTIVE"
                  ) ||
                  !quickSaleHasPayableTotal(order) ||
                  paymentMode !== null ||
                  paymentDetail !== null ||
                  confirmation !== null
                }
                onClosed={resource.retry}
              />
            )}

          {pendingPayment && canPay && (
            <Button
              className="pending-pay"
              disabled={
                (!!quick &&
                  (!quickSaleHasPayableTotal(order) ||
                    !!quickSalePaymentPermissionIssue(session))) ||
                blocked ||
                pending > 0 ||
                !items.length ||
                !order.total
              }
              onClick={() => setPaymentMode("pay")}
            >
              Registrar y verificar pago
            </Button>
          )}

          {refundable && (
            <Button
              className="pending-refund"
              variant="soft"
              disabled={blocked}
              onClick={() => setPaymentMode("refund")}
            >
              <Undo2 size={17} aria-hidden="true" />
              Devolver pago anticipado
            </Button>
          )}

          {compact &&
            verified &&
            canCancel &&
            order.status === "OPEN" && (
              <Button
                className="pending-cancel"
                variant="soft"
                disabled
              >
                Cancelar orden
              </Button>
            )}


          {cancellable && (
            <Button
              className="pending-cancel"
              variant="danger"
              disabled={blocked || cancelling}
              onClick={() => {
                setReason("");
                setActionError("");
                setConfirmation("cancel");
              }}
            >
              Cancelar orden
            </Button>
          )}

          {cancelling && canCancel && (
            <Button
              variant="secondary"
              disabled={resource.busy}
              onClick={() => void resource.verifyCancellation()}
            >
              Verificar cancelación
            </Button>
          )}

          {(pickupDetail || deliveryDetail) && (
            <PickupSaleFinalizeButton
              order={order}
              scope={scope}
              disabled={
                pending > 0 ||
                (deliveryDetail
                  ? resource.busy ||
                    resource.uncertain ||
                    !!resource.error ||
                    resource.accessLost
                  : blocked)
              }
              refresh={update}
              onFinalized={() => setSaleToast(true)}
            />
          )}
          {!quick && directDelivery && (
            <Button
              disabled={blocked || pending > 0}
              onClick={() => {
                setDeliveryChecked(false);
                setConfirmation("deliver");
              }}
            >
              {pickupDetail
                ? "Registrar entrega"
                : "Marcar entregado"}
            </Button>
          )}
        </div>

        {quick &&
          !pendingPayment &&
          !refunded &&
          order.status !== "CLOSED" && (
            <div
              className="quick-footer-actions"
              ref={setQuickActionsTarget}
            />
          )}

        {refunded && order.status === "CONFIRMED" && hasDelivered && (
          <p role="alert">
            La orden tiene productos entregados y no puede cancelarse
            completamente.
          </p>
        )}
      </footer>

      {paymentMode && (
        <PreorderPaymentDialog
          key={order.id + ":" + paymentMode}
          quickSale={!!quick}
          mode={paymentMode}
          initialCashSessionId={quick?.cashSessionId}
          order={order}
          scope={scope}
          resource={resource}
          onClose={() => {
            setPaymentMode(null);
            quick?.onPaymentClose();
            related.reload();
          }}
        />
      )}

      {paymentDetail && canReadPayment && (
        <PreorderPaymentDetailDialog
          orderId={order.id}
          batch={
            batch?.id === paymentDetail.id ? batch : paymentDetail
          }
          timeZone={zone}
          busy={resource.busy}
          refundDisabled={
            blocked ||
            related.loading ||
            !!related.error ||
            !!related.data?.paymentError ||
            batch?.id !== paymentDetail.id
          }
          onClose={() => setPaymentDetail(null)}
          onRefund={
            refundable
              ? () => {
                  if (
                    blocked ||
                    related.loading ||
                    related.error ||
                    related.data?.paymentError ||
                    batch?.id !== paymentDetail.id
                  ) {
                    return;
                  }

                  setPaymentDetail(null);
                  setPaymentMode("refund");
                }
              : undefined
          }
        />
      )}

      {confirmation && (
        <BottomSheet
          id={"preorder-confirm-" + order.id}
          open
          variant="modal"
          className={
            confirmation === "cancel"
              ? "mp-dialog app-confirm-dialog order-cancel-dialog"
              : compact
                ? "mp-dialog app-confirm-dialog quick-pending-cancel"
                : "mp-dialog app-confirm-dialog"
          }
          title={
            confirmation === "cancel"
              ? "¿Cancelar la orden #" + order.id + "?"
              : "¿Marcar el pedido como entregado?"
          }
          busy={resource.busy}
          onClose={() => setConfirmation(null)}
        >
          <div className="mp-dialog-content">
            <p>
              {confirmation === "deliver"
                ? "Confirma que todos los productos de esta orden fueron entregados."
                : refunded
                  ? "El pago ya fue devuelto. La orden se cancelará completamente."
                  : "La orden no tiene pagos registrados y se cancelará completamente."}
            </p>

            {confirmation === "deliver" && pickupDetail && (
              <label className="por-check">
                <input
                  type="checkbox"
                  checked={deliveryChecked}
                  disabled={resource.busy}
                  onChange={(event) =>
                    setDeliveryChecked(event.target.checked)
                  }
                />
                El cliente recibió todos los productos del pedido.
              </label>
            )}

            {confirmation === "cancel" && (
              <label className="sales-label">
                <span>
                  Motivo de cancelación{" "}
                  <span className="cancel-required">*</span>
                </span>

                <textarea
                  value={reason}
                  rows={2}
                  minLength={3}
                  maxLength={500}
                  required
                  placeholder="Indica por qué se cancela la orden"
                  disabled={resource.busy}
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
            )}

            {actionError && (
              <p className="preorder-banner" data-danger role="alert">
                {actionError}
              </p>
            )}
            {resource.notice && (
              <p role="status">{resource.notice}</p>
            )}

            {resource.error && <p role="alert">{resource.error}</p>}

            {cancelling && (
              <Button
                disabled={resource.busy}
                onClick={() => void resource.verifyCancellation()}
              >
                Verificar cancelación
              </Button>
            )}

            <div
              className="sales-form-actions"
              inert={resource.busy || undefined}
            >
              <Button
                variant="secondary"
                disabled={resource.busy}
                onClick={() => setConfirmation(null)}
              >
                Volver
              </Button>

              <Button
                variant={
                  confirmation === "cancel" ? "danger" : "primary"
                }
                loading={resource.busy}
                disabled={
                  blocked ||
                  (confirmation === "cancel"
                    ? !cancellable ||
                      cancelling ||
                      reason.trim().length < 3
                    : !directDelivery ||
                      (pickupDetail && !deliveryChecked))
                }
                onClick={() => void submitConfirmation()}
              >
                {confirmation === "cancel"
                  ? "Cancelar orden"
                  : "Confirmar entrega"}
              </Button>
            </div>
          </div>
        </BottomSheet>
      )}
    </>
  );
}
