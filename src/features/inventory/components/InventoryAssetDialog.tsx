import { useCallback, useRef, useState } from "react";
import { z } from "zod";
import { useAppShell } from "../../../app/layout/shell-context";
import { ApiError } from "../../../lib/http/client";
import { hasPermission } from "../../auth/utils/permissions";
import { useInventoryQuery } from "../hooks/useInventoryQuery";
import {
  assetCategories,
  assetStatuses,
  assetFieldsSchema,
  createAssetSchema,
  type Asset,
  type AssetFields,
} from "../schemas/inventory-asset.schema";
import {
  assetDraftKey,
  getAsset,
  saveAsset,
  prepareAssetCreation,
  readPendingAsset,
} from "../services/inventory-assets.service";
import { money } from "../utils/inventory-value";
import { Button } from "./InventoryButton";
import { Choice, Field, Modal, Notice } from "./InventoryLocationUI";

type Location = {
  id: string;
  name: string;
  code: string;
  isActive?: boolean;
};
const blank = (locationId: string): AssetFields => ({
  locationId,
  code: "",
  name: "",
  category: "MACHINERY",
  status: "OPERATIONAL",
  acquisitionDate: null,
  acquisitionCost: null,
  brand: null,
  model: null,
  serialNumber: null,
  notes: null,
  retirementReason: null,
});
export function InventoryAssetDialog({
  asset,
  mode,
  locations,
  currency,
  zone,
  initialLocationId,
  onClose,
  onSaved,
}: {
  asset: Asset | null;
  mode: "create" | "detail" | "edit" | "transfer" | "retire";
  locations: Location[];
  currency: string;
  zone: string;
  initialLocationId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { session } = useAppShell();
  const [form, setForm] = useState<AssetFields>(() => {
    if (asset)
      return assetFieldsSchema.parse({
        ...asset,
        status: mode === "retire" ? "RETIRED" : asset.status,
      });
    try {
      return assetFieldsSchema.parse(
        readPendingAsset(session) ?? blank(initialLocationId)
      );
    } catch {
      return blank(initialLocationId);
    }
  });
  const [version, setVersion] = useState(asset?.version ?? 0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [conflict, setConflict] = useState<Asset | null>(null);
  const [pending, setPending] = useState<ReturnType<
    typeof createAssetSchema.parse
  > | null>(() => {
    if (asset) return null;
    try {
      const raw = localStorage.getItem(assetDraftKey(session));
      return raw ? createAssetSchema.parse(JSON.parse(raw)) : null;
    } catch {
      return null;
    }
  });
  const [note, setNote] = useState("");
  const loader = useCallback(
    async (s: typeof session, signal: AbortSignal) =>
      asset ? getAsset(s, signal, asset.id) : null,
    [asset]
  );
  const detail = useInventoryQuery(
    "asset-detail:" + (asset?.id ?? "new"),
    loader,
    0,
    undefined,
    "inventory.assets.read"
  );
  const view = mode === "detail";
  const editable = !view && !pending;
  const update = (patch: Partial<AssetFields>) =>
    setForm((previous) => ({ ...previous, ...patch }));
  const labels = {
    create: "Registrar equipo",
    detail: "Detalle del equipo",
    edit: "Editar equipo",
    transfer: "Trasladar equipo",
    retire: "Dar de baja equipo",
  };
  async function submit() {
    if (lock.current || conflict) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (
        mode === "transfer" &&
        form.locationId === asset?.locationId
      )
        throw new Error(
          "Selecciona una ubicación de destino diferente."
        );
      let body: unknown;
      if (!asset) {
        const intention =
          pending ??
          prepareAssetCreation(session, {
            ...form,
            acquisitionCost: form.acquisitionCost?.trim() || null,
          });
        // Persist the exact intent before sending; a lost response must never create another key.
        localStorage.setItem(
          assetDraftKey(session),
          JSON.stringify(intention)
        );
        setPending(intention);
        body = intention;
      } else {
        body = {
          ...form,
          acquisitionCost: form.acquisitionCost?.trim() || null,
          notes:
            mode === "transfer" && note.trim()
              ? [form.notes, note.trim()].filter(Boolean).join("\n")
              : form.notes,
          version,
        };
      }
      await saveAsset(session, body, asset?.id);
      if (!asset) localStorage.removeItem(assetDraftKey(session));
      onSaved();
    } catch (caught) {
      if (
        caught instanceof ApiError &&
        caught.code === "INVENTORY_ASSET_VERSION_CONFLICT" &&
        asset
      ) {
        const current = await getAsset(
          session,
          new AbortController().signal,
          asset.id
        ).catch(() => null);
        if (current) setConflict(current.asset);
      }
      if (
        caught instanceof ApiError &&
        ([400, 422, 403].includes(caught.status) ||
          [
            "INVENTORY_ASSET_DUPLICATE",
            "INVENTORY_ASSET_LOCATION_UNAVAILABLE",
          ].includes(caught.code))
      ) {
        localStorage.removeItem(assetDraftKey(session));
        setPending(null);
      }
      setError(
        caught instanceof z.ZodError
          ? "Revisa los campos obligatorios, sus longitudes y el valor de adquisición (máximo dos decimales). La baja necesita un motivo."
          : caught instanceof Error
            ? caught.message
            : "No pudimos guardar el equipo. Conservamos tus datos."
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const current = detail.data?.asset ?? asset;
  return (
    <Modal
      wide
      title={labels[mode]}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={onClose}
          >
            {view ? "Cerrar" : "Cancelar"}
          </Button>
          {!view &&
            hasPermission(session, "inventory.assets.manage") && (
              <Button
                loading={busy}
                disabled={!!conflict}
                onClick={() => void submit()}
              >
                {pending
                  ? "Recuperar registro pendiente"
                  : labels[mode]}
              </Button>
            )}
        </>
      }
    >
      <div className="grid gap-5">
        {error && (
          <p role="alert" className="text-red-600">
            {error}
          </p>
        )}
        {pending && (
          <Notice>
            Hay un registro pendiente de confirmar: {pending.code} ·{" "}
            {pending.name}. Recuperaremos exactamente la misma
            solicitud para evitar duplicados.
          </Notice>
        )}
        {conflict && (
          <Notice>
            <p>
              Otra persona actualizó este equipo. Tus cambios siguen
              en el formulario. Revisa la versión actual antes de
              continuar.
            </p>
            <dl className="my-3 grid gap-1">
              {(Object.keys(form) as (keyof AssetFields)[])
                .filter((key) => form[key] !== conflict[key])
                .map((key) => (
                  <div key={key}>
                    {
                      {
                        locationId: "Ubicación",
                        code: "Código",
                        name: "Nombre",
                        category: "Categoría",
                        status: "Estado",
                        acquisitionDate: "Fecha de adquisición",
                        acquisitionCost: "Valor",
                        brand: "Marca",
                        model: "Modelo",
                        serialNumber: "Serie",
                        notes: "Notas",
                        retirementReason: "Motivo de baja",
                      }[key]
                    }
                    : tu cambio «{form[key] ?? "Sin valor"}» · actual
                    «{conflict[key] ?? "Sin valor"}»
                  </div>
                ))}
            </dl>
            <Button
              variant="secondary"
              onClick={() => {
                setForm(assetFieldsSchema.parse(conflict));
                setVersion(conflict.version);
                setConflict(null);
                setError("");
              }}
            >
              Cargar versión actual y volver a editar
            </Button>
          </Notice>
        )}
        {view ? (
          <>
            {detail.error && (
              <Notice>
                {detail.error}
                <Button variant="secondary" onClick={detail.refresh}>
                  Reintentar
                </Button>
              </Notice>
            )}
            {current && (
              <dl className="grid gap-4 sm:grid-cols-2">
                {[
                  ["Código", current.code],
                  ["Nombre", current.name],
                  ["Categoría", assetCategories[current.category]],
                  ["Estado", assetStatuses[current.status]],
                  [
                    "Ubicación",
                    locations.find((l) => l.id === current.locationId)
                      ?.name ?? current.locationId,
                  ],
                  [
                    "Valor de adquisición",
                    current.acquisitionCost === null
                      ? "Valor desconocido"
                      : money(current.acquisitionCost, currency),
                  ],
                  ["Fecha de adquisición", current.acquisitionDate],
                  ["Marca", current.brand],
                  ["Modelo", current.model],
                  ["Serie", current.serialNumber],
                  ["Notas", current.notes],
                  ["Motivo de baja", current.retirementReason],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs text-muted">{label}</dt>
                    <dd className="mt-1 whitespace-pre-wrap">
                      {value || "Sin registrar"}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            <h3 className="font-semibold">Historial del equipo</h3>
            {detail.pending && <p>Consultando historial…</p>}
            {detail.data?.events.map((event) => (
              <div
                key={event.id}
                className="rounded-xl border border-outline p-4 text-sm"
              >
                <strong>
                  {
                    {
                      CREATED: "Equipo registrado",
                      UPDATED: "Equipo editado",
                      TRANSFERRED: "Equipo trasladado",
                      RETIRED: "Equipo dado de baja",
                    }[event.eventType]
                  }
                </strong>
                <p className="text-muted">
                  {new Intl.DateTimeFormat("es-CO", {
                    timeZone: zone,
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(event.createdAt))}{" "}
                  · Miembro #{event.membershipId}
                </p>
                {event.detail.before?.locationId !==
                  event.detail.after.locationId &&
                  event.detail.before?.locationId && (
                    <p>
                      {locations.find(
                        (l) =>
                          l.id === event.detail.before?.locationId
                      )?.name ?? event.detail.before.locationId}{" "}
                      →{" "}
                      {locations.find(
                        (l) => l.id === event.detail.after.locationId
                      )?.name ?? event.detail.after.locationId}
                    </p>
                  )}
                {event.detail.after.retirementReason && (
                  <p>{event.detail.after.retirementReason}</p>
                )}
                <details className="mt-2">
                  <summary>Cambios registrados</summary>
                  <dl>
                    {(
                      Object.keys(
                        assetFieldsSchema.shape
                      ) as (keyof AssetFields)[]
                    )
                      .filter(
                        (key) =>
                          event.detail.before?.[key] !==
                          event.detail.after[key]
                      )
                      .map((key) => (
                        <div key={key}>
                          {
                            {
                              locationId: "Ubicación",
                              code: "Código",
                              name: "Nombre",
                              category: "Categoría",
                              status: "Estado",
                              acquisitionDate: "Fecha",
                              acquisitionCost: "Valor",
                              brand: "Marca",
                              model: "Modelo",
                              serialNumber: "Serie",
                              notes: "Notas",
                              retirementReason: "Motivo",
                            }[key]
                          }
                          :{" "}
                          {event.detail.before?.[key] ??
                            "Sin registrar"}{" "}
                          →{" "}
                          {event.detail.after[key] ?? "Sin registrar"}
                        </div>
                      ))}
                  </dl>
                </details>
              </div>
            ))}
          </>
        ) : (
          <fieldset
            disabled={busy || !editable || !!conflict}
            className="grid gap-4 border-0 p-0 sm:grid-cols-2"
          >
            <div className="sm:col-span-2">
              <Choice
                label={
                  mode === "transfer"
                    ? "Ubicación de destino"
                    : "Ubicación"
                }
                value={form.locationId}
                disabled={mode === "retire"}
                onValueChange={(locationId) => update({ locationId })}
                options={locations
                  .filter((l) => l.isActive !== false)
                  .map((l) => ({
                    value: l.id,
                    label: l.name + " · " + l.code,
                  }))}
              />
            </div>
            {(mode === "create" || mode === "edit") && (
              <>
                <Field
                  label="Código *"
                  value={form.code}
                  onChange={(code) => update({ code })}
                  maxLength={80}
                />
                <Field
                  label="Nombre *"
                  value={form.name}
                  onChange={(name) => update({ name })}
                  maxLength={160}
                />
                <Choice
                  label="Categoría"
                  value={form.category}
                  onValueChange={(category) =>
                    update({
                      category: category as AssetFields["category"],
                    })
                  }
                  options={Object.entries(assetCategories).map(
                    ([value, label]) => ({ value, label })
                  )}
                />
                <Choice
                  label="Estado"
                  value={form.status}
                  onValueChange={(status) =>
                    update({
                      status: status as AssetFields["status"],
                    })
                  }
                  options={Object.entries(assetStatuses).map(
                    ([value, label]) => ({ value, label })
                  )}
                />
                <label className="grid gap-2 text-sm">
                  Fecha de adquisición
                  <input
                    type="date"
                    className="rounded-xl border border-outline bg-surface p-2"
                    value={form.acquisitionDate ?? ""}
                    onChange={(e) =>
                      update({
                        acquisitionDate: e.target.value || null,
                      })
                    }
                  />
                </label>
                <div className="grid gap-2">
                  <Field
                    label="Valor de adquisición (opcional)"
                    value={form.acquisitionCost ?? ""}
                    decimal
                    onChange={(acquisitionCost) =>
                      update({
                        acquisitionCost:
                          acquisitionCost === ""
                            ? null
                            : acquisitionCost,
                      })
                    }
                    placeholder="Sin valor registrado"
                  />
                  <label className="flex gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={form.acquisitionCost === null}
                      onChange={(e) =>
                        update({
                          acquisitionCost: e.target.checked
                            ? null
                            : "",
                        })
                      }
                    />
                    No conozco el valor
                  </label>
                  <p className="text-xs text-muted">
                    Dejar vacío conserva valor desconocido. Escribe 0
                    para registrar un valor cero.
                  </p>
                </div>
                <Field
                  label="Marca"
                  value={form.brand ?? ""}
                  onChange={(brand) =>
                    update({ brand: brand || null })
                  }
                  maxLength={100}
                />
                <Field
                  label="Modelo"
                  value={form.model ?? ""}
                  onChange={(model) =>
                    update({ model: model || null })
                  }
                  maxLength={100}
                />
                <Field
                  label="Número de serie"
                  value={form.serialNumber ?? ""}
                  onChange={(serialNumber) =>
                    update({ serialNumber: serialNumber || null })
                  }
                  maxLength={120}
                />
                <Field
                  label="Notas"
                  multiline
                  value={form.notes ?? ""}
                  onChange={(notes) =>
                    update({ notes: notes || null })
                  }
                  maxLength={1000}
                />
              </>
            )}
            {mode === "transfer" && (
              <div className="sm:col-span-2">
                <Notice>
                  Se conserva el equipo, su valor y su historial. El
                  traslado no crea otra unidad.
                </Notice>
                <Field
                  label="Nota de traslado (opcional)"
                  value={note}
                  onChange={setNote}
                  maxLength={500}
                  multiline
                />
              </div>
            )}
            {form.status === "RETIRED" && (
              <div className="sm:col-span-2">
                <Notice>
                  El equipo seguirá en el historial y dejará de sumar
                  a la inversión activa.
                </Notice>
                <Field
                  label="Motivo de baja *"
                  value={form.retirementReason ?? ""}
                  onChange={(retirementReason) =>
                    update({
                      retirementReason: retirementReason || null,
                    })
                  }
                  maxLength={500}
                  multiline
                />
              </div>
            )}
          </fieldset>
        )}
      </div>
    </Modal>
  );
}
