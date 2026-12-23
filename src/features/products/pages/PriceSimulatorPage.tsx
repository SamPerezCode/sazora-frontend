import { useEffect, useState } from "react";
import { Calculator, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useAppShell } from "../../../app/layout/shell-context";
import { TextField } from "../../../components/forms/TextField";
import { SelectField } from "../../../components/forms/SelectField";
import { Button } from "../../../components/ui/Button";
import { Pagination } from "../../../components/ui/Pagination";
import { Alert } from "../../../components/feedback/Alert";
import { hasPermission } from "../../auth/utils/permissions";
import type { AuthSession } from "../../auth/types/auth.types";
import {
  loadPriceSimulator,
  type PriceSimulatorData,
} from "../services/price-simulator.service";
import {
  inventoryProductCost,
  recipeProductCost,
  parseSimulationNumber,
  suggestedPrice,
  priceMetrics,
} from "../utils/price-simulator";

export function PriceSimulatorPage() {
  const { session } = useAppShell();
  if (!hasPermission(session, "catalog.manage"))
    return <Alert>No tienes acceso al simulador de precios.</Alert>;
  return (
    <Simulator
      key={JSON.stringify([
        session.business.id,
        session.membership.id,
        session.accessToken,
        session.authorization,
      ])}
      session={session}
    />
  );
}

