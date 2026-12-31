import { useRef, useState } from "react";
import { Plus, Trash2, Save } from "lucide-react";
import { SearchableSelectField } from "../../../components/forms/SearchableSelectField";
import { Button } from "../components/InventoryButton";
import { Choice, Field, Notice } from "../components/InventoryLocationUI";
import type { AuthSession } from "../../auth/types/auth.types";
import {
  bogotaToday,
  saveDailyRecords,
  type DailyCatalog,
  type DailyLine,
  type DailyRecord,
  type DailySave,
} from "../services/daily-production.service";

type Draft = DailyLine & {
  key: string;
  selection: string;
  openingQuantity: string;
  closingQuantity: string;
};
const blank = (): Draft => ({
  key: crypto.randomUUID(),
  productId: "",
  version: 0,
  presentationName: null,
  unitsPerPackage: "1",
  quantity: "",
  openingQuantity: "",
  closingQuantity: "",
  notes: "",
  selection: "unit",
});
const integer = (s: string) => /^(?:0|[1-9]\d{0,6})$/.test(s);
export function DailyProductionEditor({
  session,
  catalog,
  initial,
  defaultLocationId,
  onSaved,
  onClose,
}: {
  session: AuthSession;
  catalog: DailyCatalog;
  initial: DailyRecord | null;
  defaultLocationId: string;
  onSaved: (date: string, locationId: string) => void;
  onClose: () => void;
}) {
  const [date, setDate] = useState(initial?.date ?? bogotaToday());
  const [locationId, setLocation] = useState(
    initial?.locationId ?? defaultLocationId,
  );
  const [lines, setLines] = useState<Draft[]>(() =>
    initial
      ? [
          {
            key: crypto.randomUUID(),
            productId: initial.productId,
            version: initial.version,
            presentationName: initial.presentationName,
            unitsPerPackage: String(initial.unitsPerPackage),
            quantity: String(initial.quantity),
            openingQuantity:
              initial.openingQuantity === null
                ? ""
                : String(initial.openingQuantity),
            closingQuantity:
              initial.closingQuantity === null
                ? ""
                : String(initial.closingQuantity),
            notes: initial.notes,
            selection: initial.presentationName ?? "unit",
          },
        ]
      : [blank()],
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const pending = useRef<DailySave | null>(null),
    flight = useRef(false);
  const patch = (key: string, change: Partial<Draft>) =>
    setLines((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...change } : row)),
    );
  async function save() {
    if (flight.current) return;
    setError("");
    if (!date || !locationId) {
      setError("Selecciona la fecha y la ubicación.");
      return;
    }
    if (!uncertain) {
      if (new Set(lines.map((l) => l.productId)).size !== lines.length) {
        setError(
          "Selecciona cada producto una sola vez e indica su total del día.",
        );
        return;
      }
      for (const row of lines) {
        if (
          !row.productId ||
          !integer(row.quantity) ||
          ![row.openingQuantity, row.closingQuantity].every(
            (s) => s === "" || integer(s),
          )
        ) {
          setError(
            "Selecciona los productos y escribe cantidades enteras. Los conteos opcionales pueden quedar vacíos.",
          );
          return;
        }
        const factor = Number(row.unitsPerPackage);
        if (
          !Number.isInteger(factor) ||
          factor < 1 ||
          factor > 1000000 ||
          (row.selection !== "unit" &&
            (!row.presentationName?.trim() || factor < 2))
        ) {
          setError(
            "Indica el nombre del paquete y cuántas unidades contiene (mínimo 2).",
          );
          return;
        }
        if (
          [row.quantity, row.openingQuantity, row.closingQuantity].some(
            (q) => Number(q) * factor > 1000000000,
          )
        ) {
          setError("La cantidad supera el máximo permitido.");
          return;
        }
      }
      pending.current = {
        idempotencyKey: crypto.randomUUID(),
        date,
        locationId,
        lines: lines.map(
          ({
            productId,
            version,
            presentationName,
            unitsPerPackage,
            quantity,
            openingQuantity,
            closingQuantity,
            notes,
          }) => ({
            productId,
            version,
            presentationName: presentationName?.trim() || null,
            unitsPerPackage,
            quantity,
            openingQuantity: openingQuantity === "" ? null : openingQuantity,
            closingQuantity: closingQuantity === "" ? null : closingQuantity,
            notes,
          }),
        ),
      };
    }
    if (!pending.current) return;
    flight.current = true;
    setBusy(true);
    try {
      const body = pending.current;
      await saveDailyRecords(session, body, new AbortController().signal);
      setUncertain(false);
      pending.current = null;
      onSaved(body.date, body.locationId);
    } catch (cause) {
      // Retain the identical intent on ambiguous failures; do not generate a
      // second request that could overwrite a successful first submission.
      const status =
        typeof cause === "object" && cause !== null && "status" in cause
          ? Number(cause.status)
          : 0;
      setUncertain(status === 0 || status >= 500);
      setError(
        cause instanceof Error
          ? cause.message
          : "No pudimos guardar la producción.",
      );
    } finally {
      flight.current = false;
      setBusy(false);
    }
  }
  const locked = busy || uncertain;
  return (
    <section className="dp-editor" aria-label="Registrar producción diaria">
      <div className="dp-editor-heading">
        <div>
          <h2>
            {initial ? "Editar total del día" : "Registrar producción del día"}
          </h2>
          <p>
            Escribe el total producido. Puedes guardar varios productos a la
            vez.
          </p>
        </div>
        <Button variant="ghost" disabled={locked} onClick={onClose}>
          Cancelar
        </Button>
      </div>
      <div className="dp-grid">
        <label className="dp-date">
          Fecha
          <input
            type="date"
            value={date}
            disabled={locked || !!initial}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <Choice
          label="Ubicación del registro"
          value={locationId}
          disabled={locked || !!initial}
          onValueChange={setLocation}
          options={catalog.locations.map((l) => ({
            value: l.id,
            label: l.name,
          }))}
          placeholder="Selecciona una ubicación"
        />
      </div>
      <div className="dp-lines">
        {lines.map((row, index) => {
          const product = catalog.products.find((p) => p.id === row.productId);
          const options = catalog.products.map((p) => ({
            value: p.id,
            label: p.name + (p.categoryName ? " · " + p.categoryName : ""),
          }));
          if (initial && !product)
            options.push({
              value: initial.productId,
              label: initial.productName,
            });
          const presentations = product?.presentations ?? [];
          const names = presentations.map((p) => p.name);
          if (
            row.presentationName &&
            row.selection !== "new" &&
            !names.includes(row.presentationName)
          )
            names.push(row.presentationName);
          return (
            <article className="dp-line" key={row.key}>
              <div className="dp-line-top">
                <h3>Producto {index + 1}</h3>
                {lines.length > 1 && (
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={locked}
                    aria-label={"Quitar producto " + (index + 1)}
                    onClick={() =>
                      setLines((prev) => prev.filter((l) => l.key !== row.key))
                    }
                  >
                    <Trash2 size={17} />
                  </Button>
                )}
              </div>
              <div className="dp-product-grid">
                <SearchableSelectField
                  label="Producto del menú"
                  value={row.productId}
                  options={options}
                  disabled={locked || !!initial}
                  onValueChange={(productId) =>
                    patch(row.key, { ...blank(), key: row.key, productId })
                  }
                  searchPlaceholder="Buscar producto o categoría…"
                  placeholder="Busca y selecciona un producto"
                />
                <Choice
                  label="Registrar en"
                  value={row.selection}
                  disabled={locked}
                  options={[
                    { value: "unit", label: "Unidades" },
                    ...names.map((name) => ({ value: name, label: name })),
                    { value: "new", label: "Nuevo paquete…" },
                  ]}
                  onValueChange={(selection) => {
                    const p = presentations.find((s) => s.name === selection);
                    patch(row.key, {
                      selection,
                      presentationName:
                        selection === "unit"
                          ? null
                          : selection === "new"
                            ? ""
                            : selection,
                      unitsPerPackage:
                        selection === "unit"
                          ? "1"
                          : p
                            ? String(p.unitsPerPackage)
                            : row.unitsPerPackage,
                      quantity: "",
                      openingQuantity: "",
                      closingQuantity: "",
                    });
                  }}
                />
              </div>
              {row.selection === "new" && (
                <div className="dp-grid">
                  <Field
                    label="Nombre del paquete"
                    placeholder="Ej. Paquete de 6 panes"
                    value={row.presentationName ?? ""}
                    disabled={locked}
                    onChange={(presentationName) =>
                      patch(row.key, { presentationName })
                    }
                    maxLength={80}
                  />
                  <Field
                    label="Unidades por paquete"
                    value={row.unitsPerPackage}
                    disabled={locked}
                    decimal
                    onChange={(unitsPerPackage) =>
                      patch(row.key, { unitsPerPackage })
                    }
                  />
                </div>
              )}
              <div className="dp-quantity-grid">
                <Field
                  label={
                    row.selection === "unit"
                      ? "Unidades producidas"
                      : "Paquetes producidos"
                  }
                  value={row.quantity}
                  placeholder="0"
                  disabled={locked}
                  decimal
                  onChange={(quantity) => patch(row.key, { quantity })}
                />
                <p className="dp-equivalent">
                  <strong>
                    {Number.isFinite(
                      Number(row.quantity) * Number(row.unitsPerPackage),
                    )
                      ? (
                          Number(row.quantity) * Number(row.unitsPerPackage)
                        ).toLocaleString("es-CO")
                      : "—"}
                  </strong>{" "}
                  unidades en total
                  {row.selection !== "unit" && (
                    <small>{row.unitsPerPackage} unidades por paquete</small>
                  )}
                </p>
              </div>
              <details
                className="dp-optional"
                open={
                  row.openingQuantity !== "" ||
                  row.closingQuantity !== "" ||
                  row.notes !== ""
                    ? true
                    : undefined
                }
              >
                <summary>Conteos inicial y final · opcionales</summary>
                <div className="dp-grid">
                  <Field
                    label={
                      row.selection === "unit"
                        ? "Unidades al iniciar"
                        : "Paquetes al iniciar"
                    }
                    value={row.openingQuantity}
                    disabled={locked}
                    decimal
                    placeholder="Sin registrar"
                    onChange={(openingQuantity) =>
                      patch(row.key, { openingQuantity })
                    }
                  />
                  <Field
                    label={
                      row.selection === "unit"
                        ? "Unidades al terminar"
                        : "Paquetes al terminar"
                    }
                    value={row.closingQuantity}
                    disabled={locked}
                    decimal
                    placeholder="Sin registrar"
                    onChange={(closingQuantity) =>
                      patch(row.key, { closingQuantity })
                    }
                  />
                </div>
                <Field
                  label="Notas (opcional)"
                  value={row.notes}
                  disabled={locked}
                  onChange={(notes) => patch(row.key, { notes })}
                  maxLength={1000}
                />
              </details>
            </article>
          );
        })}
      </div>
      {error && (
        <div role="alert" className="dp-error">
          {error}
        </div>
      )}
      {uncertain && (
        <Notice>
          La conexión no confirmó el resultado. Reintenta este mismo guardado
          para comprobarlo sin duplicarlo. Si cierras la página, revisa el
          listado antes de volver a registrar.
        </Notice>
      )}
      <div className="dp-editor-footer">
        {!initial && (
          <Button
            variant="soft"
            disabled={locked || lines.length >= 100}
            onClick={() => setLines((prev) => [...prev, blank()])}
          >
            <Plus size={17} />
            Agregar producto
          </Button>
        )}
        <Button loading={busy} onClick={() => void save()}>
          <Save size={17} />
          {uncertain ? "Reintentar guardado" : "Guardar producción"}
        </Button>
      </div>
    </section>
  );
}
