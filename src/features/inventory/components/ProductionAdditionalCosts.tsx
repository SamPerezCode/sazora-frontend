import { Plus, Trash2 } from "lucide-react";
import { Button } from "./InventoryButton";
import { Choice, Field, Notice } from "./InventoryLocationUI";
import {
  additionalCostTotal,
  type AdditionalCost,
  type ProductionCostSummary,
} from "../schemas/production-cost.schema";
import { add } from "../utils/inventory-value";
import { cash as money } from "./production/utils/production.utils";

export function ProductionAdditionalCosts({
  value,
  onChange,
  disabled = false,
  currency,
  materialCost,
}: {
  value: AdditionalCost[];
  onChange?: (lines: AdditionalCost[]) => void;
  disabled?: boolean;
  currency: string;
  materialCost?: string | null;
}) {
  const total = additionalCostTotal(value);
  const editable = !!onChange && !disabled;
  const update = (index: number, patch: Partial<AdditionalCost>) =>
    onChange?.(
      value.map((row, i) =>
        i === index ? { ...row, ...patch } : row
      )
    );
  return (
    <section
      className="grid min-w-0 gap-4 rounded-2xl border border-outline bg-surface p-4"
      aria-label="Otros costos de producción"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold">
            Otros costos de producción
          </h3>
          <p className="text-xs text-muted">
            Costos del lote completo, adicionales a los insumos.
          </p>
        </div>
        {onChange && (
          <Button
            size="compact"
            variant="secondary"
            disabled={!editable || value.length >= 50}
            onClick={() =>
              onChange([
                ...value,
                {
                  concept: "",
                  amount: "",
                  costType: "ACTUAL",
                  notes: null,
                },
              ])
            }
          >
            <Plus size={16} />
            Agregar costo
          </Button>
        )}
      </div>
      {value.map((row, index) => (
        <div
          key={index}
          className="grid gap-3 border-t border-outline pt-3"
        >
          <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_9rem_9rem_auto]">
            <Field
              label="Concepto"
              value={row.concept}
              onChange={(concept) => update(index, { concept })}
              maxLength={120}
              disabled={!editable}
            />
            <Field
              label="Valor total del lote"
              value={row.amount}
              onChange={(amount) => update(index, { amount })}
              decimal
              disabled={!editable}
            />
            <Choice
              label="Tipo"
              value={row.costType}
              onValueChange={(costType) =>
                update(index, {
                  costType: costType as AdditionalCost["costType"],
                })
              }
              disabled={!editable}
              options={[
                { value: "ACTUAL", label: "Real" },
                { value: "ESTIMATED", label: "Estimado" },
              ]}
            />
            {onChange && (
              <Button
                aria-label={`Eliminar costo ${index + 1}`}
                variant="ghost"
                disabled={!editable}
                onClick={() =>
                  onChange(value.filter((_, i) => i !== index))
                }
              >
                <Trash2 size={17} />
              </Button>
            )}
          </div>
          <Field
            label="Nota (opcional)"
            value={row.notes ?? ""}
            onChange={(notes) =>
              update(index, { notes: notes || null })
            }
            maxLength={500}
            disabled={!editable}
          />
        </div>
      ))}
      {!value.length && (
        <p className="text-sm text-muted">
          Sin otros costos registrados.
        </p>
      )}
      <Notice>
        Los valores corresponden al lote completo y no se multiplican
        por la cantidad de lotes. Registrar estos costos no registra
        un pago en caja.
      </Notice>
      <div className="flex flex-wrap justify-between gap-3 text-sm">
        <span>
          Otros costos:{" "}
          <strong>
            {total === null
              ? "Revisa los importes"
              : money(total, currency)}
          </strong>
        </span>
        {materialCost !== undefined && (
          <span>
            Total de producción:{" "}
            <strong>
              {materialCost === null || total === null
                ? "Pendiente de valorar insumos"
                : money(add(materialCost, total), currency)}
            </strong>
          </span>
        )}
        {value.some((row) => row.costType === "ESTIMATED") && (
          <span className="text-accent">
            Incluye costos estimados
          </span>
        )}
      </div>
    </section>
  );
}

export function ProductionCostBreakdown({
  summary,
  costs,
  currency,
  completed,
}: {
  summary: ProductionCostSummary | null | undefined;
  costs: AdditionalCost[];
  currency: string;
  completed: boolean;
}) {
  return (
    <section className="grid gap-4" aria-label="Desglose de costos">
      <h3 className="font-semibold">Costos de producción</h3>
      {summary ? (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              ["Insumos consumidos", summary.materialCost],
              ["Otros costos", summary.additionalCost],
              ["Costo total de producción", summary.totalCost],
            ].map(([label, value]) => (
              <div
                key={label}
                className="rounded-xl border border-outline bg-surface p-4"
              >
                <p className="text-xs text-muted">{label}</p>
                <strong className="mt-1 block text-xl">
                  {money(value, currency)}
                </strong>
              </div>
            ))}
          </div>
          {summary.hasEstimatedCosts && (
            <Notice>
              Incluye costos estimados:{" "}
              {money(summary.estimatedAdditionalCost, currency)}. El
              desglose conserva los valores registrados al confirmar.
            </Notice>
          )}
        </>
      ) : (
        <Notice>
          {completed
            ? "Desglose no registrado para esta producción histórica."
            : "Aún no hay costo definitivo. Se calculará al completar la producción."}
        </Notice>
      )}
      {costs.length > 0 && (
        <ProductionAdditionalCosts
          value={costs}
          currency={currency}
        />
      )}
    </section>
  );
}