function Simulator({ session }: { session: AuthSession }) {
  const [data, setData] = useState<PriceSimulatorData | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [location, setLocation] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [picker, setPicker] = useState("");
  const [first, setFirst] = useState("150");
  const [second, setSecond] = useState("150");
  const [sources, setSources] = useState<Record<string, string>>({});
  const [costs, setCosts] = useState<Record<string, string>>({});
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  useEffect(() => {
    const controller = new AbortController();
    loadPriceSimulator(session, controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        setData(next);
        setLocation(next.workspace?.locations[0]?.id ?? "");
        setError("");
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError("No se pudo cargar el catálogo del simulador.");
      });
    return () => controller.abort();
  }, [session, revision]);
  const panel =
    "rounded-2xl border border-outline bg-surface p-4 sm:p-6";
  if (error)
    return (
      <Alert>
        {error}
        <Button
          variant="secondary"
          onClick={() => setRevision(revision + 1)}
        >
          Reintentar
        </Button>
      </Alert>
    );
  if (!data)
    return (
      <div className={panel} role="status">
        Cargando productos y costos…
      </div>
    );
  const money = (value: number | string) =>
    new Intl.NumberFormat("es-CO", {
      style: "currency",
      currency: data.workspace?.metadata.currencyCode ?? "COP",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number(value));
  const percent = (value: number | null) =>
    value === null
      ? "—"
      : `${value.toLocaleString("es-CO", { maximumFractionDigits: 2 })} %`;
  const f1 = parseSimulationNumber(first);
  const f2 = parseSimulationNumber(second);
  const validFactors =
    f1 !== null &&
    f2 !== null &&
    Number(f1) > 0 &&
    Number(f2) > 0 &&
    Number(f1) <= 1000 &&
    Number(f2) <= 1000;
  const factor = validFactors
    ? (Number(f1) * Number(f2)) / 10000
    : null;
  const products = selected
    .map((id) => data.products.find((product) => product.id === id)!)
    .filter(Boolean);
  const currentPage = Math.min(
    page,
    Math.max(1, Math.ceil(products.length / pageSize))
  );
  function clearPrice(id: string) {
    setPrices((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
  }
  return (
    <div className="space-y-5 text-heading">
      <section className={panel}>
        <div className="flex items-center gap-3">
          <Calculator className="text-accent" aria-hidden="true" />
          <h2 className="text-xl font-semibold">
            Simulador de precios de venta y rentabilidad
          </h2>
        </div>
        <p className="mt-2 text-sm text-muted">
          Evalúa escenarios sin modificar los precios registrados. Los
          cambios de esta simulación se descartan al salir o recargar.
        </p>
        <div className="mt-5 grid gap-4 md:grid-cols-3">
          <TextField
            label="Primer factor (%)"
            inputMode="decimal"
            value={first}
            onChange={(event) => setFirst(event.target.value)}
            error={
              !f1 || Number(f1) <= 0 || Number(f1) > 1000
                ? "Introduce un factor mayor que 0 y hasta 1.000."
                : undefined
            }
          />
          <TextField
            label="Segundo factor (%)"
            inputMode="decimal"
            value={second}
            onChange={(event) => setSecond(event.target.value)}
            error={
              !f2 || Number(f2) <= 0 || Number(f2) > 1000
                ? "Introduce un factor mayor que 0 y hasta 1.000."
                : undefined
            }
          />
          <div className="rounded-xl bg-secondary/40 p-3">
            <p className="text-sm text-muted">Factor acumulado</p>
            <p className="text-2xl font-semibold">
              {factor === null
                ? "—"
                : `× ${factor.toLocaleString("es-CO", { maximumFractionDigits: 4 })}`}
            </p>
          </div>
        </div>
        <p className="mt-3 text-sm text-muted">
          150 % equivale a multiplicar por 1,50. Dos factores del 150
          % acumulan un incremento del 125 % sobre el costo y un
          margen bruto del 55,56 %.
        </p>
      </section>
      <section className={panel}>
        <div className="grid items-end gap-3 md:grid-cols-2 xl:grid-cols-[1fr_1fr_auto]">
          <SelectField
            label="Ubicación del costo"
            value={location}
            options={(data.workspace?.locations ?? []).map(
              (entry) => ({ value: entry.id, label: entry.name })
            )}
            placeholder="Sin inventario disponible"
            onValueChange={(value) => {
              setLocation(value);
              setPrices({});
            }}
          />
          <SelectField
            label="Seleccionar producto"
            searchable
            searchPlaceholder="Buscar por nombre o SKU"
            value={picker}
            placeholder="Busca un producto"
            options={data.products
              .filter((product) => !selected.includes(product.id))
              .map((product) => ({
                value: product.id,
                label: `${product.name}${product.sku ? ` · ${product.sku}` : ""}`,
              }))}
            onValueChange={setPicker}
          />
          <Button
            disabled={!picker}
            onClick={() => {
              setSelected([...selected, picker]);
              setPicker("");
            }}
          >
            <Plus size={18} />
            Agregar producto
          </Button>
        </div>
        {data.warnings.map((warning) => (
          <p key={warning} className="mt-3 text-sm text-muted">
            {warning}
          </p>
        ))}
        <p className="mt-3 text-sm text-muted">
          Inventario: costo promedio valorado por ubicación y cantidad
          vinculada al producto. Receta: costo de insumos y
          distribución entre resultados; no incluye otros costos de
          producción. Si no hay costo disponible, puedes simularlo
          manualmente.
        </p>
      </section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">
          Productos en simulación · {products.length}
        </h2>
        <Button
          variant="secondary"
          disabled={!products.length}
          onClick={() => setPrices({})}
        >
          <RotateCcw size={16} />
          Restablecer precios sugeridos
        </Button>
      </div>
      {!products.length && (
        <div className={`${panel} text-center text-muted`}>
          Agrega productos para comparar costos, precios y
          rentabilidad.
        </div>
      )}
      {products
        .slice((currentPage - 1) * pageSize, currentPage * pageSize)
        .map((product) => {
          const links = data.links.filter(
            (link) => link.productId === product.id && link.isActive
          );
          const balances = data.workspace?.balances ?? [];
          const recipes =
            links.length === 1
              ? data.recipes.filter((recipe) =>
                  recipe.outputs.some(
                    (output) =>
                      output.inventoryItemId ===
                      links[0].inventoryItemId
                  )
                )
              : [];
          const source = sources[product.id] ?? "inventory";
          const recipe = recipes.find((entry) => entry.id === source);
          const cost =
            source === "manual"
              ? parseSimulationNumber(costs[product.id] ?? "")
              : recipe
                ? recipeProductCost(
                    links[0],
                    recipe,
                    balances,
                    location
                  )
                : inventoryProductCost(links, balances, location);
          const suggestion =
            cost !== null && validFactors
              ? suggestedPrice(cost, f1!, f2!)
              : null;
          const priceText = prices[product.id] ?? suggestion ?? "";
          const price = parseSimulationNumber(priceText);
          const metrics =
            cost !== null && price !== null
              ? priceMetrics(cost, price)
              : null;
          const loss = metrics !== null && metrics.profit < 0;
          const covered =
            metrics && cost !== null && price !== null
              ? Number(cost) === 0
                ? 0
                : loss
                  ? Math.min(
                      100,
                      (Number(price) / Number(cost)) * 100
                    )
                  : Math.min(100, metrics.costShare ?? 100)
              : 0;
          return (
            <section key={product.id} className={panel}>
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold">{product.name}</h3>
                  <p className="text-sm text-muted">
                    {product.sku} · Precio registrado:{" "}
                    {money(product.currentPrice)}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="icon"
                  aria-label={`Quitar ${product.name}`}
                  onClick={() => {
                    setSelected(
                      selected.filter((id) => id !== product.id)
                    );
                    clearPrice(product.id);
                  }}
                >
                  <Trash2 size={17} />
                </Button>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <SelectField
                  label="Fuente del costo unitario"
                  value={source}
                  options={[
                    {
                      value: "inventory",
                      label: "Inventario valorado",
                    },
                    ...recipes.map((entry) => ({
                      value: entry.id,
                      label: `Receta · ${entry.name}`,
                    })),
                    {
                      value: "manual",
                      label: "Costo manual (solo simulación)",
                    },
                  ]}
                  onValueChange={(value) => {
                    setSources({ ...sources, [product.id]: value });
                    clearPrice(product.id);
                  }}
                />
                {source === "manual" ? (
                  <TextField
                    label="Costo unitario simulado"
                    inputMode="decimal"
                    value={costs[product.id] ?? ""}
                    onChange={(event) => {
                      setCosts({
                        ...costs,
                        [product.id]: event.target.value,
                      });
                    }}
                    error={
                      cost === null
                        ? "Introduce un costo válido, sin separador de miles."
                        : undefined
                    }
                  />
                ) : (
                  <div>
                    <p className="text-sm text-muted">
                      Costo de producción unitario
                    </p>
                    <p className="mt-2 font-semibold">
                      {cost === null
                        ? "Sin costo disponible"
                        : money(cost)}
                    </p>
                  </div>
                )}
                <div>
                  <p className="text-sm text-muted">
                    Precio sugerido
                  </p>
                  <p className="mt-2 text-lg font-semibold">
                    {suggestion === null ? "—" : money(suggestion)}
                  </p>
                </div>
                <TextField
                  label={`Precio comercial simulado · ${product.name}`}
                  inputMode="decimal"
                  value={priceText}
                  disabled={cost === null}
                  onChange={(event) =>
                    setPrices({
                      ...prices,
                      [product.id]: event.target.value,
                    })
                  }
                  error={
                    cost !== null && price === null
                      ? "Introduce un precio válido, sin separador de miles."
                      : undefined
                  }
                />
              </div>
              {cost === null && (
                <p className="mt-3 text-sm text-muted">
                  No se puede calcular un costo completo con esta
                  fuente y ubicación. Selecciona otra fuente o
                  introduce un costo manual.
                </p>
              )}
              <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-outline pt-4 lg:grid-cols-4">
                {[
                  [
                    "Utilidad bruta unitaria",
                    metrics ? money(metrics.profit) : "—",
                  ],
                  [
                    "Margen bruto",
                    metrics ? percent(metrics.margin) : "—",
                  ],
                  [
                    "Participación del costo",
                    metrics ? percent(metrics.costShare) : "—",
                  ],
                  [
                    "Incremento sobre el costo",
                    metrics ? percent(metrics.markup) : "—",
                  ],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-sm text-muted">{label}</dt>
                    <dd
                      className={`mt-1 font-semibold ${loss ? "text-danger" : "text-heading"}`}
                    >
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
              {metrics && (
                <div className="mt-4">
                  <p className="mb-2 text-sm text-muted">
                    Distribución{" "}
                    {loss
                      ? "del costo: parte recuperada y pérdida"
                      : "del precio: costo y utilidad"}
                  </p>
                  <div
                    className="flex h-5 overflow-hidden rounded-full bg-secondary"
                    role="img"
                    aria-label={`Costo: ${money(cost!)}. ${loss ? "Pérdida" : "Utilidad"}: ${money(Math.abs(metrics.profit))}.`}
                  >
                    <div
                      className="bg-slate-500"
                      style={{ width: `${covered}%` }}
                    />
                    <div
                      className={
                        loss ? "bg-red-500" : "bg-emerald-500"
                      }
                      style={{ width: `${100 - covered}%` }}
                    />
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    Gris: {loss ? "costo recuperado" : "costo"} ·{" "}
                    {loss ? "Rojo: pérdida" : "Verde: utilidad bruta"}
                  </p>
                </div>
              )}
            </section>
          );
        })}
      <Pagination
        page={currentPage}
        pageSize={pageSize}
        totalItems={products.length}
        itemLabel="productos"
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
      />
      <p className="text-xs text-muted">
        La utilidad es bruta: no representa utilidad neta ni contempla
        impuestos sobre la venta, comisiones o gastos no incluidos en
        el costo. Margen = utilidad / precio; incremento = utilidad /
        costo. Con denominador cero se muestra —.
      </p>
    </div>
  );
}
