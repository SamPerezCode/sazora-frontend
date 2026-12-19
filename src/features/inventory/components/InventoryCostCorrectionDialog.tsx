import { useCallback, useState } from "react";
import { useAppShell } from "../../../app/layout/shell-context";
import type { AuthSession } from "../../auth/types/auth.types";
import type { InventoryWorkspace } from "../services/inventory-location.service";
import {
  correctCost,
  costCorrectionInput,
  readCostEvents,
} from "../services/inventory-cost-correction.service";
import {
  canCorrectCost,
  correctionUnitCost,
  cost,
  money,
  multiply,
  quantity,
  fixed,
} from "../utils/inventory-value";
import { canRunInventoryAction } from "../utils/inventory-access";
import { unitLabels } from "../utils/inventory-format";
import { useInventoryQuery } from "../hooks/useInventoryQuery";
import { positive } from "../schemas/inventory-location.schema";
import {
  Choice,
  LocationChoice,
  Field,
  Notice,
  WriteModal,
} from "./InventoryLocationUI";
import type { ItemAction } from "./InventoryItemLocationDialog";

export function InventoryCostCorrectionDialog({
  action,
  workspace,
  currency,
  onClose,
  onSaved,
}: {
  action: ItemAction;
  workspace: InventoryWorkspace;
  currency: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { session } = useAppShell();
  const [locationId, setLocation] = useState(action.locationId);
  const [mode, setMode] = useState<"UNIT" | "TOTAL">("UNIT");
  const [input, setInput] = useState("");
  const [reason, setReason] = useState("");
  const [dirty, setDirty] = useState(false);
  const item = workspace.items.find((i) => i.id === action.itemId);
  const eligible = workspace.balances.filter(
    (b) => b.inventoryItemId === action.itemId && canCorrectCost(b)
  );
  const balance = eligible.find((b) => b.location.id === locationId);
  let unitCost = "";
  try {
    positive.parse(input);
    if (balance)
      unitCost = correctionUnitCost(
        mode,
        input,
        balance.currentStock
      );
  } catch {
    /* Preview waits for valid decimal input. */
  }
  const loader = useCallback(
    (current: AuthSession, signal: AbortSignal) =>
      readCostEvents(current, signal, action.itemId!, locationId),
    [action.itemId, locationId]
  );
  const history = useInventoryQuery(
    "cost-events:" + action.itemId + ":" + locationId,
    loader,
    0,
    undefined,
    "inventory.valuation.manage"
  );
  return (
    <WriteModal
      title="Corregir costo"
      dirty={dirty}
      onClose={onClose}
      onSaved={onSaved}
      prepare={() => {
        if (!canRunInventoryAction(session, "cost-correction"))
          throw new Error("No tienes permiso para corregir costos.");
        if (!balance || !item)
          throw new Error(
            "Selecciona una ubicación con existencias positivas ya valoradas."
          );
        positive.parse(input);
        const unitCost = correctionUnitCost(
          mode,
          input,
          balance.currentStock
        );
        if (fixed(unitCost) === fixed(balance.averageUnitCost!))
          throw new Error("El costo nuevo coincide con el actual.");
        const body = costCorrectionInput.parse({
          idempotencyKey: crypto.randomUUID(),
          unitCost,
          expectedQuantity: balance.currentStock,
          expectedUnitCost: balance.averageUnitCost,
          expectedInventoryValue: balance.inventoryValue,
          reason,
        });
        return {
          description: (
            <div className="grid gap-3">
              <p>
                {item.name} · {balance.location.name}
              </p>
              <p>
                Existencia que se conserva:{" "}
                {quantity(balance.currentStock, item.baseUnit)}.
              </p>
              <p>
                Costo anterior:{" "}
                {cost(
                  balance.averageUnitCost,
                  item.baseUnit,
                  currency
                )}
                . Nuevo costo:{" "}
                {cost(unitCost, item.baseUnit, currency)}.
              </p>
              <p>
                Valor anterior:{" "}
                {money(balance.inventoryValue, currency)}. Nuevo
                valor:{" "}
                {money(
                  multiply(balance.currentStock, unitCost),
                  currency
                )}
                .
              </p>
              <p>Motivo: {body.reason}</p>
              <Notice>
                La corrección afecta al inventario actual. Los costos
                de compras, producciones y ventas anteriores se
                conservan.
              </Notice>
            </div>
          ),
          save: (signal: AbortSignal) =>
            correctCost(session, signal, item.id, locationId, body),
        };
      }}
    >
      <p>
        {item?.name} · {item?.sku ?? "Sin SKU"}
      </p>
      <LocationChoice
        dirty={dirty}
        label="Ubicación"
        value={locationId}
        options={eligible.map((b) => ({
          value: b.location.id,
          label: b.location.name + " · " + b.location.code,
        }))}
        onValueChange={(value) => {
          setLocation(value);
          setInput("");
          setDirty(true);
        }}
      />
      {!eligible.length && (
        <Notice>
          No hay existencias positivas valoradas disponibles para
          corregir.
        </Notice>
      )}
      {balance && item && (
        <>
          <p>
            Existencia actual:{" "}
            {quantity(balance.currentStock, item.baseUnit)}.
          </p>
          <p>
            Costo promedio actual:{" "}
            {cost(balance.averageUnitCost, item.baseUnit, currency)}.
          </p>
          <p>
            Valor actual: {money(balance.inventoryValue, currency)}.
          </p>
          <Choice
            label="Importe que vas a ingresar"
            value={mode}
            options={[
              { value: "UNIT", label: "Costo por unidad base" },
              {
                value: "TOTAL",
                label: "Valor total de la existencia actual",
              },
            ]}
            onValueChange={(value) => {
              setMode(value as "UNIT" | "TOTAL");
              setInput("");
              setDirty(true);
            }}
          />
          <Field
            label={
              mode === "UNIT"
                ? "Nuevo costo por " +
                  unitLabels[item.baseUnit].toLowerCase()
                : "Nuevo valor total de " +
                  quantity(balance.currentStock, item.baseUnit)
            }
            value={input}
            decimal
            onChange={(value) => {
              setInput(value);
              setDirty(true);
            }}
          />
          {unitCost && (
            <Notice>
              Nuevo costo: {cost(unitCost, item.baseUnit, currency)}.
              Valor resultante:{" "}
              {money(
                multiply(balance.currentStock, unitCost),
                currency
              )}
              .
            </Notice>
          )}
        </>
      )}
      <Field
        label="Motivo obligatorio"
        value={reason}
        multiline
        maxLength={500}
        onChange={(value) => {
          setReason(value);
          setDirty(true);
        }}
      />
      <Notice>
        Las cantidades no cambian. Revisa el costo por unidad y el
        valor total antes de confirmar.
      </Notice>
      {!!locationId && (
        <details>
          <summary>
            Historial de costos de esta ubicación (últimos 50)
          </summary>
          {history.pending && <p>Cargando historial…</p>}
          {history.error && <Notice>{history.error}</Notice>}
          {history.data?.map((event) => (
            <div key={event.id} className="py-3">
              <strong>
                {event.eventType === "COST_CORRECTION"
                  ? "Corrección de costo"
                  : "Valoración inicial"}
              </strong>
              <p>
                {new Intl.DateTimeFormat("es-CO", {
                  dateStyle: "short",
                  timeStyle: "short",
                  timeZone: "America/Bogota",
                }).format(new Date(event.createdAt))}{" "}
                · Responsable #{event.createdByMembershipId}
              </p>
              <p>
                Costo:{" "}
                {money(event.previousAverageUnitCost, currency)} →{" "}
                {money(event.newAverageUnitCost, currency)}. Valor:{" "}
                {money(event.previousInventoryValue, currency)} →{" "}
                {money(event.newInventoryValue, currency)}.
              </p>
              <p>{event.reason}</p>
            </div>
          ))}
          {history.data?.length === 0 && (
            <p>Sin valoraciones registradas.</p>
          )}
        </details>
      )}
    </WriteModal>
  );
}
