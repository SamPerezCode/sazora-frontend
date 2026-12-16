import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import type { AuthSession } from "../../auth/types/auth.types";
import {
  hasGlobalLocationAccess,
  hasPermission,
  canAccessLocation,
} from "../../auth/utils/permissions";
import { ApiError, request, requestBlob } from "../../../lib/http/client";
import { Alert } from "../../../components/feedback/Alert";
import { Button } from "../../../components/ui/Button";
import { DateField } from "../../../components/forms/DateField";
import { SelectField } from "../../../components/forms/SelectField";
import { getLocations } from "../../business/services/organization.service";
import { useReportQuery } from "../hooks/useReportQuery";
import { reportQuery, reportError } from "../services/reports.service";
import { initialFilters, dateTime, number } from "../utils/reports.format";
import { salesAmount } from "../utils/product-sales";
import { saveReportFile, exportFilename } from "../utils/sales-export";
import {
  wasteReportSchema,
  wasteInputSchema,
} from "../schemas/waste-report.schema";
import {
  Panel,
  Metrics,
  Notice,
  DataTable,
  Pager,
  ReportSkeleton,
} from "./ReportUI";

export function WasteReport({
  session,
  timezone,
}: {
  session: AuthSession;
  timezone: string;
}) {
  const global = hasGlobalLocationAccess(session);
  const permission = hasPermission(session, "inventory.reports.read");
  const initial = () => ({
    ...initialFilters(timezone),
    locationId: global
      ? ""
      : (session.authorization.locationAccess.defaultLocationId ?? ""),
    inventoryItemId: "",
    reasonCode: "",
  });
  const [draft, setDraft] = useState(initial);
  const [applied, setApplied] = useState(initial);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const download = useRef<AbortController | null>(null);
  useEffect(() => () => download.current?.abort(), []);
  const loadLocations = useCallback(
    (signal: AbortSignal) =>
      getLocations(session, signal).then((rows) =>
        rows.filter(
          (l) => l.isInventoryLocation && canAccessLocation(session, l.id),
        ),
      ),
    [session],
  );
  const locations = useReportQuery(
    JSON.stringify([
      session.business.id,
      session.membership.id,
      "waste-locations",
    ]),
    loadLocations,
    permission,
  );
  const params = {
    from: applied.from,
    to: applied.to,
    locationId: applied.locationId,
    inventoryItemId: applied.inventoryItemId,
    reasonCode: applied.reasonCode,
  };
  const query = reportQuery({ ...params, page, pageSize: size });
  const load = useCallback(
    async (signal: AbortSignal) => {
      const response = await request(
        "/inventory-reports/waste" + query,
        z.object({ status: z.literal("success"), data: wasteReportSchema }),
        { accessToken: session.accessToken, signal, cache: "no-store" },
      );
      if (
        response.data.business.id !== session.business.id ||
        (applied.locationId ? response.data.scope.location?.id !== applied.locationId : response.data.scope.type !== "BUSINESS") ||
        response.data.period.from !== applied.from || response.data.period.to !== applied.to ||
        response.data.filters.inventoryItemId !== (applied.inventoryItemId || null) ||
        response.data.filters.reasonCode !== (applied.reasonCode || null)
      )
        throw new ApiError(502,"SCOPE_MISMATCH","El informe no corresponde al alcance solicitado.");
      return response.data;
    },
    [query, session.accessToken, session.business.id, applied.locationId, applied.from, applied.to, applied.inventoryItemId, applied.reasonCode],
  );
  const report = useReportQuery(
    JSON.stringify([session.business.id, session.membership.id, query]),
    load,
    permission,
  );
  const money = (value: string | null) =>
    value === null
      ? "Sin datos de costo"
      : salesAmount(value, report.data?.business.currencyCode ?? "COP");
  const reason = (code: string) =>
    report.data?.reasonOptions.find((r) => r.code === code)?.name ?? code;
  const units: Record<string, string> = {
    UNIT: "unidades",
    KILOGRAM: "kg",
    GRAM: "g",
    LITER: "L",
    MILLILITER: "mL",
  };
  async function exportExcel() {
    if (download.current || !permission) return;
    const controller = new AbortController();
    download.current = controller;
    setBusy(true);
    setError("");
    try {
      const file = await requestBlob(
        "/inventory-reports/waste/export" + reportQuery(params),
        {
          accessToken: session.accessToken,
          signal: controller.signal,
          timeoutMs: 120000,
        },
      );
      const signature = new Uint8Array(
        await file.blob.slice(0, 2).arrayBuffer(),
      );
      if (signature[0] !== 0x50 || signature[1] !== 0x4b)
        throw new Error("El servidor no devolvió un Excel válido.");
      saveReportFile(
        file.blob,
        exportFilename(
          file.contentDisposition,
          `mermas-${applied.from}-a-${applied.to}.xlsx`,
        ),
      );
    } catch (cause) {
      if (!controller.signal.aborted)
        setError(
          cause instanceof Error
            ? cause.message
            : "No pudimos descargar el informe.",
        );
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      download.current = null;
    }
  }
  if (!permission)
    return (
      <Alert>No tienes permiso para consultar mermas y desperdicios.</Alert>
    );
  return (
    <>
      <form
        className="rp-card rp-filters"
        onSubmit={(event) => {
          event.preventDefault();
          const valid = wasteInputSchema.safeParse(draft);
          if (!valid.success) {
            setError(valid.error.issues[0].message);
            return;
          }
          setApplied(draft);
          setPage(1);
          setError("");
          report.retry();
        }}
      >
        <div className="rp-filter-grid">
          <DateField
            label="Desde"
            value={draft.from}
            timeZone={timezone}
            clearable={false}
            onValueChange={(from) => setDraft({ ...draft, from })}
          />
          <DateField
            label="Hasta"
            value={draft.to}
            timeZone={timezone}
            clearable={false}
            onValueChange={(to) => setDraft({ ...draft, to })}
          />
          <SelectField
            label="Ubicación"
            value={draft.locationId}
            onValueChange={(locationId) => setDraft({ ...draft, locationId })}
            options={[
              ...(global
                ? [{ value: "", label: "Todas las ubicaciones" }]
                : []),
              ...(locations.data ?? []).map((l) => ({
                value: l.id,
                label: l.name,
              })),
            ]}
          />
          <SelectField
            label="Artículo"
            value={draft.inventoryItemId}
            onValueChange={(inventoryItemId) =>
              setDraft({ ...draft, inventoryItemId })
            }
            options={[
              { value: "", label: "Todos los artículos" },
              ...(report.data?.byItem ?? []).map((i) => ({
                value: i.inventoryItemId,
                label: i.inventoryItemName,
              })),
            ]}
            searchable
          />
          <SelectField
            label="Motivo"
            value={draft.reasonCode}
            onValueChange={(reasonCode) => setDraft({ ...draft, reasonCode })}
            options={[
              { value: "", label: "Todos los motivos" },
              ...(report.data?.reasonOptions ?? []).map((r) => ({
                value: r.code,
                label: r.name,
              })),
            ]}
          />
        </div>
        <div className="rp-actions">
          <Button
            type="button"
            variant="soft"
            onClick={() => {
              const next = initial();
              setDraft(next);
              setApplied(next);
              setPage(1);
              setError("");
            }}
          >
            Limpiar
          </Button>
          <Button type="submit">Aplicar filtros</Button>
          <Button
            type="button"
            variant="soft"
            disabled={busy || report.loading || !report.data}
            onClick={() => void exportExcel()}
          >
            {busy ? "Preparando Excel…" : "Descargar Excel"}
          </Button>
        </div>
      </form>
      {error && <Alert>{error}</Alert>}
      {locations.error && (
        <Alert>
          {reportError(locations.error)}
          <Button variant="soft" onClick={locations.retry}>
            Reintentar ubicaciones
          </Button>
        </Alert>
      )}
      {report.loading && <ReportSkeleton />}
      {report.error && (
        <Alert>
          {reportError(report.error)}
          <Button variant="soft" onClick={report.retry}>
            Reintentar
          </Button>
        </Alert>
      )}
      {report.data && (
        <>
          <Notice>
            Periodo según fecha del retiro. La pérdida se calcula al costo
            guardado en el movimiento. Las cantidades se presentan por unidad de
            medida.
          </Notice>
          <Metrics
            items={[
              {
                label: "Pérdida por mermas",
                value: money(report.data.summary.lossCost),
              },
              {
                label: "Pérdida conocida",
                value: money(report.data.summary.knownLossCost),
              },
              {
                label: "Operaciones",
                value: number(report.data.summary.movementCount),
              },
              {
                label: "Líneas sin valorar",
                value: number(report.data.summary.unvaluedLineCount),
              },
            ]}
          />
          {report.data.summary.unvaluedLineCount > 0 && (
            <Notice>
              Hay retiros históricos sin costo registrado. La pérdida completa
              permanece pendiente de valorar.
            </Notice>
          )}
          <Panel title="Cantidades retiradas">
            <Metrics
              items={report.data.byUnit.map((u) => ({
                label: units[u.baseUnit] ?? u.baseUnit,
                value: number(u.quantity),
              }))}
            />
          </Panel>
          <Panel title="Pérdidas por artículo">
            <DataTable
              headers={["Artículo", "Cantidad", "Unidad", "Pérdida al costo"]}
            >
              {report.data.byItem.map((i) => (
                <tr key={i.inventoryItemId}>
                  <td>{i.inventoryItemName}</td>
                  <td>{number(i.quantity)}</td>
                  <td>{units[i.baseUnit] ?? i.baseUnit}</td>
                  <td>{money(i.lossCost)}</td>
                </tr>
              ))}
            </DataTable>
          </Panel>
          <Panel title="Pérdidas por motivo">
            <DataTable headers={["Motivo", "Operaciones", "Pérdida al costo"]}>
              {report.data.byReason.map((r) => (
                <tr key={r.reasonCode}>
                  <td>{reason(r.reasonCode)}</td>
                  <td>{number(r.movementCount)}</td>
                  <td>{money(r.lossCost)}</td>
                </tr>
              ))}
            </DataTable>
          </Panel>
          <Panel title="Historial de mermas y desperdicios">
            {!report.data.history.rows.length ? (
              <p>No hay mermas para los filtros seleccionados.</p>
            ) : (
              <DataTable
                paginate={false}
                headers={[
                  "Fecha",
                  "Sede",
                  "Artículo",
                  "Cantidad",
                  "Motivo",
                  "Pérdida al costo",
                  "Responsable",
                  "Detalle",
                ]}
              >
                {report.data.history.rows.map((r) => (
                  <tr key={r.movementLineId}>
                    <td>{dateTime(r.createdAt, timezone)}</td>
                    <td>{r.locationName ?? "Sin sede histórica"}</td>
                    <td>{r.inventoryItemName}</td>
                    <td>
                      {number(r.quantity)} {units[r.baseUnit] ?? r.baseUnit}
                    </td>
                    <td>{reason(r.reasonCode)}</td>
                    <td>{money(r.lossCost)}</td>
                    <td>{r.createdByName}</td>
                    <td>
                      <details>
                        <summary>Ver detalle</summary>
                        <p>
                          Movimiento #{r.movementId}. Línea #{r.movementLineId}.
                        </p>
                        <p>{r.reason}</p>
                        {r.lineNotes && <p>{r.lineNotes}</p>}
                        <p>Costo unitario: {money(r.unitCost)}</p>
                        {r.externalReference && (
                          <p>Referencia: {r.externalReference}</p>
                        )}
                      </details>
                    </td>
                  </tr>
                ))}
              </DataTable>
            )}
            <Pager
              pagination={report.data.history.pagination}
              onPage={setPage}
              onPageSizeChange={(size) => {
                setSize(size);
                setPage(1);
              }}
              itemLabel="retiros"
            />
          </Panel>
        </>
      )}
    </>
  );
}
