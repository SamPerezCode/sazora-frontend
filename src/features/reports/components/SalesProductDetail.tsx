import { useCallback, useId, useMemo, useState } from "react";
import { Eye } from "lucide-react";
import { Alert } from "../../../components/feedback/Alert";
import { BottomSheet } from "../../../components/layout/BottomSheet";
import { Button } from "../../../components/ui/Button";
import type { AuthSession } from "../../auth/types/auth.types";
import { hasPermission } from "../../auth/utils/permissions";
import { CHANNELS } from "../../sales/utils/preorders";
import type {
  ProductSalesRow,
  SalesFilters,
  SalesReportResponse,
} from "../schemas/reports.schema";
import { getSalesReport } from "../services/reports.service";
import { useReportQuery } from "../hooks/useReportQuery";
import {
  productDetailFilters,
  salesAmount,
} from "../utils/product-sales";
import {
  dateTime,
  number,
  serviceLabels,
} from "../utils/reports.format";
import type { OrderSelection } from "./ReportViews";
import { DataTable, Empty, Metrics, Notice, Pager } from "./ReportUI";
import { ProductFinancialDetails } from "./ProductFinancialDetails";

export function SalesProductDetail({
  row,
  session,
  filters,
  context,
  onClose,
  onOrder,
}: {
  row: ProductSalesRow;
  session: AuthSession;
  filters: SalesFilters;
  context: SalesReportResponse;
  onClose: () => void;
  onOrder: (row: OrderSelection) => void;
}) {
  const id = useId();
  const [page, setPage] = useState(1),
    [pageSize, setPageSize] = useState(20);
  const locationId =
    context.scope.type === "LOCATION"
      ? context.scope.location.id
      : "";
  const selectedFilters = useMemo(
    () => productDetailFilters(filters, row),
    [filters, row]
  );
  const load = useCallback(
    (signal: AbortSignal) =>
      getSalesReport(
        session,
        locationId,
        selectedFilters,
        1,
        signal,
        1,
        {
          productPageSize: 1,
          detailPage: page,
          detailPageSize: pageSize,
        }
      ),
    [session, locationId, selectedFilters, page, pageSize]
  );
  const resource = useReportQuery(
    JSON.stringify([
      "product-detail",
      session.business.id,
      session.membership.id,
      session.accessToken,
      locationId,
      selectedFilters,
      page,
      pageSize,
    ]),
    load
  );
  const data = resource.data;
  const money = (value: string) =>
    salesAmount(value, context.business.currencyCode);
  const canOpen = hasPermission(session, "orders.read");
  return (
    <BottomSheet
      id={id}
      open
      title={row.productName}
      variant="modal"
      className="rp-product-detail"
      onClose={onClose}
    >
      <div className="rp-product-detail-body">
        <p className="rp-muted">
          {row.categoryName ?? "Sin categoría"} · {filters.from} →{" "}
          {filters.to} ·{" "}
          {context.scope.type === "LOCATION"
            ? context.scope.location.name
            : "Todas las ubicaciones autorizadas"}{" "}
          · {context.business.timezone}
        </p>
        {row.categoryId === null && (
          <Notice>
            Esta fila no tiene categoría histórica. El detalle incluye
            todas las categorías de este producto; no se limita
            exclusivamente a «Sin categoría».
          </Notice>
        )}
        {resource.loading && (
          <p role="status">Consultando ventas del producto…</p>
        )}
        {resource.error && (
          <Alert>
            {resource.error.message}
            {resource.error.status !== 401 &&
              resource.error.status !== 403 && (
                <Button variant="soft" onClick={resource.retry}>
                  Reintentar detalle
                </Button>
              )}
          </Alert>
        )}
        {data && (
          <>
            <Metrics
              items={[
                {
                  label: "Unidades vendidas",
                  value: number(data.analysis.summary.quantitySold),
                },
                {
                  label: "Unidades devueltas",
                  value: number(
                    data.analysis.summary.quantityRefunded
                  ),
                },
                {
                  label: "Unidades netas",
                  value: number(data.analysis.summary.netQuantity),
                },
                {
                  label: "Importe vendido",
                  value: money(data.analysis.summary.salesTotal),
                },
                {
                  label: "Importe devuelto",
                  value: money(data.analysis.summary.refundedTotal),
                },
                {
                  label: "Venta efectiva",
                  value: money(data.analysis.summary.effectiveTotal),
                },
              ]}
            />
            <h3>Ventas del producto</h3>
            {data.analysis.detail.rows.length ? (
              <DataTable
                paginate={false}
                headers={[
                  "Fecha de venta",
                  "Venta",
                  "Pedido",
                  "Sede",
                  "Modalidad",
                  "Canal",
                  "Categoría",
                  "U. vendidas / devueltas / netas",
                  "Importe vendido",
                  "Devolución",
                  "Venta efectiva",
                  "Acción",
                ]}
              >
                {data.analysis.detail.rows.map((line) => (
                  <tr key={line.saleItemId}>
                    <td>
                      {dateTime(line.soldAt, data.business.timezone)}
                    </td>
                    <td>#{line.saleId}</td>
                    <td>#{line.orderId}</td>
                    <td>{line.locationName}</td>
                    <td>{serviceLabels[line.serviceType]}</td>
                    <td>{CHANNELS[line.sourceChannel]}</td>
                    <td>{line.categoryName ?? "Sin categoría"}</td>
                    <td>
                      {number(line.quantitySold)} /{" "}
                      {number(line.quantityRefunded)} /{" "}
                      {number(line.netQuantity)}
                    </td>
                    <td>
                      {money(line.salesTotal)}
                      <ProductFinancialDetails
                        row={line}
                        currency={data.business.currencyCode}
                      />
                    </td>
                    <td>{money(line.refundedTotal)}</td>
                    <td>{money(line.effectiveTotal)}</td>
                    <td>
                      <Button
                        variant="soft"
                        size="sm"
                        disabled={!canOpen}
                        onClick={() => {
                          const order = data.history.sales.find(
                            (value) => value.orderId === line.orderId
                          );
                          const location = data.byLocation.find(
                            (value) =>
                              value.locationId === line.locationId
                          );
                          onOrder({
                            orderId: line.orderId,
                            locationId: line.locationId,
                            locationName: line.locationName,
                            locationCode:
                              location?.locationCode ??
                              (data.scope.type === "LOCATION"
                                ? data.scope.location.code
                                : ""),
                            serviceType: line.serviceType,
                            restaurantTableId:
                              order?.restaurantTableId ?? null,
                            restaurantTableName:
                              order?.restaurantTableName ?? null,
                            restaurantTableCode:
                              order?.restaurantTableCode ?? null,
                          });
                        }}
                      >
                        <Eye size={16} aria-hidden />
                        Abrir pedido #{line.orderId}
                      </Button>
                    </td>
                  </tr>
                ))}
              </DataTable>
            ) : (
              <Empty>
                No hay líneas de venta para este producto y alcance.
              </Empty>
            )}
            <Pager
              pagination={data.analysis.detail.pagination}
              onPage={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
              itemLabel="líneas de venta"
            />
          </>
        )}
        {!canOpen && (
          <p className="rp-muted">
            No tienes permiso para abrir el detalle de pedidos.
          </p>
        )}
        <Notice>
          El importe corresponde al producto consultado, no
          necesariamente a toda la cuenta.
        </Notice>
        <Button variant="soft" onClick={onClose}>
          Volver al informe
        </Button>
      </div>
    </BottomSheet>
  );
}
