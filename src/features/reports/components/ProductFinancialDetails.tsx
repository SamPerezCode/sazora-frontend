import type { ProductSalesRow } from "../schemas/reports.schema";
import { number } from "../utils/reports.format";
import { salesAmount } from "../utils/product-sales";

export function ProductFinancialDetails({
  row,
  currency,
}: {
  row: ProductSalesRow;
  currency: string;
}) {
  const money = (value: string | null) =>
    value === null
      ? "Sin datos de costo"
      : salesAmount(value, currency);
  return (
    <details className="rp-product-financials">
      <summary>Rentabilidad y desglose</summary>
      <dl>
        <div>
          <dt>Sin impuestos</dt>
          <dd>{money(row.netSalesBeforeRefunds)}</dd>
        </div>
        <div>
          <dt>Descuentos sin impuestos</dt>
          <dd>{money(row.discountTotal)}</dd>
        </div>
        <div>
          <dt>Impuestos</dt>
          <dd>{money(row.taxTotal)}</dd>
        </div>
        <div>
          <dt>Devoluciones sin impuestos</dt>
          <dd>{money(row.refundedNetAmount)}</dd>
        </div>
        <div>
          <dt>Venta efectiva sin impuestos</dt>
          <dd>{money(row.effectiveNetSales)}</dd>
        </div>
        <div>
          <dt>Costo de productos vendidos</dt>
          <dd>{money(row.costOfGoodsSold)}</dd>
        </div>
        <div>
          <dt>Utilidad bruta</dt>
          <dd>{money(row.grossProfit)}</dd>
        </div>
        <div>
          <dt>Margen bruto</dt>
          <dd>
            {row.grossMarginPercentage === null
              ? "Sin datos de costo"
              : row.grossMarginPercentage.replace(".", ",") + " %"}
          </dd>
        </div>
      </dl>
      {row.unknownCostLineCount > 0 && (
        <p>
          {number(row.unknownCostLineCount)} líneas con costo
          desconocido.
        </p>
      )}
    </details>
  );
}
