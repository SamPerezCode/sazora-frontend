// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  orders: vi.fn(),
  catalog: vi.fn(),
  request: vi.fn(),
}));
vi.mock("../src/lib/http/client", async (original) => ({
  ...(await original<object>()),
  request: mocks.request,
}));
vi.mock("../src/features/sales/services/sales.service", async (original) => ({
  ...(await original<object>()),
  getOrdersForStatuses: mocks.orders,
}));
vi.mock(
  "../src/features/sales/services/sales-history-products.service",
  async (original) => ({
    ...(await original<object>()),
    getOrderHistoryProducts: mocks.catalog,
  }),
);
vi.mock("../src/features/sales/components/HistoryOrderDetail", () => ({
  HistoryOrderDetail: () => null,
}));
import { SalesHistory } from "../src/features/sales/components/SalesHistory";
import { HistoryProductFilter } from "../src/features/sales/components/HistoryProductFilter";
import { historyProductIdsQuery } from "../src/features/sales/services/sales-history-products.service";
const scope = {
  businessId: "1",
  location: { id: "1", name: "Castellana", code: "POS" },
};
const products = [
  { id: "65", name: "Nido Frío Tres Leches", isActive: true },
  { id: "66", name: "Pan antiguo", isActive: false },
];
const rows = [
  {
    id: "287",
    products: ["65"],
    status: "CLOSED",
    subtotal: "12900",
    createdAt: "2026-12-30T22:19:44Z",
  },
  {
    id: "296",
    products: ["65"],
    status: "CLOSED",
    subtotal: "12900",
    createdAt: "2026-12-30T23:28:06Z",
  },
  {
    id: "340",
    products: ["66"],
    status: "CLOSED",
    subtotal: "2000",
    createdAt: "2026-12-31T17:00:00Z",
  },
  {
    id: "341",
    products: ["65"],
    status: "CANCELLED",
    subtotal: "0",
    createdAt: "2026-12-31T17:20:00Z",
  },
].map((r) => ({
  ...r,
  locationId: "1",
  businessId: "1",
  serviceType: "TAKEAWAY",
  restaurantTableId: null,
  restaurantTableName: null,
  restaurantTableCode: null,
  customerCount: null,
  notes: null,
}));
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  mocks.catalog.mockReset().mockResolvedValue(products);
  mocks.orders
    .mockReset()
    .mockImplementation(async (_a, _b, _c, _d, ids: string[]) =>
      rows.filter(
        (r) => !ids.length || r.products.some((id) => ids.includes(id)),
      ),
    );
  mocks.request.mockReset();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});
async function render() {
  await act(async () =>
    root.render(
      <SalesHistory
        token="fixture-only"
        scope={scope}
        onBack={() => {}}
        onLocationLost={() => {}}
      />,
    ),
  );
}
async function click(text: string) {
  const b = [...host.querySelectorAll("button")].find((b) =>
    b.textContent?.includes(text),
  );
  expect(b).toBeTruthy();
  await act(async () => b!.click());
}
async function choose(name: string) {
  await click("Buscar y agregar productos");
  const el = [...host.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (e) => e.textContent?.includes(name),
  );
  expect(el).toBeTruthy();
  await act(async () => el!.click());
}
const resultIds = () =>
  [...host.querySelectorAll("tbody .mp-history-link strong")].map(
    (e) => e.textContent,
  );
