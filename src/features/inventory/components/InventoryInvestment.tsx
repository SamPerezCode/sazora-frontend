import type { Investment } from "../schemas/investment.schema";
import { money } from "../utils/inventory-value";
import { Notice, DataTable } from "./InventoryLocationUI";

const labels: Record<string, string> = {
  OVEN: "Hornos",
  MACHINERY: "Maquinaria",
  FURNITURE: "Muebles",
  TOOL: "Herramientas",
  OTHER: "Otros",
  RAW_MATERIAL: "Materias primas",
  FINISHED_GOOD: "Productos terminados",
  RESALE_GOOD: "Productos para reventa",
  SEMI_FINISHED: "Productos en proceso",
};
export function InventoryInvestment({
  investment: v,
  currency,
  comparison = true,
}: {
  investment: Investment;
  currency: string;
  comparison?: boolean;
}) {
  const cash = (value: string) => money(value, currency);
  const metrics = [
    [
      v.isComplete ? "Inversión registrada" : "Valor conocido",
      v.isComplete ? v.totalRecordedValue : v.knownRecordedValue,
    ],
    [
      v.stockValue === null
        ? "Valor conocido de existencias"
        : "Valor de existencias",
      v.stockValue ?? v.knownStockValue,
    ],
    [
      v.equipmentAcquisitionValue === null
        ? "Valor conocido de equipos"
        : "Valor de adquisición de equipos",
      v.equipmentAcquisitionValue ?? v.knownEquipmentAcquisitionValue,
    ],
    ["Equipos activos", String(v.activeAssetCount)],
  ];
  return (
    <section
      className="grid min-w-0 gap-4"
      aria-label="Inversión actual"
    >
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map(([label, value], index) => (
          <div
            key={label}
            className="rounded-2xl border border-outline bg-surface p-5"
          >
            <p className="text-sm text-muted">{label}</p>
            <strong className="mt-2 block text-2xl text-heading">
              {index === 3
                ? value
                : value === null
                  ? "Sin valorar"
                  : cash(value!)}
            </strong>
          </div>
        ))}
      </div>
      {!v.isComplete && (
        <Notice>
          <strong>Valoración incompleta.</strong> Faltan{" "}
          {v.unvaluedStockCount}{" "}
          {v.unvaluedStockCount === 1 ? "existencia" : "existencias"}{" "}
          y {v.unvaluedAssetCount}{" "}
          {v.unvaluedAssetCount === 1
            ? "equipo por valorar"
            : "equipos por valorar"}
          . Los importes conocidos conservan los valores registrados.
        </Notice>
      )}
      <p className="text-xs text-muted">
        Valor actual: existencias más adquisición de equipos activos.
        Las compras históricas y los costos de producción no se
        vuelven a sumar. Los equipos dados de baja quedan excluidos.
      </p>
      {comparison && (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            {[
              ["Existencias por tipo", v.byItemType],
              ["Equipos por categoría", v.byAssetCategory],
            ].map(([title, raw]) => (
              <section
                key={title as string}
                className="rounded-2xl border border-outline bg-surface p-4"
              >
                <h3 className="mb-3 font-semibold">
                  {title as string}
                </h3>
                {(raw as Investment["byItemType"]).map((row) => (
                  <div
                    key={row.category}
                    className="flex justify-between gap-3 border-t border-outline py-3 text-sm"
                  >
                    <span>
                      {labels[row.category] ?? row.category} ·{" "}
                      {row.itemCount}
                    </span>
                    <span>
                      {cash(row.value ?? row.knownValue)}
                      {row.value === null && (
                        <small className="block text-accent">
                          Valor conocido · {row.unvaluedCount} sin
                          valorar
                        </small>
                      )}
                    </span>
                  </div>
                ))}
              </section>
            ))}
          </div>
          <h3 className="font-semibold">Comparación por ubicación</h3>
          <DataTable
            headers={[
              "Ubicación",
              "Existencias",
              "Equipos activos",
              "Inversión registrada",
              "Valoración",
            ]}
          >
            {v.byLocation.map((row) => (
              <tr key={row.location.id}>
                <td>
                  {row.location.name} · {row.location.code}
                </td>
                <td>
                  {cash(row.stockValue ?? row.knownStockValue)}
                  {row.stockValue === null && (
                    <small className="block text-muted">
                      Valor conocido
                    </small>
                  )}
                </td>
                <td>
                  {cash(
                    row.equipmentAcquisitionValue ??
                      row.knownEquipmentAcquisitionValue
                  )}{" "}
                  · {row.activeAssetCount}
                  {row.equipmentAcquisitionValue === null && (
                    <small className="block text-muted">
                      Valor conocido
                    </small>
                  )}
                </td>
                <td>
                  {row.isComplete ? (
                    cash(row.totalRecordedValue!)
                  ) : (
                    <>
                      {cash(row.knownRecordedValue)}
                      <small className="block text-muted">
                        Valor conocido
                      </small>
                    </>
                  )}
                </td>
                <td>
                  {row.isComplete
                    ? "Completa"
                    : `Incompleta · ${row.unvaluedStockCount} existencias y ${row.unvaluedAssetCount} equipos sin valorar`}
                </td>
              </tr>
            ))}
          </DataTable>
        </>
      )}
    </section>
  );
}
