import { beforeEach, expect, it, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { reportSession } from "./fixtures/product-sales-report";
const mocks = vi.hoisted(() => ({ request: vi.fn(), requestBlob: vi.fn() }));
vi.mock("../src/lib/http/client", async (original) => ({
  ...(await original<object>()),
  request: mocks.request,
  requestBlob: mocks.requestBlob,
}));
vi.mock("../src/app/layout/shell-context", () => ({
  useAppShell: () => ({
    session: {
      ...reportSession,
      authorization: {
        ...reportSession.authorization,
        permissions: ["inventory.items.manage", "inventory.purchases.create"],
      },
    },
  }),
}));
vi.mock(
  "../src/features/inventory/components/InventoryLocationUI",
  async (original) => ({
    ...(await original<object>()),
    WriteModal: ({ children }: { children: ReactNode }) =>
      createElement("section", null, children),
  }),
);
import {
  previewPurchaseImport,
  savePurchaseImport,
  downloadPurchaseImportTemplate,
  type PurchaseImportPreview,
} from "../src/features/inventory/services/purchase-import.service";
import { PurchaseImportDialog } from "../src/features/inventory/components/PurchaseImportDialog";
import type { InventoryWorkspace } from "../src/features/inventory/services/inventory-location.service";
const session = {
  ...reportSession,
  authorization: {
    ...reportSession.authorization,
    permissions: ["inventory.items.manage", "inventory.purchases.create"],
    locationAccess: {
      hasGlobalAccess: true,
      defaultLocationId: "2",
      locations: [],
    },
  },
};
const file = () => new File(["fictional-fixture"], "insumos.xlsx");
const signal = () => new AbortController().signal;
const preview: PurchaseImportPreview = {
  fileHash: "a".repeat(64),
  locationId: "2",
  valid: true,
  rows: [
    {
      rowNumber: 2,
      sku: "MP-EJ",
      name: "Queso de ejemplo",
      itemType: "RAW_MATERIAL",
      baseUnit: "GRAM",
      presentationName: "Pieza de 3625 g",
      conversionFactor: "3625",
      presentationQuantity: "1",
      openingQuantity: "3625.000",
      totalCost: "90625",
      unitCost: "25.000000",
      minimumStock: "0",
      reference: "",
    },
  ],
  errors: [],
};
beforeEach(() => {
  mocks.request.mockReset();
  mocks.requestBlob.mockReset();
});
it("uploads the Excel and selected location for server review without creating items", async () => {
  mocks.request.mockResolvedValue({ status: "success", data: preview });
  const input = file();
  expect(await previewPurchaseImport(session, input, "2", signal())).toEqual(
    preview,
  );
  const [url, , options] = mocks.request.mock.calls[0];
  expect(url).toBe("/inventory-movements/purchases/import/preview");
  expect(options.body).toBeInstanceOf(FormData);
  expect(options.body.get("locationId")).toBe("2");
  expect(options.body.get("file")).toBe(input);
  expect(options.body.has("idempotencyKey")).toBe(false);
});
it("requires purchase permission and an assigned location before uploading", async () => {
  for (const permissions of [[], ["inventory.items.manage"]])
    await expect(
      previewPurchaseImport(
        {
          ...session,
          authorization: { ...session.authorization, permissions },
        },
        file(),
        "2",
        signal(),
      ),
    ).rejects.toMatchObject({ status: 403 });
  const restricted = {
    ...session,
    authorization: {
      ...session.authorization,
      locationAccess: {
        hasGlobalAccess: false,
        defaultLocationId: "1",
        locations: [],
      },
    },
  };
  await expect(
    previewPurchaseImport(restricted, file(), "2", signal()),
  ).rejects.toMatchObject({ status: 403 });
  expect(mocks.request).not.toHaveBeenCalled();
});
it("rejects non-xlsx and oversized files before making requests", async () => {
  for (const input of [
    new File(["x"], "insumos.xls"),
    new File([new Uint8Array(2 * 1024 * 1024 + 1)], "large.xlsx"),
  ])
    await expect(
      previewPurchaseImport(session, input, "2", signal()),
    ).rejects.toMatchObject({ code: "INVALID_IMPORT_FILE" });
  expect(mocks.request).not.toHaveBeenCalled();
});
it("rejects a preview for a different location", async () => {
  mocks.request.mockResolvedValue({
    status: "success",
    data: { ...preview, locationId: "99" },
  });
  await expect(
    previewPurchaseImport(session, file(), "2", signal()),
  ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
});
it("sends the reviewed hash and same idempotency key on retries", async () => {
  mocks.request.mockResolvedValue({
    status: "success",
    data: { importId: "1", created: true, count: 1, itemIds: ["100"] },
  });
  const key = "ec04f402-fce2-4d66-8322-415579fd9e8e";
  for (let n = 0; n < 2; n++)
    await savePurchaseImport(session, file(), preview, key, signal());
  for (const [url, , options] of mocks.request.mock.calls) {
    expect(url).toBe("/inventory-movements/purchases/import");
    expect(options.body.get("idempotencyKey")).toBe(key);
    expect(options.body.get("expectedHash")).toBe(preview.fileHash);
    expect(options.body.get("locationId")).toBe("2");
  }
});
it("blocks confirmation of invalid previews and empty files", async () => {
  for (const p of [
    { ...preview, valid: false },
    { ...preview, errors: [{ row: 2, field: "sku", message: "Duplicado" }] },
    { ...preview, rows: [] },
  ])
    await expect(
      savePurchaseImport(session, file(), p, "key", signal()),
    ).rejects.toMatchObject({ code: "INVALID_IMPORT_ROWS" });
  expect(mocks.request).not.toHaveBeenCalled();
});
it("validates the downloadable template signature", async () => {
  mocks.requestBlob.mockResolvedValue({ blob: new Blob([]) });
  await expect(
    downloadPurchaseImportTemplate(session, signal()),
  ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  mocks.requestBlob.mockResolvedValue({ blob: new Blob(["html error"]) });
  await expect(
    downloadPurchaseImportTemplate(session, signal()),
  ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  const blob = new Blob([new Uint8Array([80, 75, 3, 4])]);
  mocks.requestBlob.mockResolvedValue({ blob });
  expect(await downloadPurchaseImportTemplate(session, signal())).toBe(blob);
});
const workspace = {
  items: [],
  balances: [],
  locations: [
    {
      id: "2",
      name: "Planta",
      code: "PLANTA",
      isActive: true,
      isInventoryLocation: true,
    },
  ],
  initialLocationId: "2",
} as unknown as InventoryWorkspace;
it("shows template download, file upload and server review using the existing modal design", () => {
  const html = renderToStaticMarkup(
    createElement(PurchaseImportDialog, {
      workspace,
      currency: "COP",
      locationId: "2",
      onClose: () => {},
      onSaved: () => {},
      onBack: () => {},
    }),
  );
  expect(html).toContain("Descargar plantilla Excel");
  expect(html).toContain('type="file"');
  expect(html).toContain("Revisar archivo");
  expect(html).toContain("costo bruto total");
});

vi.mock("../src/features/inventory/hooks/useInventoryQuery", () => ({
  useInventoryQuery: () => ({
    data: [],
    pending: false,
    error: null,
    refresh: () => {},
  }),
}));
import { InventoryLocationPurchases } from "../src/features/inventory/components/InventoryLocationPurchases";
it("shows the Excel purchase entry button beside the manual purchase action", () => {
  const html = renderToStaticMarkup(
    createElement(InventoryLocationPurchases, {
      data: workspace,
      locationId: "2",
      currency: "COP",
      timezone: "America/Bogota",
      revision: 0,
      onCreate: () => {},
      onImported: () => {},
    }),
  );
  expect(html).toContain("Registrar compra desde Excel");
  expect(html).toContain("Registrar compra</button>");
});
