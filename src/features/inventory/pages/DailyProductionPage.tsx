import { useCallback, useRef, useState } from "react";
import {
  Download,
  Plus,
  RefreshCw,
  Pencil,
  PackageCheck,
  CalendarDays,
  Layers,
} from "lucide-react";
import { useAppShell } from "../../../app/layout/shell-context";
import { hasPermission } from "../../auth/utils/permissions";
import type { AuthSession } from "../../auth/types/auth.types";
import { SearchableSelectField } from "../../../components/forms/SearchableSelectField";
import { Button } from "../components/InventoryButton";
import { Choice, Notice, DataTable } from "../components/InventoryLocationUI";
import { useInventoryQuery } from "../hooks/useInventoryQuery";
import { DailyProductionEditor } from "../components/DailyProductionEditor";
import {
  dailyDateRange,
  exportDailyProduction,
  loadDailyCatalog,
  loadDailyReport,
  type DailyFilters,
  type DailyRecord,
} from "../services/daily-production.service";
import "../daily-production.css";

const number = (n: number) => n.toLocaleString("es-CO");
const dateLabel = (s: string) => s.split("-").reverse().join("/");
export function DailyProductionPage() {
  const { session } = useAppShell();
  const [filters, setFilters] = useState<DailyFilters>(() => ({
    ...dailyDateRange("today"),
    locationId: "",
    productId: "",
    groupBy: "day",
    page: 1,
  }));
  const [preset, setPreset] = useState("today");
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState<{
    initial: DailyRecord | null;
    key: string;
  } | null>(null);
  const [message, setMessage] = useState("");
  const [exporting, setExporting] = useState(false),
    [exportError, setExportError] = useState("");
  const downloadFlight = useRef(false);
  const catalog = useInventoryQuery(
    "daily-production-catalog",
    loadDailyCatalog,
    revision,
    undefined,
    "production.reports.read",
  );
  const loader = useCallback(
    (s: AuthSession, signal: AbortSignal) =>
      loadDailyReport(s, signal, filters),
    [filters],
  );
  const report = useInventoryQuery(
    "daily-production:" + JSON.stringify(filters),
    loader,
    revision,
    undefined,
    "production.reports.read",
  );
  const manage = hasPermission(session, "production.quick.create");
  const set = (patch: Partial<DailyFilters>) =>
    setFilters((prev) => ({ ...prev, ...patch, page: 1 }));
  const totals = report.data?.totals;
  const pages = Math.max(1, Math.ceil((totals?.recordCount ?? 0) / 20));
  const defaultLocation =
    filters.locationId ||
    catalog.data?.locations.find((l) => l.code === "PLANTA-CASTELLANA")?.id ||
    session.authorization.locationAccess.defaultLocationId ||
    catalog.data?.locations[0]?.id ||
    "";
  async function download() {
    if (downloadFlight.current) return;
    downloadFlight.current = true;
    setExporting(true);
    setExportError("");
    try {
      const result = await exportDailyProduction(
        session,
        filters,
        new AbortController().signal,
      );
      const url = URL.createObjectURL(result.blob),
        a = document.createElement("a");
      a.href = url;
      a.download = result.fileName;
      document.body.append(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setExportError(
        error instanceof Error
          ? error.message
          : "No pudimos descargar el informe.",
      );
    } finally {
      downloadFlight.current = false;
      setExporting(false);
    }
  }
  function saved(date: string, locationId: string) {
    setEditor(null);
    setMessage("Producción guardada correctamente.");
    setPreset("custom");
    setFilters((prev) => ({
      ...prev,
      from: date,
      to: date,
      locationId,
      productId: "",
      page: 1,
    }));
    setRevision((v) => v + 1);
  }
  const productOptions = [
    { value: "", label: "Todos los productos" },
    ...(catalog.data?.products ?? []).map((p) => ({
      value: p.id,
      label: p.name,
    })),
  ];
  for (const p of report.data?.byProduct ?? [])
    if (!productOptions.some((o) => o.value === p.productId))
      productOptions.push({ value: p.productId, label: p.productName });
  return (
    <section className="daily-production-page">
      <header className="dp-header">
        <div>
          <p className="dp-eyebrow">INVENTARIO</p>
          <h1>Producción diaria</h1>
          <p>Controla cuántas unidades produces, por producto y período.</p>
        </div>
        <div className="dp-actions">
          <Button
            variant="secondary"
            disabled={exporting || !report.data || report.pending}
            loading={exporting}
            onClick={() => void download()}
          >
            <Download size={17} />
            Descargar Excel
          </Button>
          {manage && (
            <Button
              disabled={!catalog.data || !!editor}
              onClick={() => {
                setMessage("");
                setEditor({ initial: null, key: crypto.randomUUID() });
              }}
            >
              <Plus size={17} />
              Registrar producción
            </Button>
          )}
        </div>
      </header>
      <Notice>
        Control independiente de cantidades. Los ingredientes y los movimientos
        de existencias se gestionan en las otras secciones de Inventario.
      </Notice>
      {message && (
        <p role="status" className="dp-success">
          {message}
        </p>
      )}
      {catalog.error && (
        <div role="alert" className="dp-error">
          {catalog.error}
          <Button variant="ghost" onClick={catalog.refresh}>
            Reintentar
          </Button>
        </div>
      )}
      {editor && catalog.data && (
        <DailyProductionEditor
          key={editor.key}
          session={session}
          catalog={catalog.data}
          initial={editor.initial}
          defaultLocationId={defaultLocation}
          onSaved={saved}
          onClose={() => setEditor(null)}
        />
      )}
      <section className="dp-filters" aria-label="Filtros de producción">
        <div className="dp-filter-grid">
          <Choice
            label="Período"
            value={preset}
            options={[
              { value: "today", label: "Hoy" },
              { value: "week", label: "Esta semana" },
              { value: "month", label: "Este mes" },
              { value: "year", label: "Este año" },
              { value: "custom", label: "Personalizado" },
            ]}
            onValueChange={(value) => {
              setPreset(value);
              if (value !== "custom")
                set({
                  ...dailyDateRange(value),
                  groupBy:
                    value === "year"
                      ? "month"
                      : value === "month"
                        ? "week"
                        : "day",
                });
            }}
          />
          <label className="dp-date">
            Desde
            <input
              type="date"
              value={filters.from}
              onChange={(e) => {
                setPreset("custom");
                set({ from: e.target.value });
              }}
            />
          </label>
          <label className="dp-date">
            Hasta
            <input
              type="date"
              value={filters.to}
              onChange={(e) => {
                setPreset("custom");
                set({ to: e.target.value });
              }}
            />
          </label>
          <Choice
            label="Ubicación"
            value={filters.locationId}
            options={[
              { value: "", label: "Todas las ubicaciones" },
              ...(catalog.data?.locations ?? []).map((l) => ({
                value: l.id,
                label: l.name,
              })),
            ]}
            onValueChange={(locationId) => set({ locationId })}
          />
          <SearchableSelectField
            label="Producto"
            value={filters.productId}
            options={productOptions}
            onValueChange={(productId) => set({ productId })}
            searchPlaceholder="Buscar producto…"
          />
          <Choice
            label="Agrupar por"
            value={filters.groupBy}
            options={[
              { value: "day", label: "Día" },
              { value: "week", label: "Semana" },
              { value: "month", label: "Mes" },
              { value: "year", label: "Año" },
            ]}
            onValueChange={(groupBy) => set({ groupBy })}
          />
        </div>
        <div className="dp-filter-footer">
          <span>
            El Excel incluye todos los registros del período y los filtros
            seleccionados.
          </span>
          <Button
            variant="ghost"
            size="compact"
            loading={report.pending}
            onClick={() => setRevision((v) => v + 1)}
          >
            <RefreshCw size={16} />
            Actualizar
          </Button>
        </div>
      </section>
      {exportError && (
        <div role="alert" className="dp-error">
          {exportError}
        </div>
      )}
      {report.error && (
        <div role="alert" className="dp-error">
          {report.error}
          <Button variant="ghost" onClick={report.refresh}>
            Reintentar
          </Button>
        </div>
      )}
      <div className="dp-stats" aria-busy={report.pending}>
        {[
          {
            label: "Unidades producidas",
            value: totals?.units,
            Icon: PackageCheck,
          },
          { label: "Productos", value: totals?.productCount, Icon: Layers },
          {
            label: "Días con registro",
            value: totals?.dayCount,
            Icon: CalendarDays,
          },
        ].map(({ label, value, Icon }) => (
          <article key={label}>
            <Icon size={21} />
            <div>
              <span>{label}</span>
              <strong>{value === undefined ? "—" : number(value)}</strong>
            </div>
          </article>
        ))}
      </div>
      <section className="dp-section">
        <h2>Detalle diario</h2>
        <p>
          Un registro por producto, ubicación y día. Edita el total si haces más
          tandas.
        </p>
        {report.loading ? (
          <p role="status">Cargando producción…</p>
        ) : !report.data?.records.length ? (
          <Notice>No hay producción registrada para estos filtros.</Notice>
        ) : (
          <>
            <div className="dp-desktop-table">
              <DataTable
                headers={[
                  "Fecha",
                  "Producto",
                  "Ubicación",
                  "Producido",
                  "Inicial (und.)",
                  "Final (und.)",
                  "Acciones",
                ]}
              >
                {report.data.records.map((r) => (
                  <tr key={r.id}>
                    <td>{dateLabel(r.date)}</td>
                    <td>
                      <strong>{r.productName}</strong>
                      {r.notes && <small className="dp-note">{r.notes}</small>}
                    </td>
                    <td>{r.locationName}</td>
                    <td>
                      <strong>{number(r.units)} und.</strong>
                      {r.presentationName && (
                        <small className="dp-note">
                          {number(r.quantity)} × {r.presentationName} (
                          {r.unitsPerPackage} und.)
                        </small>
                      )}
                    </td>
                    <td>
                      {r.openingUnits === null
                        ? "Sin registrar"
                        : number(r.openingUnits)}
                    </td>
                    <td>
                      {r.closingUnits === null
                        ? "Sin registrar"
                        : number(r.closingUnits)}
                    </td>
                    <td>
                      {manage && (
                        <Button
                          variant="ghost"
                          size="compact"
                          disabled={!!editor}
                          onClick={() =>
                            setEditor({
                              initial: r,
                              key: r.id + ":" + r.version,
                            })
                          }
                        >
                          <Pencil size={15} />
                          Editar total
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </DataTable>
            </div>
            <div className="dp-mobile-records">
              {report.data.records.map((r) => (
                <article key={r.id}>
                  <div className="dp-mobile-top">
                    <div>
                      <strong>{r.productName}</strong>
                      <small>
                        {dateLabel(r.date)} · {r.locationName}
                      </small>
                    </div>
                    <strong>{number(r.units)} und.</strong>
                  </div>
                  {r.presentationName && (
                    <p>
                      {number(r.quantity)} × {r.presentationName} (
                      {r.unitsPerPackage} und.)
                    </p>
                  )}
                  <dl>
                    <div>
                      <dt>Inicial</dt>
                      <dd>
                        {r.openingUnits === null
                          ? "Sin registrar"
                          : number(r.openingUnits) + " und."}
                      </dd>
                    </div>
                    <div>
                      <dt>Final</dt>
                      <dd>
                        {r.closingUnits === null
                          ? "Sin registrar"
                          : number(r.closingUnits) + " und."}
                      </dd>
                    </div>
                  </dl>
                  {r.notes && <p>{r.notes}</p>}
                  {manage && (
                    <Button
                      variant="ghost"
                      size="compact"
                      disabled={!!editor}
                      onClick={() =>
                        setEditor({ initial: r, key: r.id + ":" + r.version })
                      }
                    >
                      <Pencil size={15} />
                      Editar total del día
                    </Button>
                  )}
                </article>
              ))}
            </div>
            <div className="dp-pagination">
              <span>
                {totals?.recordCount ?? 0} registros · Página {filters.page} de{" "}
                {pages}
              </span>
              <div>
                <Button
                  variant="secondary"
                  size="compact"
                  disabled={filters.page <= 1 || report.pending}
                  onClick={() =>
                    setFilters((p) => ({ ...p, page: p.page - 1 }))
                  }
                >
                  Anterior
                </Button>
                <Button
                  variant="secondary"
                  size="compact"
                  disabled={filters.page >= pages || report.pending}
                  onClick={() =>
                    setFilters((p) => ({ ...p, page: p.page + 1 }))
                  }
                >
                  Siguiente
                </Button>
              </div>
            </div>
          </>
        )}
      </section>
      {!!report.data?.byProduct.length && (
        <div className="dp-summary-grid">
          <section className="dp-section">
            <h2>Producción por producto</h2>
            <DataTable headers={["Producto", "Unidades"]}>
              {report.data.byProduct.map((p) => (
                <tr key={p.productId}>
                  <td>{p.productName}</td>
                  <td>{number(p.units)}</td>
                </tr>
              ))}
            </DataTable>
          </section>
          <section className="dp-section">
            <h2>Producción por período</h2>
            <p>
              {filters.groupBy === "week"
                ? "Cada semana comienza el lunes."
                : "Totales dentro de las fechas seleccionadas."}
            </p>
            <DataTable headers={["Período", "Unidades"]}>
              {report.data.byPeriod.map((p) => (
                <tr key={p.period}>
                  <td>{p.period}</td>
                  <td>{number(p.units)}</td>
                </tr>
              ))}
            </DataTable>
          </section>
        </div>
      )}
      <p className="dp-footnote">
        Los conteos vacíos significan “sin registrar”. No se consideran cero ni
        se suman entre días. Fechas del negocio: Bogotá, Colombia.
      </p>
    </section>
  );
}
