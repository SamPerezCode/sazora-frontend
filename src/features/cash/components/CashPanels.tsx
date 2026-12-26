import { cashActivityRows } from "../utils/cash-activity";
import { cashSum } from "../utils/cash-count";
import type { CashPaymentActivity } from "../schemas/cash.schema";
import type {
  CashMovement,
  CashSession,
  Reconciliation,
} from "../schemas/cash.schema";

import { cashDate, cashMoney } from "../utils/cash-format";

export function CashTotals({
  rows,
  currency,
}: {
  rows: ReadonlyArray<readonly [string, string | null]>;
  currency: string;
}) {
  return (
    <dl className="cash-totals">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{cashMoney(value, currency)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function CashBalance({ data }: { data: Reconciliation }) {
  const m = data.movements;

  return (
    <CashTotals
      currency={data.cashSession.currencyCode}
      rows={[
        ["Efectivo inicial", m.openingCashAmount],
        ["Ventas en efectivo", m.cashSaleAmount],
        ["Ingresos manuales", m.manualIncomeAmount],
        ["Retiros", m.withdrawalAmount],
        ["Gastos", m.expenseAmount],
        ["Reembolsos en efectivo", m.cashRefundAmount],
        ["Ajustes de entrada", m.adjustmentInAmount],
        ["Ajustes de salida", m.adjustmentOutAmount],
        ["Movimiento neto", m.movementNetAmount],
        ["Efectivo esperado calculado", m.calculatedExpectedCashAmount],
      ]}
    />
  );
}

export function CashSummary({
  data,
  timeZone,
}: {
  data: Reconciliation;
  timeZone: string;
}) {
  const s = data.cashSession;

  return (
    <div className="cash-stack">
      <CashPaymentMethods data={data} title="Resumen por medio de pago" />
      <div className="cash-columns">
        <CashBalance data={data} />

        <dl className="cash-metadata">
          {[
            ["Caja", s.cashRegister.name],
            ["Ubicación", s.cashRegister.location.name],
            ["Responsable", s.openedBy.fullName],
            ["Moneda", s.currencyCode],
            ["Apertura", cashDate(s.openedAt, timeZone)],
            ["Observaciones de apertura", s.openingNotes || "—"],
          ].map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

export function CashReconciliation({ data }: { data: Reconciliation }) {
  const c = data.commercial;
  const currency = data.cashSession.currencyCode;

  return (
    <div className="cash-stack">
      <p className="cash-muted">
        Solo el efectivo físico forma parte del efectivo esperado. Los demás
        medios se concilian por separado.
      </p>

      <div className="cash-columns">
        <section>
          <h3>Movimientos de efectivo</h3>
          <CashBalance data={data} />
        </section>

        <section>
          <h3>Actividad comercial</h3>

          <p>
            {c.grossSaleCount} ventas · {c.voidedSaleCount} anuladas ·{" "}
            {c.refundCount} devoluciones
          </p>

          <CashTotals
            currency={currency}
            rows={[
              ["Venta bruta", c.grossSaleAmount],
              ["Valor anulado", c.voidedSaleAmount],
              ["Valor devuelto", c.refundedAmount],
              ["Actividad comercial neta", c.netCommercialAmount],
            ]}
          />
        </section>
      </div>

      <CashPaymentMethods data={data} title="Conciliación por medio de pago" />
    </div>
  );
}

export function CashMovements({
  rows,
  currency,
  timeZone,
  payments = [],
}: {
  payments?: CashPaymentActivity[];
  rows: CashMovement[];
  currency: string;
  timeZone: string;
}) {
  return (
    <div>
      {!cashActivityRows(rows, payments).length && (
        <p>No hay movimientos en este turno.</p>
      )}

      {cashActivityRows(rows, payments).map((row) => (
        <article className="cash-movement" key={row.key}>
          <div>
            <strong>
              {row.label} · {row.paymentMethodName}
            </strong>
            <p>{row.reason}</p>

            <small>
              {row.recordedBy.fullName} · {cashDate(row.occurredAt, timeZone)}
            </small>

            {row.reference && <p>Referencia: {row.reference}</p>}

            {row.sourceType && (
              <p>
                {row.sourceType} · #{row.sourceId ?? "—"}
              </p>
            )}

            <small className="cash-badge">
              {row.automatic
                ? "Automático · Solo lectura"
                : "Manual · Solo lectura"}
              {row.originalPayment &&
                " · Devolución vinculada al turno del anticipo original"}
            </small>
          </div>

          <strong
            className={
              row.direction === "IN" ? "cash-positive" : "cash-negative"
            }
          >
            {row.direction === "IN" ? "+" : "−"}
            {cashMoney(row.amount, currency)}
          </strong>
        </article>
      ))}
    </div>
  );
}

export function CashCount({
  session: s,
  timeZone,
}: {
  session: CashSession;
  timeZone: string;
}) {
  if (s.status !== "CLOSED") {
    return <p>El arqueo definitivo estará disponible al cerrar el turno.</p>;
  }

  return (
    <div className="cash-columns">
      <CashTotals
        currency={s.currencyCode}
        rows={[
          ["Efectivo esperado al cerrar", s.expectedCashAmount],
          ["Efectivo contado", s.countedCashAmount],
          ["Diferencia", s.differenceAmount],
        ]}
      />

      <dl className="cash-metadata">
        <div>
          <dt>Cerrado por</dt>
          <dd>{s.closedBy?.fullName ?? "—"}</dd>
        </div>
        <div>
          <dt>Cierre</dt>
          <dd>{cashDate(s.closedAt, timeZone)}</dd>
        </div>
        <div>
          <dt>Observaciones</dt>
          <dd>{s.closingNotes || "—"}</dd>
        </div>
      </dl>
    </div>
  );
}

export function CashPaymentMethods({
  data,
  title = "Entradas y salidas por medio de pago",
  onlyOther = false,
}: {
  data: Reconciliation;
  title?: string;
  onlyOther?: boolean;
}) {
  const payments = data.paymentMethods.filter(
    (p) => !onlyOther || p.paymentType !== "CASH",
  );
  const currency = data.cashSession.currencyCode;
  return (
    <section className="cash-stack cash-payment-methods">
      <h3>{title}</h3>
      <div className="cash-table-wrap">
        <table className="cash-table">
          <thead>
            <tr>
              {[
                "Medio",
                "Entradas recibidas",
                "Anulaciones",
                "Devoluciones",
                "Neto esperado del turno",
              ].map((h) => (
                <th key={h} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {payments.map((p) => (
              <tr
                key={
                  p.paymentMethodCode +
                  "|" +
                  p.paymentType +
                  "|" +
                  p.paymentMethodName
                }
              >
                <th scope="row">{p.paymentMethodName}</th>
                {[
                  p.receivedAmount,
                  p.voidedAmount,
                  p.refundedAmount,
                  p.netAmount,
                ].map((v, i) => (
                  <td key={i}>{cashMoney(v, currency)}</td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">
                Total {onlyOther ? "otros medios" : "cobrado"}
              </th>
              {(
                [
                  "receivedAmount",
                  "voidedAmount",
                  "refundedAmount",
                  "netAmount",
                ] as const
              ).map((k) => (
                <td key={k}>
                  {cashMoney(cashSum(...payments.map((p) => p[k])), currency)}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      {!payments.length && <p>No hay pagos registrados en estos medios.</p>}
      <small className="cash-muted">
        El neto corresponde a cobros menos anulaciones y devoluciones. La base
        inicial y los movimientos manuales se incluyen únicamente en el efectivo
        esperado.
      </small>
      {data.paymentActivity.some(
        (p) => p.sessionAttribution === "ORIGINAL_PAYMENT",
      ) && (
        <small className="cash-muted">
          Las devoluciones de anticipos sin turno de reembolso asignado se
          muestran vinculadas al turno del pago original.
        </small>
      )}
    </section>
  );
}