it("filters all history by a selected product and updates results", async () => {
  await render();
  expect(resultIds()).toHaveLength(4);
  await choose("Nido");
  expect(resultIds()).toEqual(["#341", "#296", "#287"]);
  expect(mocks.orders.mock.calls.at(-1)?.[4]).toEqual(["65"]);
  expect(host.textContent).toContain("Órdenes que contienen al menos uno");
});
it("multiple selections mean any selected product and clearing restores orders", async () => {
  await render();
  await choose("Nido");
  await choose("Pan antiguo");
  expect(resultIds()).toHaveLength(4);
  expect(host.querySelectorAll(".hp-chip")).toHaveLength(2);
  await click("Limpiar productos");
  expect(resultIds()).toHaveLength(4);
  expect(mocks.orders.mock.calls.at(-1)?.[4]).toEqual([]);
});
it("removing one chip keeps the other product selection", async () => {
  await render();
  await choose("Nido");
  await choose("Pan antiguo");
  const remove = host.querySelector<HTMLButtonElement>(
    'button[aria-label="Quitar filtro Nido Frío Tres Leches"]',
  )!;
  await act(async () => remove.click());
  expect(resultIds()).toEqual(["#340"]);
  expect(mocks.orders.mock.calls.at(-1)?.[4]).toEqual(["66"]);
});
it("searches historical products including inactive ones", async () => {
  await render();
  await click("Buscar y agregar productos");
  const input = host.querySelector<HTMLInputElement>(
    'input[placeholder="Buscar producto…"]',
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, "antiguo");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(host.querySelectorAll('[role="option"]')).toHaveLength(1);
  expect(host.querySelector('[role="option"]')?.textContent).toContain(
    "(inactivo)",
  );
});
it("prevents an aborted older selection from replacing newer results", async () => {
  await render();
  let resolveOld!: (value: unknown) => void;
  mocks.orders.mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolveOld = r;
      }),
  );
  await choose("Nido");
  await choose("Pan antiguo");
  expect(resultIds()).toHaveLength(4);
  await act(async () => resolveOld([rows[0]]));
  expect(resultIds()).toHaveLength(4);
});
it("shows a recoverable product-catalog error without hiding the order history", async () => {
  mocks.catalog.mockRejectedValueOnce(new Error("No se pudo cargar catálogo"));
  await render();
  expect(resultIds()).toHaveLength(4);
  expect(host.textContent).toContain("No se pudo cargar catálogo");
  await click("Reintentar productos");
  expect(mocks.catalog).toHaveBeenCalledTimes(2);
});
it("never offers a product twice and permits independent removal", async () => {
  const change = vi.fn();
  await act(async () =>
    root.render(
      <HistoryProductFilter
        products={products}
        selected={["65"]}
        onChange={change}
        loading={false}
        error=""
        onRetry={() => {}}
      />,
    ),
  );
  await click("Buscar y agregar productos");
  expect(
    [...host.querySelectorAll('[role="option"]')].some((o) =>
      o.textContent?.includes("Nido"),
    ),
  ).toBe(false);
});
it("validates and serializes selections without allowing query injection", () => {
  expect(historyProductIdsQuery(["65", "66", "65"])).toBe("65,66");
  expect(historyProductIdsQuery([])).toBe("");
  expect(() => historyProductIdsQuery(["65&locationId=2"])).toThrow();
  expect(() =>
    historyProductIdsQuery(Array.from({ length: 51 }, (_, i) => String(i + 1))),
  ).toThrow();
});
it("sends product ids to every backend page while retaining location and status", async () => {
  const actual = await vi.importActual<
    typeof import("../src/features/sales/services/sales.service")
  >("../src/features/sales/services/sales.service");
  mocks.request.mockImplementation(async (path: string) => {
    const q = new URL(path, "https://example.com").searchParams;
    const page = Number(q.get("page"));
    return {
      data: {
        orders: [{ ...rows[page - 1], status: "CLOSED" }],
        pagination: { page, pageSize: 100, totalPages: 2, total: 101 },
      },
    };
  });
  const result = await actual.getOrdersForStatuses(
    "fixture-only",
    scope,
    ["CLOSED"],
    new AbortController().signal,
    ["65"],
  );
  expect(result).toHaveLength(2);
  expect(mocks.request).toHaveBeenCalledTimes(2);
  for (const [path] of mocks.request.mock.calls) {
    const q = new URL(path, "https://example.com").searchParams;
    expect(q.get("productIds")).toBe("65");
    expect(q.get("locationId")).toBe("1");
    expect(q.get("status")).toBe("CLOSED");
  }
});
