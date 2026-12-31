// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import type { AuthSession } from "../src/features/auth/types/auth.types";
const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  blob: vi.fn(),
  catalog: null as unknown,
  report: null as unknown,
  session: null as unknown,
}));
vi.mock("../src/lib/http/client", async (original) => ({
  ...(await original<object>()),
  request: mocks.request,
  requestBlob: mocks.blob,
}));
vi.mock("../src/app/layout/shell-context", () => ({
  useAppShell: () => ({ session: mocks.session }),
}));
vi.mock("../src/features/inventory/hooks/useInventoryQuery", () => ({
  useInventoryQuery: (key: string) => ({
    data: key === "daily-production-catalog" ? mocks.catalog : mocks.report,
    pending: false,
    loading: false,
    error: null,
    refresh: vi.fn(),
  }),
}));
// Keep the product search real. Other selects use the same options/callback contract.
vi.mock("../src/components/forms/SelectField", () => ({
  SelectField: ({
    label,
    value,
    options,
    onValueChange,
    disabled,
  }: {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onValueChange: (s: string) => void;
    disabled?: boolean;
  }) => (
    <label>
      {label}
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(e) => onValueChange(e.target.value)}
      >
        <option value="">Selecciona</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  ),
}));
import { DailyProductionEditor } from "../src/features/inventory/components/DailyProductionEditor";
import { DailyProductionPage } from "../src/features/inventory/pages/DailyProductionPage";
import {
  bogotaToday,
  dailyDateRange,
  saveDailyRecords,
  type DailyCatalog,
  type DailyRecord,
} from "../src/features/inventory/services/daily-production.service";
import { getNavigation } from "../src/app/navigation";
import { resolveSessionAccess } from "../src/features/auth/utils/resolve-session-access";
const session = {
  accessToken: "test-not-a-token",
  business: { id: "1" },
  membership: { id: "1" },
  authorization: {
    roles: ["PRODUCTION"],
    permissions: [
      "production.reports.read",
      "production.quick.create",
      "production.orders.read",
    ],
    locationAccess: {
      hasGlobalAccess: true,
      defaultLocationId: "2",
      locations: [],
    },
  },
} as unknown as AuthSession;
const catalog: DailyCatalog = {
  locations: [{ id: "2", name: "Planta", code: "PLANTA-CASTELLANA" }],
  products: [
    {
      id: "1",
      name: "Pan de queso",
      sku: "P1",
      categoryName: "Panadería",
      presentations: [{ name: "Paquete de 6", unitsPerPackage: 6 }],
    },
    {
      id: "2",
      name: "Galleta rizada",
      sku: "P2",
      categoryName: "Galletas",
      presentations: [],
    },
  ],
};
const record: DailyRecord = {
  id: "1",
  productId: "1",
  productName: "Pan de queso",
  locationId: "2",
  locationName: "Planta",
  date: "2026-12-31",
  presentationName: null,
  unitsPerPackage: 1,
  quantity: 12,
  units: 12,
  openingQuantity: null,
  openingUnits: null,
  closingQuantity: 0,
  closingUnits: 0,
  notes: "",
  version: 3,
};
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  mocks.request
    .mockReset()
    .mockResolvedValue({ data: { records: [], replayed: false } });
  mocks.session = session;
  mocks.catalog = catalog;
  mocks.report = {
    totals: { recordCount: 1, productCount: 1, dayCount: 1, units: 12 },
    records: [record],
    byProduct: [{ productId: "1", productName: "Pan de queso", units: 12 }],
    byPeriod: [{ period: "2026-12-31", units: 12 }],
  };
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});
async function editor(initial: DailyRecord | null = null) {
  await act(async () =>
    root.render(
      <DailyProductionEditor
        session={session}
        catalog={catalog}
        initial={initial}
        defaultLocationId="2"
        onSaved={() => {}}
        onClose={() => {}}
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
async function input(label: string, value: string) {
  const el = [...host.querySelectorAll("label")]
    .find((e) => e.textContent?.startsWith(label))!
    .querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function select(label: string, value: string) {
  const el = host.querySelector<HTMLSelectElement>(
    'select[aria-label="' + label + '"]',
  )!;
  await act(async () => {
    el.value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function product(name = "Pan de queso") {
  await click("Busca y selecciona");
  const option = [
    ...host.querySelectorAll<HTMLElement>('[role="option"]'),
  ].find((e) => e.textContent?.includes(name))!;
  await act(async () => option.click());
}
it("saves units with absent counts null and a local business date", async () => {
  await editor();
  await product();
  await input("Unidades producidas", "18");
  await click("Guardar producción");
  const body = mocks.request.mock.calls[0][2].body;
  expect(body.lines[0]).toMatchObject({
    productId: "1",
    quantity: "18",
    unitsPerPackage: "1",
    openingQuantity: null,
    closingQuantity: null,
  });
  expect(body.date).toMatch(/^20\d\d-\d\d-\d\d$/);
});
it("searches menu products ignoring accents", async () => {
  await editor();
  await click("Busca y selecciona");
  const search = host.querySelector<HTMLInputElement>(
    'input[placeholder="Buscar producto o categoría…"]',
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(search, "galleta");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(host.querySelectorAll('[role="option"]')).toHaveLength(1);
  expect(host.querySelector('[role="option"]')?.textContent).toContain(
    "Galleta rizada",
  );
});
it("converts eight packs of six to forty eight units and preserves explicit zero counts", async () => {
  await editor();
  await product();
  await select("Registrar en", "Paquete de 6");
  await input("Paquetes producidos", "8");
  await input("Paquetes al iniciar", "0");
  expect(host.textContent).toContain("48");
  await click("Guardar producción");
  expect(mocks.request.mock.calls[0][2].body.lines[0]).toMatchObject({
    presentationName: "Paquete de 6",
    unitsPerPackage: "6",
    quantity: "8",
    openingQuantity: "0",
    closingQuantity: null,
  });
});
it("creates a named package in the same save", async () => {
  await editor();
  await product();
  await select("Registrar en", "new");
  await input("Nombre del paquete", "Bolsa de 12");
  await input("Unidades por paquete", "12");
  await input("Paquetes producidos", "4");
  await click("Guardar producción");
  expect(mocks.request.mock.calls[0][2].body.lines[0]).toMatchObject({
    presentationName: "Bolsa de 12",
    unitsPerPackage: "12",
    quantity: "4",
  });
});
it("edits an existing daily total using its saved version", async () => {
  await editor(record);
  await input("Unidades producidas", "25");
  await click("Guardar producción");
  expect(mocks.request.mock.calls[0][2].body.lines[0]).toMatchObject({
    version: 3,
    quantity: "25",
    closingQuantity: "0",
  });
  expect(mocks.request.mock.calls[0][2].body.date).toBe("2026-12-31");
});
it("retries an ambiguous result with the identical idempotent body", async () => {
  mocks.request.mockRejectedValueOnce(new Error("Conexión interrumpida"));
  await editor();
  await product();
  await input("Unidades producidas", "9");
  await click("Guardar producción");
  const first = mocks.request.mock.calls[0][2].body;
  expect(host.textContent).toContain("Reintentar guardado");
  await click("Reintentar guardado");
  expect(mocks.request.mock.calls[1][2].body).toEqual(first);
});
it("rejects fractional quantities before making a request", async () => {
  await editor();
  await product();
  await input("Unidades producidas", "1.5");
  await click("Guardar producción");
  expect(mocks.request).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain(
    "enteras",
  );
});
it("renders totals and distinguishes missing initial stock from final zero", async () => {
  await act(async () => root.render(<DailyProductionPage />));
  expect(host.textContent).toContain("Producción diaria");
  expect(host.textContent).toContain("12");
  expect(host.textContent).toContain("Sin registrar");
  expect(host.querySelector(".dp-mobile-records")?.textContent).toContain(
    "0 und.",
  );
  expect(host.textContent).toContain("Descargar Excel");
});
it("read-only users can download but cannot register or edit", async () => {
  mocks.session = {
    ...session,
    authorization: {
      ...session.authorization,
      permissions: ["production.reports.read"],
    },
  };
  await act(async () => root.render(<DailyProductionPage />));
  expect(
    [...host.querySelectorAll("button")].some((b) =>
      b.textContent?.includes("Registrar producción"),
    ),
  ).toBe(false);
  expect(host.textContent).not.toContain("Editar total");
});
it("guards writes by permission and assigned location", async () => {
  const input = {
    idempotencyKey: crypto.randomUUID(),
    date: "2026-12-31",
    locationId: "2",
    lines: [],
  };
  await expect(
    saveDailyRecords(
      {
        ...session,
        authorization: { ...session.authorization, permissions: [] },
      },
      input,
      new AbortController().signal,
    ),
  ).rejects.toMatchObject({ status: 403 });
  expect(mocks.request).not.toHaveBeenCalled();
});
it("keeps the existing home and exposes the inventory submenu only with permission", () => {
  const nav = getNavigation(session.authorization);
  const group = nav.find((n) => n.id === "inventory");
  expect(group?.status).toBe("group");
  expect(
    group?.status === "group" &&
      group.children.some((c) => c.id === "daily-production"),
  ).toBe(true);
  expect(resolveSessionAccess(session.authorization).home).toBe(
    "/inventario?tab=production",
  );
  const no = resolveSessionAccess({
    ...session.authorization,
    permissions: ["orders.read"],
  });
  expect(no.allowedPaths).not.toContain("/inventario/produccion-diaria");
});
it("uses Bogotá dates at midnight UTC and Monday/year range boundaries", () => {
  expect(bogotaToday(new Date("2027-01-01T02:00:00Z"))).toBe("2026-12-31");
  expect(dailyDateRange("week", "2027-01-03")).toEqual({
    from: "2026-12-28",
    to: "2027-01-03",
  });
  expect(dailyDateRange("year", "2027-12-31")).toEqual({
    from: "2027-01-01",
    to: "2027-12-31",
  });
});
