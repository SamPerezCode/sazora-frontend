import { Notice, DataTable } from "../../../InventoryLocationUI";
import type { Unit } from "../../../../utils/inventory-value";
import { cash as money, cost } from "../../utils/production.utils";
import type { estimate } from "../../utils/production.utils";

export function ProductionCostProjection({
  preview,
  outputs,
  currency,
}: {
  preview: ReturnType<typeof estimate>;
  outputs: {
    inventoryItemId: string;
    inventoryItemName: string;
    baseUnit: Unit;
  }[];
  currency: string;
}) {
  return (
    <section className="grid gap-3">
      <Notice>
        Costos calculados como proyección. El costo definitivo se
        guarda al completar. El promedio de inventario combina las
        existencias previas con el lote nuevo.
      </Notice>
      <div className="grid gap-3 sm:grid-cols-2">
        {[
          ["Costo de insumos", preview.material],
          ["Costo total de producción", preview.total],
        ].map(([label, value]) => (
          <div
            className="rounded-xl border border-outline p-4"
            key={label}
          >
            <p className="text-xs text-muted">{label}</p>
            <strong className="text-xl">
              {money(value, currency)}
            </strong>
          </div>
        ))}
      </div>
      {preview.material === null && (
        <Notice>
          Hay insumos sin valoración. Debes registrar sus costos antes
          de confirmar la producción.
        </Notice>
      )}
      <DataTable
        headers={[
          "Producto obtenido",
          "Costo asignado",
          "Costo unitario del lote",
          "Nuevo promedio de inventario",
        ]}
      >
        {preview.outputs.map((row) => {
          const item = outputs.find(
            (item) => item.inventoryItemId === row.id
          )!;
          return (
            <tr key={row.id}>
              <td>{item.inventoryItemName}</td>
              <td>{money(row.value, currency)}</td>
              <td>{cost(row.unitCost, item.baseUnit, currency)}</td>
              <td>{cost(row.average, item.baseUnit, currency)}</td>
            </tr>
          );
        })}
      </DataTable>
    </section>
  );
}
