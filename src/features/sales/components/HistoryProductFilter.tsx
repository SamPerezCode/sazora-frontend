import { X } from "lucide-react";
import { SearchableSelectField } from "../../../components/forms/SearchableSelectField";
import type { HistoryProduct } from "../services/sales-history-products.service";
import "../history-product-filter.css";

export function HistoryProductFilter({
  products,
  selected,
  onChange,
  loading,
  error,
  onRetry,
}: {
  products: HistoryProduct[];
  selected: string[];
  onChange: (ids: string[]) => void;
  loading: boolean;
  error: string;
  onRetry: () => void;
}) {
  return (
    <section className="hp-filter" aria-label="Filtrar historial por productos">
      <SearchableSelectField
        label="Productos"
        value=""
        placeholder={
          loading ? "Cargando productos…" : "Buscar y agregar productos"
        }
        searchPlaceholder="Buscar producto…"
        disabled={loading || selected.length >= 50}
        options={products
          .filter((p) => !selected.includes(p.id))
          .map((p) => ({
            value: p.id,
            label: p.name + (p.isActive ? "" : " (inactivo)"),
          }))}
        onValueChange={(id) => {
          if (id && !selected.includes(id)) onChange([...selected, id]);
        }}
      />
      <div className="hp-selected">
        <p>
          {selected.length
            ? "Órdenes que contienen al menos uno de estos productos."
            : "Todos los productos. Selecciona uno o varios para buscar órdenes."}
        </p>
        {!!selected.length && (
          <div className="hp-chips">
            {selected.map((id) => {
              const name =
                products.find((p) => p.id === id)?.name ?? "Producto #" + id;
              return (
                <button
                  type="button"
                  className="hp-chip"
                  key={id}
                  onClick={() =>
                    onChange(selected.filter((value) => value !== id))
                  }
                  aria-label={"Quitar filtro " + name}
                >
                  <span>{name}</span>
                  <X size={14} aria-hidden />
                </button>
              );
            })}
            <button
              type="button"
              className="hp-clear"
              onClick={() => onChange([])}
            >
              Limpiar productos
            </button>
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="hp-error">
          {error}{" "}
          <button type="button" onClick={onRetry}>
            Reintentar productos
          </button>
        </p>
      )}
    </section>
  );
}
