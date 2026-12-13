import { useState } from "react";
import { Eye } from "lucide-react";
import { SelectField } from "../../../components/forms/SelectField";
import { Button } from "../../../components/ui/Button";
import type { AuthSession } from "../../auth/types/auth.types";
import type {
  ProductSalesRow,
  SalesFilters,
  SalesReportResponse,
} from "../schemas/reports.schema";
import { number } from "../utils/reports.format";
import { salesAmount } from "../utils/product-sales";
import type { OrderSelection } from "./ReportViews";
import { DataTable, Empty, Pager, Panel } from "./ReportUI";
import { SalesProductDetail } from "./SalesProductDetail";
import { ProductFinancialDetails } from "./ProductFinancialDetails";

export function SalesProducts({
  data,
  session,
  filters,
  onPage,
  onPageSize,
  onSort,
  onOrder,
}: {
  data: SalesReportResponse;
  session: AuthSession;
  filters: SalesFilters;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
  onSort: (sort: SalesFilters["productSort"]) => void;
  onOrder: (row: OrderSelection) => void;
}) {
  const [selected, setSelected] = useState<ProductSalesRow | null>(
    null
  );
  const money = (value: string) =>
    salesAmount(value, data.business.currencyCode);
  return (
    <>
      <Panel title="Ventas por producto">
        <p className="rp-muted">
          Categorías y nombres guardados al vender. Las ventas de cada
          fila no se suman para obtener el total general.
        </p>
        <div className="rp-product-sort">
          <SelectField
            label="Orden de productos"
            value={data.analysis.filters.productSort}
            options={[
              { value: "QUANTITY", label: "Más unidades vendidas" },
              { value: "AMOUNT", label: "Mayor importe vendido" },
            ]}
            onValueChange={(value) =>
              onSort(value as SalesFilters["productSort"])
            }
          />
        </div>
        {data.analysis.products.rows.length ? (
          <DataTable
            paginate={false}
            headers={[
              "Producto",
              "Categoría",
              "U. vendidas",
              "U. devueltas",
              "U. netas",
              "Importe vendido",
              "Importe devuelto",
              "Venta efectiva",
              "Ventas",
              "Acción",
            ]}
          >
            {data.analysis.products.rows.map((row) => (
              <tr
                key={`${row.productId}:${row.categoryId ?? "none"}`}
              >
                <td>
                  <strong>{row.productName}</strong>
                  <ProductFinancialDetails
                    row={row}
                    currency={data.business.currencyCode}
                  />
                </td>
                <td>{row.categoryName ?? "Sin categoría"}</td>
                <td>{number(row.quantitySold)}</td>
                <td>{number(row.quantityRefunded)}</td>
                <td>{number(row.netQuantity)}</td>
                <td>{money(row.salesTotal)}</td>
                <td>{money(row.refundedTotal)}</td>
                <td>{money(row.effectiveTotal)}</td>
                <td>{number(row.orderCount)}</td>
                <td>
                  <Button
                    variant="soft"
                    size="sm"
                    onClick={() => setSelected(row)}
                  >
                    <Eye size={16} aria-hidden />
                    Ver detalle
                  </Button>
                </td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <Empty>No hay productos vendidos para estos filtros.</Empty>
        )}
        <Pager
          pagination={data.analysis.products.pagination}
          onPage={onPage}
          onPageSizeChange={onPageSize}
          itemLabel="productos"
        />
      </Panel>
      {selected && (
        <SalesProductDetail
          key={`${selected.productId}:${selected.categoryId}`}
          row={selected}
          session={session}
          filters={filters}
          context={data}
          onClose={() => setSelected(null)}
          onOrder={onOrder}
        />
      )}
    </>
  );
}
