import { InventoryWorkspaceHeader } from "../components/InventoryWorkspaceHeader";
import { useCallback, useState } from "react";
import { useSearchParams } from "react-router";
import { Plus, RefreshCw } from "lucide-react";
import { useAppShell } from "../../../app/layout/shell-context";
import type { AuthSession } from "../../auth/types/auth.types";
import {
  hasPermission,
  hasGlobalLocationAccess,
} from "../../auth/utils/permissions";
import { getLocations } from "../../business/services/organization.service";
import { useInventoryQuery } from "../hooks/useInventoryQuery";
import { listAssets } from "../services/inventory-assets.service";
import { loadSummary } from "../services/inventory-location.service";
import {
  assetCategories,
  assetStatuses,
  type Asset,
} from "../schemas/inventory-asset.schema";
import { InventoryAssetDialog } from "../components/InventoryAssetDialog";
import { Button } from "../components/InventoryButton";
import {
  Choice,
  Field,
  Notice,
  DataTable,
} from "../components/InventoryLocationUI";
import { money } from "../utils/inventory-value";

export function InventoryAssetsPage() {
  const { session, settings } = useAppShell();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState({
    category: "",
    status: "",
    search: "",
    page: 1,
  });
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState<{
    asset: Asset | null;
    mode: "create" | "detail" | "edit" | "transfer" | "retire";
  } | null>(null);
  const global = hasGlobalLocationAccess(session);
  const loadLocations = useCallback(
    async (s: AuthSession, signal: AbortSignal) =>
      (await getLocations(s, signal)).filter(
        (l) => l.isInventoryLocation
      ),
    []
  );
  const locations = useInventoryQuery(
    "asset-locations",
    loadLocations,
    revision,
    undefined,
    "inventory.assets.read"
  );
  const locationId =
    params.get("locationId") ||
    (global
      ? ""
      : (session.authorization.locationAccess.defaultLocationId ??
        locations.data?.[0]?.id ??
        ""));
  const loader = useCallback(
    (s: AuthSession, signal: AbortSignal) =>
      listAssets(s, signal, {
        ...filter,
        page: String(filter.page),
        pageSize: "20",
        locationId,
      }),
    [filter, locationId]
  );
  const query = useInventoryQuery(
    "assets:" + JSON.stringify([locationId, filter]),
    loader,
    revision,
    undefined,
    "inventory.assets.read"
  );
  const valuationLoader = useCallback(
    (s: AuthSession, signal: AbortSignal) =>
      loadSummary(s, signal, locationId),
    [locationId]
  );
  const valuation = useInventoryQuery(
    "asset-investment:" + locationId,
    valuationLoader,
    revision,
    undefined,
    "inventory.reports.read"
  );
  const v = valuation.data?.investment;
  const currency = settings.data?.currencyCode;
  const zone = settings.data?.timezone;
  const manage = hasPermission(session, "inventory.assets.manage");
  const set = (patch: Partial<typeof filter>) =>
    setFilter((previous) => ({ ...previous, ...patch, page: 1 }));
  if (!currency || !zone)
    return (
      <Notice>
        Esperando la moneda y zona horaria del negocio.{" "}
        {settings.error}
      </Notice>
    );
  return (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5 text-heading">
      <InventoryWorkspaceHeader
        session={session}
        active="assets"
        locationId={locationId}
        locations={locations.data ?? []}
        loading={locations.pending && !locations.data}
        onTabChange={(tab) =>
          setParams((previous) => {
            const next = new URLSearchParams(previous);
            [
              "productId",
              "setupProductId",
              "intent",
              "itemId",
              "stockReview",
            ].forEach((key) => next.delete(key));
            next.set("tab", tab);
            return next;
          })
        }
        onLocationChange={(id) => {
          setFilter((p) => ({ ...p, page: 1 }));
          setParams((previous) => {
            const next = new URLSearchParams(previous);
            if (id) next.set("locationId", id);
            else next.delete("locationId");
            return next;
          });
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold">
            Unidades físicas del negocio
          </h3>
          <p className="text-sm text-muted">
            Cada código identifica un equipo. No forma parte de los
            insumos ni recetas.
          </p>
        </div>
        {manage && (
          <Button
            disabled={!locations.data?.some((l) => l.isActive)}
            onClick={() => setDialog({ asset: null, mode: "create" })}
          >
            <Plus size={16} />
            Registrar equipo
          </Button>
        )}
      </div>
      <p className="text-xs text-muted">
        Indicadores de toda la ubicación seleccionada,
        independientemente de la búsqueda y los filtros.
      </p>
      {hasPermission(session, "inventory.reports.read") && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              ["Equipos activos", v?.activeAssetCount],
              [
                v?.equipmentAcquisitionValue === null
                  ? "Valor conocido"
                  : "Valor de adquisición",
                v
                  ? money(
                      v.equipmentAcquisitionValue ??
                        v.knownEquipmentAcquisitionValue,
                      currency
                    )
                  : undefined,
              ],
              ["Equipos activos sin valorar", v?.unvaluedAssetCount],
            ].map(([label, value]) => (
              <div
                key={label}
                className="rounded-xl border border-outline bg-surface p-4"
              >
                <p className="text-xs text-muted">{label}</p>
                <strong className="mt-2 block text-xl">
                  {valuation.pending ? "…" : (value ?? "—")}
                </strong>
              </div>
            ))}
          </div>
          {valuation.error && (
            <Notice>
              {valuation.error}
              <Button variant="secondary" onClick={valuation.refresh}>
                Reintentar indicadores
              </Button>
            </Notice>
          )}
        </>
      )}
      <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field
          label="Buscar código, nombre o serie"
          value={filter.search}
          onChange={(search) => set({ search })}
          maxLength={120}
        />
        <Choice
          label="Categoría"
          value={filter.category}
          onValueChange={(category) => set({ category })}
          options={[
            { value: "", label: "Todas las categorías" },
            ...Object.entries(assetCategories).map(
              ([value, label]) => ({
                value,
                label,
              })
            ),
          ]}
        />
        <Choice
          label="Estado"
          value={filter.status}
          onValueChange={(status) => set({ status })}
          options={[
            { value: "", label: "Todos los estados" },
            ...Object.entries(assetStatuses).map(
              ([value, label]) => ({
                value,
                label,
              })
            ),
          ]}
        />
        <div className="flex gap-2">
          <Button
            variant="secondary"
            onClick={() =>
              setFilter({
                category: "",
                status: "",
                search: "",
                page: 1,
              })
            }
          >
            Limpiar filtros
          </Button>
          <Button
            variant="secondary"
            aria-label="Actualizar equipos"
            onClick={() => setRevision((n) => n + 1)}
          >
            <RefreshCw size={16} />
          </Button>
        </div>
      </div>
      {(query.error || locations.error) && (
        <Notice>
          {query.error || locations.error}
          <Button
            variant="secondary"
            onClick={() => {
              query.refresh();
              locations.refresh();
            }}
          >
            Reintentar
          </Button>
        </Notice>
      )}
      {query.pending ? (
        <Notice>Cargando equipos…</Notice>
      ) : !query.data?.assets.length ? (
        <Notice>
          No hay equipos que coincidan con estos filtros.
        </Notice>
      ) : (
        <DataTable
          headers={[
            "Código",
            "Nombre",
            "Categoría",
            "Ubicación",
            "Estado",
            "Adquisición",
            "Valor",
            "Acciones",
          ]}
        >
          {query.data.assets.map((asset) => (
            <tr key={asset.id}>
              <td>{asset.code}</td>
              <td>{asset.name}</td>
              <td>{assetCategories[asset.category]}</td>
              <td>
                {locations.data?.find(
                  (l) => l.id === asset.locationId
                )?.name ?? asset.locationId}
              </td>
              <td>
                <span
                  className={
                    asset.status === "OPERATIONAL"
                      ? "text-emerald-700"
                      : "text-accent"
                  }
                >
                  {assetStatuses[asset.status]}
                </span>
              </td>
              <td>{asset.acquisitionDate ?? "Sin registrar"}</td>
              <td>
                {asset.acquisitionCost === null
                  ? "Valor desconocido"
                  : money(asset.acquisitionCost, currency)}
              </td>
              <td>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="ghost"
                    size="compact"
                    onClick={() =>
                      setDialog({ asset, mode: "detail" })
                    }
                  >
                    Ver detalle
                  </Button>
                  {manage && (
                    <>
                      <Button
                        variant="ghost"
                        size="compact"
                        onClick={() =>
                          setDialog({ asset, mode: "edit" })
                        }
                      >
                        Editar
                      </Button>
                      <Button
                        variant="ghost"
                        size="compact"
                        onClick={() =>
                          setDialog({ asset, mode: "transfer" })
                        }
                      >
                        Trasladar
                      </Button>
                      {asset.status !== "RETIRED" && (
                        <Button
                          variant="ghost"
                          size="compact"
                          onClick={() =>
                            setDialog({ asset, mode: "retire" })
                          }
                        >
                          Dar de baja
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </DataTable>
      )}
      {query.data && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          <span className="text-sm text-muted">
            {query.data.pagination.total} equipos · Página{" "}
            {filter.page} de{" "}
            {Math.max(1, query.data.pagination.totalPages)}
          </span>
          <Button
            variant="secondary"
            disabled={query.pending || filter.page <= 1}
            onClick={() =>
              setFilter((p) => ({ ...p, page: p.page - 1 }))
            }
          >
            Anterior
          </Button>
          <Button
            variant="secondary"
            disabled={
              query.pending ||
              filter.page >= query.data.pagination.totalPages
            }
            onClick={() =>
              setFilter((p) => ({ ...p, page: p.page + 1 }))
            }
          >
            Siguiente
          </Button>
        </div>
      )}
      {dialog && (
        <InventoryAssetDialog
          {...dialog}
          locations={locations.data ?? []}
          currency={currency}
          zone={zone}
          initialLocationId={
            locationId ||
            locations.data?.find((l) => l.isActive)?.id ||
            ""
          }
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            setRevision((n) => n + 1);
          }}
        />
      )}
    </section>
  );
}
