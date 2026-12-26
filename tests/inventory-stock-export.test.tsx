// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { reportSession } from "./fixtures/product-sales-report";
import type { AuthSession } from "../src/features/auth/types/auth.types";
import type { InventoryWorkspace } from "../src/features/inventory/services/inventory-location.service";
const state = vi.hoisted(() => ({
  requestBlob: vi.fn(),
  session: null as AuthSession | null,
}));
vi.mock("../src/lib/http/client", async (original) => ({
  ...(await original<object>()),
  requestBlob: state.requestBlob,
}));
vi.mock("../src/app/layout/shell-context", () => ({
  useAppShell: () => ({ session: state.session }),
}));
import {
  downloadStockExcel,
  type StockExportFilters,
} from "../src/features/inventory/services/inventory-stock-export.service";
import { InventoryLocationStock } from "../src/features/inventory/components/InventoryLocationStock";
const filters: StockExportFilters = {
  locationId: "1",
  search: "corozo",
  type: "RAW_MATERIAL",
  physical: "AVAILABLE",
  valuation: "valued",
  activity: "active",
  attention: true,
};
const blob = () => new Blob([new Uint8Array([80, 75, 3, 4])]);
const result = () => ({
  blob: blob(),
  contentDisposition:
    'attachment; filename="existencias-filtradas-2026-12-26.xlsx"',
});
const workspace = {
  items: [
    {
      id: "1",
      businessId: "1",
      sku: "TEST-COR",
      name: "Pulpa de corozo",
      itemType: "RAW_MATERIAL",
      baseUnit: "UNIT",
      currentStock: "15",
      minimumStock: "0",
      stockStatus: "AVAILABLE",
      isActive: true,
    },
  ],
  balances: [
    {
      inventoryItemId: "1",
      sku: "TEST-COR",
      name: "Pulpa de corozo",
      itemType: "RAW_MATERIAL",
      baseUnit: "UNIT",
      isItemActive: true,
      location: {
        id: "1",
        code: "POS",
        name: "Punto ficticio",
        locationType: "POINT_OF_SALE",
        isActive: true,
      },
      currentStock: "15",
      minimumStock: "0",
      stockStatus: "AVAILABLE",
      averageUnitCost: "2000",
      inventoryValue: "30000",
      valuationStatus: "VALUED",
      migratedFromLegacy: false,
    },
  ],
  locations: [
    {
      id: "1",
      code: "POS",
      name: "Punto ficticio",
      isActive: true,
      isInventoryLocation: true,
    },
  ],
  initialLocationId: "1",
} as unknown as InventoryWorkspace;
let root: Root | undefined, host: HTMLDivElement | undefined;
let anchorClick: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  state.session = {
    ...reportSession,
    authorization: {
      ...reportSession.authorization,
      permissions: [
        "inventory.reports.read",
        "inventory.items.read",
        "inventory.balances.read",
      ],
    },
  };
  state.requestBlob.mockReset();
  state.requestBlob.mockResolvedValue(result());
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    writable: true,
    value: vi.fn(() => "blob:test-stock"),
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    writable: true,
    value: vi.fn(),
  });
  anchorClick = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
  anchorClick.mockRestore();
});
it("general export ignores every UI filter including the selected location", async () => {
  await downloadStockExcel(
    state.session!,
    "all",
    filters,
    new AbortController().signal,
  );
  expect(state.requestBlob.mock.calls[0][0]).toBe(
    "/inventory-reports/stock/export?mode=all",
  );
});
it("filtered export sends every active filter and the exact selected location without pagination", async () => {
  const signal = new AbortController().signal;
  const r = await downloadStockExcel(
    state.session!,
    "filtered",
    filters,
    signal,
  );
  const [url, options] = state.requestBlob.mock.calls[0];
  const q = new URL(url, "http://test").searchParams;
  expect(Object.fromEntries(q)).toEqual({
    mode: "filtered",
    locationId: "1",
    search: "corozo",
    type: "RAW_MATERIAL",
    physical: "AVAILABLE",
    valuation: "valued",
    activity: "active",
    attention: "true",
  });
  expect(options).toMatchObject({
    signal,
    accessToken: state.session!.accessToken,
    cache: "no-store",
  });
  expect(r.fileName).toBe("existencias-filtradas-2026-12-26.xlsx");
});
it("no selected location requests all authorized locations, while a plant selection sends only that location", async () => {
  await downloadStockExcel(
    state.session!,
    "filtered",
    {},
    new AbortController().signal,
  );
  expect(state.requestBlob.mock.calls[0][0]).toBe(
    "/inventory-reports/stock/export?mode=filtered",
  );
  await downloadStockExcel(
    state.session!,
    "filtered",
    { locationId: "2" },
    new AbortController().signal,
  );
  expect(state.requestBlob.mock.calls[1][0]).toBe(
    "/inventory-reports/stock/export?mode=filtered&locationId=2",
  );
});
it("blocks permission and unauthorized-location requests but permits scoped general exports", async () => {
  const noPermission = {
    ...state.session!,
    authorization: { ...state.session!.authorization, permissions: [] },
  };
  await expect(
    downloadStockExcel(noPermission, "all", {}, new AbortController().signal),
  ).rejects.toMatchObject({ status: 403 });
  const assigned = {
    ...state.session!,
    authorization: {
      ...state.session!.authorization,
      locationAccess: {
        hasGlobalAccess: false,
        defaultLocationId: "1",
        locations: [{ id: "1" }],
      },
    },
  } as AuthSession;
  await expect(
    downloadStockExcel(
      assigned,
      "filtered",
      { locationId: "2" },
      new AbortController().signal,
    ),
  ).rejects.toMatchObject({ status: 403 });
  expect(state.requestBlob).not.toHaveBeenCalled();
  await downloadStockExcel(
    assigned,
    "all",
    filters,
    new AbortController().signal,
  );
  expect(state.requestBlob).toHaveBeenCalledTimes(1);
});
it("rejects empty or HTML downloads instead of saving them as Excel", async () => {
  for (const b of [new Blob([]), new Blob(["<html>Error</html>"])]) {
    state.requestBlob.mockResolvedValue({ blob: b, contentDisposition: null });
    await expect(
      downloadStockExcel(
        state.session!,
        "all",
        {},
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  }
});
it("renders both download buttons in the actual stock screen and hides them without report permission", () => {
  const render = () =>
    renderToStaticMarkup(
      <MemoryRouter>
        <InventoryLocationStock
          data={workspace}
          locationId="1"
          currency="COP"
          onAction={() => {}}
          onMovement={() => {}}
        />
      </MemoryRouter>,
    );
  expect(render()).toContain("Excel general");
  expect(render()).toContain("Excel con filtros");
  state.session = {
    ...state.session!,
    authorization: {
      ...state.session!.authorization,
      permissions: ["inventory.items.read", "inventory.balances.read"],
    },
  };
  expect(render()).not.toContain("Excel con filtros");
});
async function mount() {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () =>
    root!.render(
      <MemoryRouter initialEntries={["/inventario?stockReview=negative"]}>
        <InventoryLocationStock
          data={workspace}
          locationId="1"
          currency="COP"
          onAction={() => {}}
          onMovement={() => {}}
        />
      </MemoryRouter>,
    ),
  );
  return host;
}
it("clicking the stock screen downloads its selected location and current filter; double click cannot duplicate the request", async () => {
  const node = await mount();
  let resolve!: (r: ReturnType<typeof result>) => void;
  state.requestBlob.mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const button = [...node.querySelectorAll("button")].find((b) =>
    b.textContent?.includes("Excel con filtros"),
  )!;
  await act(async () => {
    button.click();
    button.click();
  });
  expect(state.requestBlob).toHaveBeenCalledTimes(1);
  expect(state.requestBlob.mock.calls[0][0]).toContain("locationId=1");
  expect(state.requestBlob.mock.calls[0][0]).toContain("physical=negative");
  await act(async () => resolve(result()));
  expect(anchorClick).toHaveBeenCalledTimes(1);
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  state.requestBlob.mockResolvedValue(result());
  const all = [...node.querySelectorAll("button")].find((b) =>
    b.textContent?.includes("Excel general"),
  )!;
  await act(async () => all.click());
  expect(state.requestBlob.mock.calls[1][0]).toBe(
    "/inventory-reports/stock/export?mode=all",
  );
});
it("cancels an in-flight download when leaving the stock screen", async () => {
  const node = await mount();
  state.requestBlob.mockImplementation(() => new Promise(() => {}));
  await act(async () =>
    [...node.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Excel general"))!
      .click(),
  );
  const signal = state.requestBlob.mock.calls[0][1].signal;
  await act(async () => root!.unmount());
  root = undefined;
  expect(signal.aborted).toBe(true);
});
