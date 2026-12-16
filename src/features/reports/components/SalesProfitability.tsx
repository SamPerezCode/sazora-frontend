import type { SalesReportResponse } from "../schemas/reports.schema";

import { number } from "../utils/reports.format";
import { salesAmount } from "../utils/product-sales";

import { Metrics, Notice } from "./ReportUI";

interface Props {
  data: SalesReportResponse["profitability"];
  currency: string;
}

export function SalesProfitability({ data, currency }: Props) {
  const money = (value: string | null) =>
    value === null ? "Sin datos de costo" : salesAmount(value, currency);

  return (
    <section className="rp-profitability" aria-label="Resumen de rentabilidad">
      <h2>Resumen de rentabilidad</h2>

      <p className="rp-muted">
        Basado en la fecha de venta y en ventas no anuladas. Los importes de
        ventas y devoluciones se muestran sin impuestos.
      </p>

      {data.unknownCostLineCount > 0 && (
        <Notice>
          {number(data.unknownCostLineCount)}{" "}
          {data.unknownCostLineCount === 1
            ? "línea tiene costo pendiente"
            : "líneas tienen costo pendiente"}
          . Esta falta de datos impide calcular la rentabilidad completa.
        </Notice>
      )}

      <Metrics
        items={[
          {
            label: "Ventas sin impuestos antes de devoluciones",
            value: money(data.netSalesBeforeRefunds),
          },
          {
            label: "Devoluciones sin impuestos",
            value: money(data.refundedNetAmount),
          },
          {
            label: "Ventas efectivas sin impuestos",
            value: money(data.effectiveNetSales),
          },
          {
            label: "Costo de productos vendidos",
            value: money(data.costOfGoodsSold),
          },
          {
            label: "Utilidad bruta",
            value: money(data.grossProfit),
          },
          {
            label: "Margen bruto",
            value:
              data.grossMarginPercentage === null
                ? data.unknownCostLineCount
                  ? "Sin datos de costo"
                  : "Sin ventas"
                : data.grossMarginPercentage.replace(".", ",") + " %",
          },
        ]}
      />
      {data.wasteAdjustment &&
        (data.wasteAdjustment.status === "NOT_COMPARABLE" ? (
          <Notice>
            El resultado después de mermas no se puede atribuir a filtros de
            producto, categoría, modalidad, canal o vendedor. Consulta el
            periodo y la sede sin esos filtros, o abre Mermas y desperdicios.
          </Notice>
        ) : (
          <>
            <Metrics
              items={[
                {
                  label: "Mermas y desperdicios al costo",
                  value: money(data.wasteAdjustment.lossCost),
                },
                {
                  label: "Resultado después de mermas",
                  value: money(data.wasteAdjustment.profitAfterWaste),
                },
              ]}
            />
            <p className="rp-muted">
              Las mermas corresponden a los retiros registrados en el mismo
              periodo y sede. Este resultado aún no incluye otros gastos del
              negocio.
            </p>
            {data.wasteAdjustment.status === "INCOMPLETE_COSTS" && (
              <Notice>
                Faltan costos para calcular el resultado completo.
              </Notice>
            )}
          </>
        ))}
    </section>
  );
}
