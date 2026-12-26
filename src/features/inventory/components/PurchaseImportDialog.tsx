import { useEffect, useRef, useState } from "react";
import { useAppShell } from "../../../app/layout/shell-context";
import type { InventoryWorkspace } from "../services/inventory-location.service";
import {
  downloadPurchaseImportTemplate,
  previewPurchaseImport,
  savePurchaseImport,
  type PurchaseImportPreview,
} from "../services/purchase-import.service";
import { add, cost, money, quantity } from "../utils/inventory-value";
import { LocationChoice, Notice, WriteModal } from "./InventoryLocationUI";
import { Button } from "./InventoryButton";

export function PurchaseImportDialog({
  workspace,
  currency,
  locationId: initialLocation,
  onClose,
  onSaved,
  onBack,
}: {
  workspace: InventoryWorkspace;
  currency: string;
  locationId: string;
  onClose: () => void;
  onSaved: () => void;
  onBack: () => void;
}) {
  const { session } = useAppShell();
  const [locationId, setLocation] = useState(initialLocation);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PurchaseImportPreview | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const key = useRef("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  function reset() {
    controller.current?.abort();
    setChecking(false);
    setPreview(null);
    setError("");
    key.current = "";
  }
  async function check() {
    if (!file || !locationId || checking) return;
    const request = new AbortController();
    controller.current = request;
    setChecking(true);
    setError("");
    setPreview(null);
    try {
      const result = await previewPurchaseImport(
        session,
        file,
        locationId,
        request.signal,
      );
      if (!request.signal.aborted) {
        setPreview(result);
        key.current = crypto.randomUUID();
      }
    } catch (cause) {
      if (!request.signal.aborted)
        setError(
          cause instanceof Error
            ? cause.message
            : "No fue posible revisar el Excel.",
        );
    } finally {
      if (controller.current === request) setChecking(false);
    }
  }
  async function download() {
    const request = new AbortController();
    controller.current = request;
    setChecking(true);
    setError("");
    try {
      const blob = await downloadPurchaseImportTemplate(
        session,
        request.signal,
      );
      if (request.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "plantilla-compras-inventario.xlsx";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      if (!request.signal.aborted)
        setError(
          cause instanceof Error
            ? cause.message
            : "No fue posible descargar la plantilla.",
        );
    } finally {
      if (controller.current === request) setChecking(false);
    }
  }
  return (
    <WriteModal
      title="Registrar compra desde Excel"
      wide
      dirty={!!file}
      onClose={onClose}
      onSaved={onSaved}
      onBack={onBack}
      submitLabel="Revisar y confirmar"
      prepare={() => {
        if (
          !file ||
          checking ||
          !preview?.valid ||
          preview.errors.length ||
          !preview.rows.length ||
          !key.current
        )
          throw Error(
            "Selecciona un archivo y revisa sus datos antes de confirmar.",
          );
        const selected = file;
        const reviewed = preview;
        const idempotencyKey = key.current;
        return {
          description: (
            <div className="grid gap-3">
              <p>
                Se registrará una compra con{" "}
                <strong>{reviewed.rows.length} líneas</strong> en{" "}
                {workspace.locations.find((x) => x.id === locationId)?.name}.
              </p>
              <p>
                Valor neto de la compra:{" "}
                <strong>
                  {money(
                    add(...reviewed.rows.map((row) => row.totalCost)),
                    currency,
                  )}
                </strong>
                .
              </p>
              <p>
                Si una fila falla, no se registra la compra ni se modifican los
                saldos. Esta operación no registra un pago en caja.
              </p>
            </div>
          ),
          save: (signal: AbortSignal) =>
            savePurchaseImport(
              session,
              selected,
              reviewed,
              idempotencyKey,
              signal,
            ),
        };
      }}
    >
      <Notice>
        Descarga la plantilla y llena la hoja Compras. Usa SKU y presentaciones
        existentes. Escribe el costo bruto total de cada línea; calculamos la
        cantidad y el costo por unidad base. Un archivo corresponde a una
        compra, con el mismo proveedor, referencia y fecha en todas las líneas.
      </Notice>
      <div>
        <Button
          variant="soft"
          disabled={checking}
          onClick={() => void download()}
        >
          Descargar plantilla Excel
        </Button>
      </div>
      <LocationChoice
        label="Ubicación"
        dirty={false}
        value={locationId}
        options={workspace.locations.map((x) => ({
          value: x.id,
          label: x.name + " · " + x.code,
        }))}
        disabled={checking}
        onValueChange={(value) => {
          reset();
          setLocation(value);
        }}
      />
      <label className="grid gap-2 text-sm text-heading">
        Archivo Excel (.xlsx, máximo 2 MB)
        <input
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          disabled={checking}
          className="w-full rounded-xl border border-outline bg-surface p-3"
          onChange={(event) => {
            reset();
            setFile(event.target.files?.[0] ?? null);
          }}
        />
      </label>
      <div>
        <Button
          variant="soft"
          loading={checking}
          disabled={!file || !locationId || checking}
          onClick={() => void check()}
        >
          Revisar archivo
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {preview && (
        <section className="grid gap-3">
          <p className="text-sm text-heading">
            {preview.rows.length} líneas revisadas.{" "}
            {preview.valid
              ? "Listos para confirmar."
              : "Corrige el archivo y vuelve a revisarlo."}
          </p>
          {!!preview.errors.length && (
            <div
              role="alert"
              className="rounded-xl border border-danger/40 p-3 text-sm text-danger"
            >
              <ul className="list-disc pl-5">
                {preview.errors.map((issue, index) => (
                  <li key={index}>
                    Fila {issue.row}: {issue.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="overflow-x-auto rounded-xl border border-outline">
            <table className="w-full text-left text-sm">
              <thead className="bg-secondary">
                <tr>
                  {[
                    "SKU",
                    "Artículo",
                    "Presentación",
                    "Cantidad recibida",
                    "Costo total",
                    "Costo por unidad base",
                  ].map((label) => (
                    <th key={label} className="p-3 font-medium">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.rows.slice(0, 100).map((row) => (
                  <tr key={row.rowNumber} className="border-t border-outline">
                    <td className="p-3">{row.sku}</td>
                    <td className="p-3">{row.name}</td>
                    <td className="p-3">{row.presentationName}</td>
                    <td className="whitespace-nowrap p-3">
                      {quantity(row.openingQuantity, row.baseUnit)}
                    </td>
                    <td className="whitespace-nowrap p-3">
                      {money(row.totalCost, currency)}
                    </td>
                    <td className="whitespace-nowrap p-3">
                      {cost(row.unitCost, row.baseUnit, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.rows.length > 100 && (
            <p className="text-sm text-muted">
              Vista previa de los primeras 100 líneas. Se importarán los{" "}
              {preview.rows.length} revisados.
            </p>
          )}
        </section>
      )}
    </WriteModal>
  );
}
